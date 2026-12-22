import "server-only";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { emailAttendee, notifyCoHosts } from "./notify";
import { datesLine, formChoices, signupSchema, type Place } from "./rules";
import { linkSignupToLead, loadPublicEvent, takeSignup } from "./store";
import { logError } from "@/server/log";

/**
 * A sign-up from an event page. Anyone can send one, so it trusts nothing
 * it is sent: the site comes from the address the visitor used, the event
 * and its rules from the published page, and every value is checked here.
 */

export type SignupFormState = {
  status: "idle" | "error" | "sent";
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so nothing is lost when something needs fixing. */
  values?: Record<string, string>;
  /** Where the person landed: it decides the thanks they see. */
  place?: Place;
  /** When the sign-up was taken. It makes "Sign up someone else" a fresh address each time. */
  sentAt?: number;
};

const FIELDS = ["name", "email", "phone", "company", "title", "attendeeType", "groupName", "consent"] as const;
const CLOSED = "This event is no longer taking sign-ups.";
const FULL = "Every seat is taken and this event has no waitlist.";
const SOMETHING_WRONG = "Something went wrong and your sign-up was not sent. Please try again.";

/**
 * Takes one sign-up. `host` is the address the visitor used and `address`
 * is where the request came from, both as the front desk reported them.
 */
export async function submitSignup(host: string, address: string, formData: FormData, now: Date = new Date()): Promise<SignupFormState> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 4000) : "";
  };
  const values = Object.fromEntries(FIELDS.map((field) => [field, typed(field)]));
  const refused = (message: string, errors?: Record<string, string>): SignupFormState => ({ status: "error", message, errors, values });

  try {
    const site = await findSiteByHost(host);
    if (!site) return refused(CLOSED);
    const features = await getSiteFeatures(site.id);
    if (!features.isOn("events")) return refused(CLOSED);
    const event = await loadPublicEvent(site, typed("event"), now);
    if (!event || event.ended) return refused(CLOSED);
    if (!event.place) return refused(FULL);

    // A robot gets the same answer as a person and learns nothing.
    if (honeypotTripped(formData)) return { status: "sent", place: event.place, sentAt: Date.now() };

    const choices = formChoices({ audience: event.doc.audience, partnersOn: features.isOn("event_partners"), groupNames: event.groups.map((group) => group.name) });
    const parsed = signupSchema(choices).safeParse(values);
    if (!parsed.success) return refused("You are not signed up yet. Check the fields marked below.", fieldErrors(parsed.error));
    const request = parsed.data;

    if (!(await allowPublicForm({ siteId: site.id, form: "event", address }))) return refused(TOO_MANY);

    const taken = await takeSignup(site, { slug: event.slug, ...request }, now);
    if (taken.outcome === "closed") return refused(taken.reason === "full" ? FULL : CLOSED);
    if (taken.duplicate) return { status: "sent", place: taken.place, sentAt: Date.now() };

    const { event: doc } = taken;
    const eventLine = [doc.name, datesLine(doc)].filter(Boolean).join(", ");
    const lead = await createLead({
      siteId: site.id,
      arrivedOn: host,
      kind: "event",
      source: "event",
      sourceDetail: doc.name,
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      details: { eventId: taken.eventId, signupId: taken.signupId, attendeeType: request.attendeeType, groupName: request.groupName },
      consent: true,
    });
    await linkSignupToLead(site.id, taken.signupId, lead.id);
    await notifyNewLead({
      site,
      leadId: lead.id,
      kind: "event",
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      sourceLabel: lead.sourceLabel,
      askedFor:
        taken.place === "confirmed"
          ? `a seat at ${eventLine} and is registered`
          : taken.place === "requested"
            ? `a seat at ${eventLine}, which waits for your approval`
            : `a seat at ${eventLine} and is on the waitlist`,
      sendTo: [...doc.hostMemberIds, ...doc.alsoSendTo],
    });
    await notifyCoHosts({ site, eventId: taken.eventId, eventName: doc.name, person: request, status: taken.place });
    await emailAttendee({ site, to: request.email, name: request.name, status: taken.place, doc, slug: taken.slug });
    return { status: "sent", place: taken.place, sentAt: Date.now() };
  } catch (error) {
    logError("An event sign-up failed", error);
    return refused(SOMETHING_WRONG);
  }
}
