import "server-only";
import { notifyNewLead } from "@/features/leads/notify";
import { allowPublicForm, honeypotTripped, TOO_MANY } from "@/features/leads/protect";
import { fieldErrors } from "@/features/leads/rules";
import { createLead } from "@/features/leads/store";
import { formatDay } from "@/features/time/zones";
import { getSiteFeatures } from "@/server/features";
import { findSiteByHost } from "@/server/tenancy/sites";
import { guestRequestSchema } from "./rules";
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
  /** What was typed, so nothing is lost when something needs fixing. */
  values?: Record<string, string>;
  /** When the request was taken. It makes "Send another request" a fresh address each time. */
  sentAt?: number;
};

const FIELDS = ["name", "email", "phone", "company", "title", "employees", "revenue", "message"] as const;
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
  const values = Object.fromEntries([...FIELDS, "consent"].map((field) => [field, typed(field)]));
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

    const parsed = guestRequestSchema(meeting.fields).safeParse(values);
    if (!parsed.success) return refused("Your request was not sent yet. Check the fields marked below.", fieldErrors(parsed.error));
    const request = parsed.data;

    if (!(await allowPublicForm({ siteId: site.id, form: "meeting", address }))) return refused(TOO_MANY);

    const { doc, program } = meeting;
    const lead = await createLead({
      siteId: site.id,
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
      sourceLabel: lead.sourceLabel,
      askedFor: "a guest seat",
      meeting: [doc.headline, formatDay(doc.date)].filter(Boolean).join(", "),
      chairMemberIds: doc.sendTo,
    });
    return { status: "sent", sentAt: Date.now() };
  } catch (error) {
    logError("A guest request failed", error);
    return refused(SOMETHING_WRONG);
  }
}
