import { z } from "zod";
import { block, emailAddress, EMPLOYEE_RANGES, line, phoneNumber, REVENUE_RANGES, US_STATE_CODES, type Source } from "@/features/leads/rules";

/**
 * The CEO interview form: an information exchange whose goal is a
 * 15-minute call to decide together whether a full CEO interview makes
 * sense. The wording below is the owner's; keep the framing.
 *
 * No server imports here: the form, the action and the tests read it.
 */

export const INTERVIEW = {
  heading: "Start with a 15-minute call",
  intro:
    "Think of this as an information exchange. Tell us a little about you and your business, and you will hear how the group works. The call takes 15 minutes. At the end we decide together whether a full CEO interview makes sense.",
  steps: ["Tell us about you", "Pick a time for a 15-minute call", "Decide together on a full CEO interview"],
  consent: "I agree to be contacted about this call.",
  button: "Continue to pick a time",
} as const;

/**
 * The same form on the platform's own site, where nobody is the visitor's
 * chair. There is no calendar to go on to: the super admin gets in touch
 * and introduces them to a chair in their area, so the form also asks
 * which city and state they are in, and the second step, the button and
 * the answer say what happens instead. The framing stays the owner's.
 */
export const INTERVIEW_MAIN = {
  steps: ["Tell us about you", "We introduce you to a Vistage Chair in your area", "Decide together on a full CEO interview"],
  button: "Send my request",
  /** After the site's name: "CEO Advisory Group will be in touch to introduce you ...". */
  sent: "will be in touch to introduce you to a Vistage Chair in your area.",
} as const;

/**
 * Where the visitor came from, carried by the `from` value on the link
 * that brought them: `/interview?from=chair`. Anything unknown counts as
 * the front page. Names are looked up on the server, never taken from
 * the address.
 *
 * A speaker page sends `from=speaker-<page name>`; the speaker's name is
 * looked up on the server from that page name (`speakerSlug`). The site's
 * Speakers page sends `from=speakers`.
 *
 * A landing page sends `from=landing-<page name>`; the page's industry is
 * looked up on the server (`landingSlug`), for "Landing page · <industry>",
 * and the request counts as one of the page's interview clicks.
 */
export function interviewSource(from: string | null | undefined): {
  from: string;
  source: Source;
  detail?: string;
  speakerSlug?: string;
  landingSlug?: string;
} {
  if (from === "chair") return { from, source: "chair" };
  if (from === "meeting") return { from, source: "meeting" };
  if (from === "speakers") return { from, source: "speaker" };
  const speaker = /^speaker-([a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?)$/.exec(from ?? "");
  if (speaker) return { from: speaker[0], source: "speaker", speakerSlug: speaker[1] };
  const landing = /^landing-([a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?)$/.exec(from ?? "");
  if (landing) return { from: landing[0], source: "landing", landingSlug: landing[1] };
  return { from: "front", source: "front" };
}

/** The address of the interview form, saying where the link was. */
export function interviewPath(
  base: string,
  from: "front" | "chair" | "meeting" | "speakers" | `speaker-${string}` | `landing-${string}`,
): string {
  return from === "front" ? base : `${base}?from=${from}`;
}

const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));

export const interviewSchema = z.object({
  name: needed(160, "Enter your full name."),
  email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
  phone: z.string().min(1, "Enter your mobile phone number.").pipe(phoneNumber),
  company: needed(160, "Enter your company."),
  title: needed(160, "Enter your title."),
  employees: z.enum(EMPLOYEE_RANGES, "Choose the number of employees."),
  revenue: z.enum(REVENUE_RANGES, "Choose the annual revenue."),
  message: block(2000),
  consent: z.literal("yes", "Tick the box to agree to be contacted. We cannot take your request without it."),
});
export type InterviewRequest = z.infer<typeof interviewSchema>;

/** The form on the platform's own site: the same answers, and where the person is. */
export const mainInterviewSchema = interviewSchema.extend({
  city: needed(120, "Enter your city."),
  state: z.enum(US_STATE_CODES, "Choose your state."),
});
export type MainInterviewRequest = z.infer<typeof mainInterviewSchema>;

/** A stored link the visitor may be sent on to: a web address, and nothing else. */
export function webAddress(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  return url.toString();
}

/**
 * The chair's booking link with the visitor's name and email added, so a
 * Calendly page opens with them filled in. Calendly reads `name` and
 * `email` from the address; other booking tools get the link untouched.
 * Only a web address is ever handed over: anything else stored by mistake
 * gives null, and the visitor stays on the thank-you message.
 */
export function bookingHandOff(bookingUrl: string, visitor: { name: string; email: string }): string | null {
  const checked = webAddress(bookingUrl);
  if (!checked) return null;
  const url = new URL(checked);
  if (url.hostname === "calendly.com" || url.hostname.endsWith(".calendly.com")) {
    url.searchParams.set("name", visitor.name);
    url.searchParams.set("email", visitor.email);
  }
  return url.toString();
}
