/**
 * The Email screen's words: what each kind of message is called, and how
 * what became of it is said. No server imports: the table reads them too.
 */

/** What a message is, in plain words. A kind with no entry is shown as it is kept. */
const KIND_LABEL: Record<string, string> = {
  chair_invitation: "Chair invitation",
  invitation_new_link: "New invitation link",
  team_invitation: "Team invitation",
  advisor_invitation: "Trusted Advisor invitation",
  "event.cohost_invitation": "Co-host invitation",
  outreach_invitation: "Outreach: invitation",
  outreach_feedback: "Outreach: feedback",
  outreach_addon: "Outreach: add-on",
  welcome: "Welcome",
  welcome_advisor: "Welcome, Trusted Advisor",
  "lead.new": "New person alert",
  "request.confirmation_seat": "Confirmation: guest seat",
  "request.confirmation_call": "Confirmation: CEO interview",
  "request.confirmation_introduction": "Confirmation: introduction",
  "event.signup_confirmed": "Event: registered",
  "event.signup_requested": "Event: request received",
  "event.signup_waitlist": "Event: waitlist",
  "event.signup_declined": "Event: declined",
  "event.signup_cancelled": "Event: cancelled",
  "event.signup_cohost": "Co-host alert",
  "advisor.introduction": "Introduction request",
  "advisor.changes_sent": "Advisor sent changes",
  "advisor.changes_approved": "Advisor changes approved",
  "advisor.changes_discarded": "Advisor changes not added",
  "speaker.link": "Speaker link",
  "speaker.submission": "Speaker sent details",
  "speaker.submission_approved": "Speaker details approved",
  "trusted_advisors.verification_requested": "Verification request",
  addon_question: "Add-on question",
  upgrade_question: "Upgrade question",
  payment_started: "Payment started",
  dashboard_request: "Invitation request",
  domain_live: "Domain is live",
};

export function kindLabel(kind: string): string {
  if (kind.endsWith("_test") && KIND_LABEL[kind.slice(0, -5)]) return `Test, ${KIND_LABEL[kind.slice(0, -5)].toLowerCase()}`;
  return KIND_LABEL[kind] ?? kind;
}

/** An invitation of any kind: the messages the super admin most needs to know arrived. */
export function isInvitation(kind: string): boolean {
  return kind.includes("invitation") || kind === "speaker.link";
}

export type Outcome = "delivered" | "sent" | "delayed" | "bounced" | "dropped" | "spam" | "failed" | "not_sent";

/** What became of a message, from what was kept when it was sent and what SendGrid said since. */
export function outcomeOf(row: { status: "sent" | "failed" | "logged"; delivery: string | null }): Outcome {
  if (row.status === "failed") return "failed";
  if (row.status === "logged") return "not_sent";
  if (row.delivery === "delivered") return "delivered";
  if (row.delivery === "deferred") return "delayed";
  if (row.delivery === "bounced") return "bounced";
  if (row.delivery === "dropped") return "dropped";
  if (row.delivery === "spam") return "spam";
  return "sent";
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  delivered: "Delivered",
  sent: "Sent",
  delayed: "Delayed",
  bounced: "Bounced",
  dropped: "Dropped",
  spam: "Marked as spam",
  failed: "Not sent",
  not_sent: "Written down only",
};

/** What each outcome means, for the key under the table. */
export const OUTCOME_MEANING: Record<Outcome, string> = {
  delivered: "The person's mail service took it.",
  sent: "SendGrid took it. Nothing more is known.",
  delayed: "The person's mail service asked SendGrid to try again later.",
  bounced: "The person's mail service refused it. Check the address.",
  dropped: "SendGrid did not send it, often because the address bounced or unsubscribed before.",
  spam: "The person marked it as spam. Outreach to them has stopped.",
  failed: "SendGrid refused it. The reason is shown.",
  not_sent: "No SendGrid key is set here, so nothing went out.",
};

/** Outcomes somebody should look at. */
export function needsAttention(outcome: Outcome): boolean {
  return outcome === "bounced" || outcome === "dropped" || outcome === "spam" || outcome === "failed";
}

export type EmailRow = {
  id: number;
  /** When it was sent, ready to print, in the super admin's own time zone. */
  when: string;
  to: string;
  kind: string;
  what: string;
  subject: string;
  fromName: string;
  /** The chair site it was sent for, or empty for the platform's own. */
  site: string;
  outcome: Outcome;
  /** SendGrid's reason for a bounce, a drop or a refusal. */
  detail: string;
};

export type EmailView = {
  rows: EmailRow[];
  /** How many of each outcome in the last 30 days. */
  counts: Record<Outcome, number>;
  /** True once SendGrid's signing key is set, so outcomes after "Sent" can arrive. */
  reporting: boolean;
  /** Where SendGrid's Event Webhook should post. */
  webhookAddress: string;
  /** The addresses the platform's email comes from, and where replies go. */
  senders: { invitation: string; outreach: string; notices: string; replies: string | null };
};
