import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { siteOrigin } from "@/features/front-page/metadata";
import { schema, siteDb } from "@/server/db/client";
import { appHosts, superAdminEmails } from "@/server/env";
import { postNewLeadToSlack } from "@/features/slack/store";
import { sendEmail } from "@/server/services/email";
import { ARRIVAL_HEADING, KIND_LABEL, placeLine, sizeLine, type Kind } from "./rules";
import { loadBoardTeam } from "./store";
import { logError } from "@/server/log";

/**
 * The email that tells the team somebody new is on the board.
 *
 * It is the platform writing to the team, so it goes out from the
 * platform's no-reply address with the site's name, and a reply goes to
 * the person who sent the request.
 */

/**
 * Who is told about a new person.
 *
 * On the platform's own site, which has no chair, that is the super admin
 * (the SUPER_ADMIN_EMAILS addresses), who gets in touch with the person.
 * On a chair's site:
 *
 * The board's own list ("Email when someone new arrives") decides, with
 * one exception: a group meeting page names the chairs who get its
 * requests ("Send requests to"), and for a request from that page those
 * chairs replace the chairs ticked on the board. Assistants always follow
 * the board's list, and only while they can use the board.
 */
export async function newLeadRecipients(siteId: string, options: { chairMemberIds?: string[] | null } = {}): Promise<string[]> {
  return siteDb(siteId, async (tx) => {
    const team = await loadBoardTeam(tx, siteId);
    const chairs = team.filter((member) => member.role !== "assistant");
    const named = options.chairMemberIds ? chairs.filter((chair) => options.chairMemberIds!.includes(chair.memberId)) : [];
    const chosenChairs = named.length > 0 ? named : chairs.filter((chair) => chair.notify);
    const assistants = team.filter((member) => member.role === "assistant" && member.notify);
    const emails = [...chosenChairs, ...assistants].map((member) => member.email);

    // The platform's own site has no chair: its requests go to the super admin, who chooses one.
    const site = await tx.select({ kind: schema.sites.kind }).from(schema.sites).limit(1);
    if (site[0]?.kind === "main") return [...new Set([...superAdminEmails(), ...emails])];

    if (chairs.length > 0) return [...new Set(emails)];

    // Nobody has signed in yet: tell the chair the site was set up for.
    const invited = await tx
      .select({ email: schema.invitations.email })
      .from(schema.invitations)
      .where(and(eq(schema.invitations.status, "pending"), inArray(schema.invitations.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.invitations.createdAt));
    return [...new Set([...invited.map((row) => row.email), ...emails])];
  });
}

export type NewLeadNotice = {
  site: { id: string; slug: string; name: string; kind?: "chair" | "main" };
  leadId: string;
  kind: Kind;
  name: string;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  title?: string | null;
  employees?: string | null;
  revenue?: string | null;
  /** Where the person is, when the form asked. */
  city?: string | null;
  state?: string | null;
  message?: string | null;
  sourceLabel: string;
  /** What they asked for, in a few words: "a guest seat", "a 15-minute call". */
  askedFor: string;
  /** The meeting a guest asked about, as "Headline, Thursday, March 12, 2026". */
  meeting?: string | null;
  /** The chairs a group meeting page sends its requests to. */
  chairMemberIds?: string[] | null;
};

/**
 * Tells the team about somebody new: the email to everyone who should get
 * it, then, where the site has Slack switched on and connected, a post in
 * its channel. The email always goes first and does not wait on Slack; a
 * Slack post that fails is logged and shown on the Slack card, and changes
 * nothing about the email. Never throws: the person is already on the
 * board, and a failed email is kept in the email log.
 *
 * Returns the addresses the email went to.
 */
export async function notifyNewLead(notice: NewLeadNotice): Promise<string[]> {
  const emailedTo = await emailTeam(notice);
  await postNewLeadToSlack({ site: notice.site, leadId: notice.leadId, kind: notice.kind });
  return emailedTo;
}

async function emailTeam(notice: NewLeadNotice): Promise<string[]> {
  try {
    const recipients = await newLeadRecipients(notice.site.id, { chairMemberIds: notice.chairMemberIds });
    const link = `${siteOrigin(appHosts()[0] ?? "")}/dashboard/${notice.site.slug}/leads?person=${notice.leadId}`;
    const lines = [
      `${notice.name} asked for ${notice.askedFor}.`,
      "",
      `Name: ${notice.name}`,
      notice.email ? `Email: ${notice.email}` : "",
      notice.phone ? `Mobile phone: ${notice.phone}` : "",
      notice.company ? `Company: ${notice.company}` : "",
      notice.title ? `Title: ${notice.title}` : "",
      sizeLine(notice.employees, notice.revenue) ? `Size: ${sizeLine(notice.employees, notice.revenue)}` : "",
      placeLine(notice.city, notice.state) ? `City and state: ${placeLine(notice.city, notice.state)}` : "",
      notice.meeting ? `Meeting: ${notice.meeting}` : "",
      `Came from: ${notice.sourceLabel}`,
      notice.message ? `\nTheir message:\n${notice.message}` : "",
      "",
      notice.site.kind === "main"
        ? `${KIND_LABEL[notice.kind]} added to the main site's Guests & leads board. Nobody is their chair: get in touch, and introduce them to a chair in their area.`
        : `${KIND_LABEL[notice.kind]} added to your Guests & leads board:`,
      link,
    ].filter((text, index, all) => text !== "" || (index > 0 && all[index - 1] !== ""));
    for (const to of recipients) {
      await sendEmail({
        siteId: notice.site.id,
        kind: "lead.new",
        to,
        sender: "noreply",
        fromName: notice.site.name,
        replyTo: notice.email || undefined,
        subject: `${ARRIVAL_HEADING[notice.kind]}: ${notice.name}`,
        text: lines.join("\n"),
      });
    }
    return recipients;
  } catch (error) {
    logError("The new-person email could not be sent", error);
    return [];
  }
}
