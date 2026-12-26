import "server-only";
import { bookingLink, loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { bookingHandOff } from "@/features/interview/rules";
import { confirmRequest } from "@/features/leads/confirm";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { speakerRequestSchema } from "./rules";
import { loadPublicSpeaker } from "./store";
import { logError } from "@/server/log";

/**
 * A request from a speaker page: a guest seat while the meeting is coming
 * up, a CEO interview once it is over. Anyone can send one, so it trusts
 * nothing it is sent: the site comes from the address the visitor used,
 * which form the page shows from the published page, and every value is
 * checked here.
 */

export type SpeakerFormState = {
  status: "idle" | "error" | "sent";
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so nothing is lost when something needs fixing. */
  values?: Record<string, string>;
  sentAt?: number;
};

const FIELDS = ["name", "email", "company", "title", "employees", "revenue", "consent"] as const;
const CLOSED = "This page is not taking requests right now.";
const SOMETHING_WRONG = "Something went wrong and your request was not sent. Please try again.";

export async function submitSpeakerRequest(
  host: string,
  address: string,
  formData: FormData,
): Promise<{ state: SpeakerFormState; handOff: string | null }> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 4000) : "";
  };
  const values = Object.fromEntries(FIELDS.map((field) => [field, typed(field)]));
  const refused = (message: string, errors?: Record<string, string>) => ({
    state: { status: "error", message, errors, values } satisfies SpeakerFormState,
    handOff: null,
  });

  try {
    const site = await findSiteByHost(host);
    if (!site) return refused(CLOSED);
    if (!(await getSiteFeatures(site.id)).isOn("speakers")) return refused(CLOSED);
    const page = await loadPublicSpeaker(site, typed("speaker"));
    if (!page || !page.form) return refused(CLOSED);

    // A robot gets the same answer as a person and learns nothing.
    if (honeypotTripped(formData)) return { state: { status: "sent", sentAt: Date.now() }, handOff: null };

    const parsed = speakerRequestSchema.safeParse(values);
    if (!parsed.success) return refused("Your request was not sent yet. Check the fields marked below.", fieldErrors(parsed.error));
    const request = parsed.data;

    if (!(await allowPublicForm({ siteId: site.id, form: "speaker", address }))) return refused(TOO_MANY);

    const seat = page.form === "seat";
    const meeting = seat && page.current?.kind === "meeting" ? page.current : null;
    const lead = await createLead({
      siteId: site.id,
      arrivedOn: host,
      kind: seat ? "guest" : "lead",
      source: "speaker",
      sourceDetail: page.doc.name,
      name: request.name,
      email: request.email,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      programId: meeting?.programId ?? null,
      meetingPageId: meeting?.targetId ?? null,
      consent: true,
    });
    await notifyNewLead({
      site,
      leadId: lead.id,
      kind: seat ? "guest" : "lead",
      name: request.name,
      email: request.email,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      sourceLabel: lead.sourceLabel,
      askedFor: seat ? "a guest seat" : "a CEO interview",
      meeting: meeting ? [meeting.title, page.date].filter(Boolean).join(", ") : null,
      chairMemberIds: page.doc.next.sendTo,
    });

    // After the meeting this is a CEO interview: like the interview form, it goes on to the chair's booking link.
    let handOff: string | null = null;
    if (!seat) {
      const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
      const booking = bookingLink(view);
      if (booking) handOff = bookingHandOff(booking, request);
      await confirmRequest({ site, to: request.email, name: request.name, what: "call", bookingUrl: booking });
    } else {
      await confirmRequest({ site, to: request.email, name: request.name, what: "seat", meeting: meeting ? [meeting.title, page.date].filter(Boolean).join(", ") : null });
    }
    return { state: { status: "sent", sentAt: Date.now() }, handOff };
  } catch (error) {
    logError("A speaker page form failed", error);
    return refused(SOMETHING_WRONG);
  }
}
