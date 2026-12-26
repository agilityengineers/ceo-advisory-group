import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { groupChairsOf, type PublicGroup } from "@/features/groups/public";
import { confirmRequest } from "@/features/leads/confirm";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { sendSiteEmail } from "@/server/services/email";
import { findSiteByHost, type SiteRecord } from "@/server/tenancy/sites";
import { advisorVisible, introRecipients, introSchema, joinNames, keyMatches, readPage, readProfile } from "./rules";
import { publicPageGroup } from "./store";
import { logError } from "@/server/log";

/**
 * "Request an introduction", on the Trusted Advisors page and on each
 * profile. Anyone can send one, so it trusts nothing it is sent: the site
 * comes from the address the visitor used, the advisor must be one this
 * visitor may see, and where the request goes is the chair's setting.
 *
 * The person always lands on the board (`createLead`). The chairs' team
 * is told with `notifyNewLead` when the chair gets requests; the advisor
 * gets their own email, sent in the chair's name.
 */

export type IntroFormState = {
  status: "idle" | "error" | "sent";
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so nothing is lost when something needs fixing. */
  values?: Record<string, string>;
  sentAt?: number;
};

const FIELDS = ["name", "email", "company", "group", "advisor", "need"] as const;
const CLOSED = "This page is not taking requests right now.";
const SOMETHING_WRONG = "Something went wrong and your request was not sent. Please try again.";

export type SentIntroduction = { leadId: string; advisorEmailedTo: string | null; teamEmailedTo: string[] };

export async function submitIntroduction(
  host: string,
  address: string,
  formData: FormData,
): Promise<{ state: IntroFormState; sent: SentIntroduction | null }> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 4000) : "";
  };
  const values = Object.fromEntries(FIELDS.map((field) => [field, typed(field)]));
  const refused = (message: string, errors?: Record<string, string>) => ({
    state: { status: "error", message, errors, values } satisfies IntroFormState,
    sent: null,
  });

  try {
    const site = await findSiteByHost(host);
    if (!site || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return refused(CLOSED);
    const key = typed("key").slice(0, 100) || null;
    const found = await siteDb(site.id, async (tx) => {
      const page = (await tx.select().from(schema.advisorPages).limit(1))[0];
      if (!page?.published) return null;
      const doc = readPage(page.published);
      // Requests go to the chairs who lead the page's group, never to every chair of the site.
      return { doc, member: keyMatches(key, page.membersKey), group: await publicPageGroup(tx) };
    });
    if (!found || !found.doc.sections.intro) return refused(CLOSED);

    // A robot gets the same answer as a person and learns nothing.
    if (honeypotTripped(formData)) return { state: { status: "sent", sentAt: Date.now() }, sent: null };

    const parsed = introSchema.safeParse(values);
    if (!parsed.success) return refused("Your request was not sent yet. Check the fields marked below.", fieldErrors(parsed.error));
    const request = parsed.data;

    // Only an advisor this visitor may see on the page.
    const advisor = request.advisor
      ? await siteDb(site.id, async (tx) => {
          const row = (await tx.select().from(schema.advisors).where(eq(schema.advisors.slug, request.advisor)).limit(1))[0];
          if (!row || !advisorVisible({ pageMembersOnly: found.doc.membersOnly, advisorMembersOnly: row.membersOnly, member: found.member })) return null;
          const profile = readProfile(row.profile);
          return { id: row.id, slug: row.slug, name: profile.name, email: profile.contact.email || row.email };
        })
      : null;
    if (request.advisor && !advisor) return refused("Choose an advisor from the list.", { advisor: "Choose an advisor from the list." });

    if (!(await allowPublicForm({ siteId: site.id, form: "advisors", address }))) return refused(TOO_MANY);

    const message = [request.need, request.group ? `Vistage group: ${request.group}` : ""].filter(Boolean).join("\n\n");
    const lead = await createLead({
      siteId: site.id,
      arrivedOn: host,
      kind: "introduction",
      source: "advisors",
      sourceDetail: advisor?.name ?? null,
      name: request.name,
      email: request.email,
      company: request.company,
      message,
      details: advisor ? { advisorId: advisor.id, advisorSlug: advisor.slug, advisorName: advisor.name, vistageGroup: request.group } : { vistageGroup: request.group },
    });

    const to = introRecipients(found.doc.introTo, advisor !== null);
    const teamEmailedTo = to.chairs
      ? await notifyNewLead({
          site,
          leadId: lead.id,
          kind: "introduction",
          name: request.name,
          email: request.email,
          company: request.company,
          message,
          sourceLabel: lead.sourceLabel,
          askedFor: advisor ? `an introduction to ${advisor.name}` : "an introduction to a Trusted Advisor",
          chairMemberIds: found.group?.chairMemberIds ?? null,
        })
      : [];
    const advisorEmailedTo = to.advisor && advisor ? await tellAdvisor(site, advisor, request, to.chairs, found.group) : null;
    // The person who asked hears too, as the form promised: "You will hear back by email."
    await confirmRequest({ site, to: request.email, name: request.name, what: "introduction", advisorName: advisor?.name ?? null });
    return { state: { status: "sent", sentAt: Date.now() }, sent: { leadId: lead.id, advisorEmailedTo, teamEmailedTo } };
  } catch (error) {
    logError("An introduction request failed", error);
    return refused(SOMETHING_WRONG);
  }
}

/** The advisor's own copy of the request, in the chair's name. Never throws: the person is already on the board. */
async function tellAdvisor(
  site: SiteRecord,
  advisor: { name: string; email: string },
  request: { name: string; email: string; company: string; group: string; need: string },
  chairsToo: boolean,
  group: PublicGroup | null,
): Promise<string | null> {
  try {
    const everyone = await siteDb(site.id, (tx) =>
      tx
        .select({ memberId: schema.siteMembers.id, first: schema.chairProfiles.firstName, last: schema.chairProfiles.lastName })
        .from(schema.siteMembers)
        .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
        .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"]))),
    );
    // The chairs who got a copy: the group's own.
    const chairs = groupChairsOf(everyone, group);
    const named = chairs.map((chair) => [chair.first, chair.last].filter(Boolean).join(" ").trim()).filter(Boolean);
    const names = joinNames(named, "and");
    const sent = await sendSiteEmail({
      siteId: site.id,
      kind: "advisor.introduction",
      to: advisor.email,
      sender: "noreply",
      subject: `Introduction request from ${request.name}`,
      text: [
        `Hello ${advisor.name},`,
        "",
        `${request.name} asked for an introduction to you through the Trusted Advisors page of ${site.name}.`,
        "",
        `Name: ${request.name}`,
        `Email: ${request.email}`,
        request.company ? `Company: ${request.company}` : "",
        request.group ? `Vistage group: ${request.group}` : "",
        "",
        "What they need help with:",
        request.need,
        "",
        chairsToo && names ? `${names} ${named.length > 1 ? "have" : "has"} a copy of this request.` : "Reply to them directly at the email address above.",
      ]
        .filter((part, index, all) => part !== "" || (index > 0 && all[index - 1] !== ""))
        .join("\n"),
    });
    return sent.status === "failed" ? null : advisor.email;
  } catch (error) {
    logError("The introduction email to the advisor could not be sent", error);
    return null;
  }
}
