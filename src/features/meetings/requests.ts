import "server-only";
import { siteOrigin } from "@/features/front-page/metadata";
import { confirmRequest } from "@/features/leads/confirm";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { formatDay } from "@/features/time/zones";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { guestRequestSchema, meetingPath } from "./rules";
import { loadPublicMeeting } from "./store";
import { logError } from "@/server/log";

/**
 * A guest request from a group meeting page. Anyone can send one, so it
 * trusts nothing it is sent: the site comes from the address the visitor
 * used, the fields from the published page, and every value is checked here.
 */

export type GuestFormState = {
  status: "idle" | "error" | "sent";
  message?: string;
  errors?: Record<string, string>;
  /** What was typed, so nothing is lost when something needs fixing. Industries are every box that was ticked. */
  values?: Record<string, string | string[]>;
  /** When the request was taken. It makes "Send another request" a fresh address each time. */
  sentAt?: number;
};

const FIELDS = [
  "name",
  "email",
  "phone",
  "company",
  "title",
  "employees",
  "revenue",
  "profession",
  "professionOther",
  "industryOther",
  "industryOtherText",
  "idealClient",
  "referredBy",
  "message",
] as const;
const CLOSED = "This meeting is no longer taking guest requests.";
const SOMETHING_WRONG = "Something went wrong and your request was not sent. Please try again.";

/**
 * Takes one guest request. `host` is the address the visitor used and
 * `address` is where the request came from, both as the front desk reported them.
 */
export async function submitGuestRequest(host: string, address: string, formData: FormData): Promise<GuestFormState> {
  const typed = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value.slice(0, 4000) : "";
  };
  const values: Record<string, string | string[]> = Object.fromEntries([...FIELDS, "consent"].map((field) => [field, typed(field)]));
  values.industries = formData
    .getAll("industries")
    .slice(0, 100)
    .flatMap((value) => (typeof value === "string" ? [value.slice(0, 200)] : []));
  const refused = (message: string, errors?: Record<string, string>): GuestFormState => ({ status: "error", message, errors, values });

  try {
    const site = await findSiteByHost(host);
    if (!site) return refused(CLOSED);
    const features = await getSiteFeatures(site.id);
    if (!features.isOn("meetings")) return refused(CLOSED);
    const meeting = await loadPublicMeeting(site, typed("meeting"));
    if (!meeting || meeting.isPast) return refused(CLOSED);

    // A robot gets the same answer as a person and learns nothing.
    if (honeypotTripped(formData)) return { status: "sent", sentAt: Date.now() };

    const parsed = guestRequestSchema(meeting.fields, meeting.choices).safeParse(values);
    if (!parsed.success) return refused("Your request was not sent yet. Check the fields marked below.", fieldErrors(parsed.error));
    const request = parsed.data;

    if (!(await allowPublicForm({ siteId: site.id, form: "meeting", address }))) return refused(TOO_MANY);

    const { doc, program } = meeting;
    const lead = await createLead({
      siteId: site.id,
      arrivedOn: host,
      kind: "guest",
      source: "meeting",
      sourceDetail: program.short,
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      message: request.message,
      profession: request.profession,
      industries: request.industries,
      idealClient: request.idealClient,
      referredBy: request.referredBy,
      firm: meeting.fields.firm,
      programId: program.id,
      meetingPageId: meeting.id,
      consent: true,
    });
    await notifyNewLead({
      site,
      leadId: lead.id,
      kind: "guest",
      name: request.name,
      email: request.email,
      phone: request.phone,
      company: request.company,
      title: request.title,
      employees: request.employees,
      revenue: request.revenue,
      message: request.message,
      profession: request.profession,
      industries: request.industries,
      idealClient: request.idealClient,
      referredBy: request.referredBy,
      firm: meeting.fields.firm,
      sourceLabel: lead.sourceLabel,
      askedFor: "a guest seat",
      meeting: [doc.headline, formatDay(doc.date)].filter(Boolean).join(", "),
      sendTo: doc.sendTo,
    });
    // The guest hears too, from the chairs the form named. The date is said; the place is the page's to show.
    await confirmRequest({
      site,
      to: request.email,
      name: request.name,
      what: "seat",
      chairs: meeting.requestsGoTo,
      meeting: [doc.headline, formatDay(doc.date)].filter(Boolean).join(", "),
      pageUrl: `${siteOrigin(host)}${meetingPath(meeting.slug)}`,
    });
    return { status: "sent", sentAt: Date.now() };
  } catch (error) {
    logError("A guest request failed", error);
    return refused(SOMETHING_WRONG);
  }
}
