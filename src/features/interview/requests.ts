import "server-only";
import { bookingLink, loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { confirmRequest } from "@/features/leads/confirm";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors, US_STATES } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { groupChairsOf } from "@/features/groups/public";
import { landingGroup, landingInterviewSource } from "@/features/landing-pages/store";
import { speakerNameForSource } from "@/features/speakers/store";
import { getSiteFeatures } from "@/server/features";
import { readFreePath } from "@/features/free-pages/rules";
import { findFreePage, freeChairOf } from "@/server/free-pages";
import { stripPort } from "@/server/tenancy/host";
import { findHomeSite, findSiteByHost, findSiteById, isMainSite, type SiteRecord } from "@/server/tenancy/sites";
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
async function siteAskedOf(host: string, asked: string): Promise<{ site: SiteRecord; freePage: boolean } | null> {
  const site = await findSiteByHost(host);
  if (!site) return null;
  if (!isMainSite(site)) return { site, freePage: false };
  const page = readFreePath(asked.split("?")[0]);
  if (!page) return { site, freePage: false };
  const found = await findFreePage(page.path);
  // An address that is no longer a free chair's page takes no request: its form has moved with it.
  if (!found || found.movedTo || found.fullAccount) return null;
  const theirs = await findSiteById(found.siteId);
  return theirs ? { site: theirs, freePage: true } : null;
}

/** "GA" for "Georgia" or "ga", as the board keeps a state. Anything else as it was typed. */
function stateCode(state: string): string {
  const typed = state.trim().toLowerCase();
  return US_STATES.find(([code, name]) => code.toLowerCase() === typed || name.toLowerCase() === typed)?.[0] ?? state.trim();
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
    const found = await siteAskedOf(host, asked);
    if (!found) return refused(UNAVAILABLE);
    const { site } = found;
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
    // The platform's own site has no chair. Once the super admin has named a home site, what is asked
    // there lands on that site's board, kept apart from its own people, and its team is told.
    const home = await findHomeSite();
    const general = isMainSite(site) && home ? home : null;
    const board = general ?? site;
    const lead = await createLead({
      siteId: board.id,
      arrivedOn: host,
      kind: "lead",
      source: came.source,
      sourceDetail: general ? stripPort(host) : detail,
      cameThrough: general ? "general" : "own",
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
      site: board,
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

    // A free chair's page is on the platform's own domain: the home site's board keeps a copy of what was
    // asked there, apart from its own people. Nobody is emailed about it, and it never holds up the visitor.
    if (found.freePage && home && home.id !== site.id) {
      try {
        const chair = await freeChairOf(site.id);
        await createLead({
          siteId: home.id,
          arrivedOn: host,
          kind: "lead",
          source: "chair",
          sourceDetail: chair?.name,
          cameThrough: "other_chair",
          viaSiteId: site.id,
          viaChair: chair?.name ?? site.name,
          name: request.name,
          email: request.email,
          phone: request.phone,
          company: request.company,
          title: request.title,
          employees: request.employees,
          revenue: request.revenue,
          city: chair?.city || null,
          state: chair ? stateCode(chair.state) || null : null,
          message: request.message,
          consent: true,
        });
      } catch (error) {
        logError("Copying a free chair's request to the home board", error);
      }
    }

    // With co-chairs the request has gone to both; the booking link is the first chair's that has one.
    // From a landing page, it is the first of the group's own chairs that has one.
    const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
    const booking = group ? (bookingLink({ chairs: groupChairsOf(view.everyChair, group) }) ?? bookingLink(view)) : bookingLink(view);
    if (booking) handOff = bookingHandOff(booking, request);

    // The person hears too: from the chairs who got the request, or, on the platform's own site, from nobody by name.
    const answering = isMainSite(site) ? [] : group ? groupChairsOf(view.everyChair, group) : view.chairs;
    await confirmRequest({ site, to: request.email, name: request.name, what: "call", chairs: answering.map((chair) => chair.name), bookingUrl: isMainSite(site) ? null : booking });
  } catch (error) {
    logError("A CEO interview request failed", error);
    return refused(SOMETHING_WRONG);
  }
  return { state: { status: "sent" }, handOff };
}
