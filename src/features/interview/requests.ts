import "server-only";
import { bookingLink, loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { groupChairsOf } from "@/features/groups/public";
import { landingGroup, landingInterviewSource } from "@/features/landing-pages/store";
import { speakerNameForSource } from "@/features/speakers/store";
import { getSiteFeatures } from "@/server/features";
import { readFreePath } from "@/features/free-pages/rules";
import { findFreePage } from "@/server/free-pages";
import { findSiteByHost, findSiteById, isMainSite, type SiteRecord } from "@/server/tenancy/sites";
import { bookingHandOff, interviewSchema, interviewSource, mainInterviewSchema, type InterviewRequest } from "./rules";
import { logError } from "@/server/log";

/**
 * A request from the CEO interview form. Anyone can send one, so it
 * trusts nothing it is sent: the site comes from the address the visitor
 * used and every value is checked here. A good request becomes a lead on
 * the board, the team is told, and the visitor goes on to the chair's
 * booking link.
 *
 * On the platform's own site there is no chair to book with: the form
 * also asks the visitor's city and state, the super admin is told, and
 * the visitor is told they will hear from us.
 */

export type InterviewFormState = {
  status: "idle" | "error" | "sent";
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so nothing is lost when something needs fixing. */
  values?: Record<string, string>;
};

/**
 * Whose form this is. The site is the one at the address the visitor
 * used; on the platform's own site, a free chair's page has a form of its
 * own, and the request is theirs. Never read from a field.
 */
async function siteAskedOf(host: string, asked: string): Promise<SiteRecord | null> {
  const site = await findSiteByHost(host);
  if (!site || !isMainSite(site)) return site;
  const page = readFreePath(asked.split("?")[0]);
  if (!page) return site;
  const found = await findFreePage(page.path);
  // An address that is no longer a free chair's page takes no request: its form has moved with it.
  if (!found || found.movedTo || found.fullAccount) return null;
  return findSiteById(found.siteId);
}

const FIELDS = ["name", "email", "phone", "company", "title", "city", "state", "employees", "revenue", "message", "consent"] as const;
const UNAVAILABLE = "This form is not taking requests right now. Please call instead.";
const SOMETHING_WRONG = "Something went wrong and your request was not sent. Please try again.";

/**
 * Takes one request. `host` is the address the visitor used and `address`
 * is where the request came from, both as the front desk reported them.
 * `asked` is the page the form was sent from, also as the front desk saw
 * it: on the main domain, a free chair's page has its own form, and the
 * request is that chair's.
 * `handOff` is where to send the visitor next, when the chair has a booking link.
 */
export async function submitInterviewRequest(
  host: string,
  address: string,
  formData: FormData,
  asked = "",
): Promise<{ state: InterviewFormState; handOff: string | null }> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 4000) : "";
  };
  const values = Object.fromEntries(FIELDS.map((field) => [field, typed(field)]));
  const refused = (message: string, errors?: Record<string, string>) => ({
    state: { status: "error", message, errors, values } satisfies InterviewFormState,
    handOff: null,
  });

  let handOff: string | null = null;
  try {
    const site = await siteAskedOf(host, asked);
    if (!site) return refused(UNAVAILABLE);
    const features = await getSiteFeatures(site.id);
    if (!features.isOn("leads")) return refused(UNAVAILABLE);

    // A robot gets the same answer as a person and learns nothing.
    if (honeypotTripped(formData)) return { state: { status: "sent" }, handOff: null };

    // The platform's own site has no chair, so it also asks where the person is. A chair's site does not, and keeps nothing sent in those fields.
    const NOT_SENT = "Your request was not sent yet. Check the fields marked below.";
    let request: InterviewRequest;
    let place: { city: string | null; state: string | null } = { city: null, state: null };
    if (isMainSite(site)) {
      const parsed = mainInterviewSchema.safeParse(values);
      if (!parsed.success) return refused(NOT_SENT, fieldErrors(parsed.error));
      request = parsed.data;
      place = { city: parsed.data.city, state: parsed.data.state };
    } else {
      const parsed = interviewSchema.safeParse(values);
      if (!parsed.success) return refused(NOT_SENT, fieldErrors(parsed.error));
      request = parsed.data;
    }

    if (!(await allowPublicForm({ siteId: site.id, form: "interview", address }))) return refused(TOO_MANY);

    const came = interviewSource(typed("from"));
    // A speaker's name, or a landing page's industry, comes from the published page, never from the address.
    const detail =
      came.speakerSlug && features.isOn("speakers")
        ? await speakerNameForSource(site.id, came.speakerSlug)
        : came.landingSlug && features.isOn("ai_landing_pages")
          ? ((await landingInterviewSource(site.id, came.landingSlug)) ?? undefined)
          : came.detail;
    // A request from a landing page goes to the chairs who lead its group.
    const group = came.landingSlug && features.isOn("ai_landing_pages") ? await landingGroup(site.id, came.landingSlug) : null;
    const lead = await createLead({
      siteId: site.id,
      arrivedOn: host,
      kind: "lead",
      source: came.source,
      sourceDetail: detail,
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      ...place,
      message: request.message,
      consent: true,
    });
    await notifyNewLead({
      site,
      leadId: lead.id,
      kind: "lead",
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      ...place,
      message: request.message,
      sourceLabel: lead.sourceLabel,
      askedFor: "a 15-minute call",
      chairMemberIds: group?.chairMemberIds ?? null,
    });

    // With co-chairs the request has gone to both; the booking link is the first chair's that has one.
    // From a landing page, it is the first of the group's own chairs that has one.
    const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
    const booking = group ? (bookingLink({ chairs: groupChairsOf(view.everyChair, group) }) ?? bookingLink(view)) : bookingLink(view);
    if (booking) handOff = bookingHandOff(booking, request);
  } catch (error) {
    logError("A CEO interview request failed", error);
    return refused(SOMETHING_WRONG);
  }
  return { state: { status: "sent" }, handOff };
}
