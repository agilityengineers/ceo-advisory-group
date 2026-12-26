import { EmailLogTable } from "@/features/admin/email/EmailLogTable";
import { OUTCOME_LABEL, type Outcome } from "@/features/admin/email/rules";
import { loadEmailView } from "@/features/admin/email/store";
import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Email" };

const COUNTED: Outcome[] = ["delivered", "sent", "delayed", "bounced", "dropped", "spam", "failed"];

/**
 * Super admin: Email. Every message the platform sent, for every site,
 * and what became of it. There is no drawing for this screen: it is built
 * from the parts All chair sites is drawn with.
 */
export default async function EmailPage() {
  const viewer = await requireSuperAdmin();
  const view = await loadEmailView(viewer);

  return (
    <>
      <PageHeader kicker="Super admin" title="Email" />

      <section className="card" aria-labelledby="el-how-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="el-how-h">
          How email goes out
        </h2>
        <dl className="el-senders">
          <dt>Invitations</dt>
          <dd className="break-all">{view.senders.invitation}</dd>
          {view.senders.outreach !== view.senders.invitation ? (
            <>
              <dt>Chair outreach</dt>
              <dd className="break-all">{view.senders.outreach}</dd>
            </>
          ) : null}
          <dt>Notices</dt>
          <dd className="break-all">{view.senders.notices}</dd>
          <dt>Replies go to</dt>
          <dd className="break-all">{view.senders.replies ?? "Nobody yet. Add PLATFORM_CONTACT_EMAIL to the app's Secrets."}</dd>
        </dl>
        <p className="help" style={{ maxWidth: 860 }}>
          A message a site sends in its chair&apos;s name comes from the same addresses with the chair&apos;s name, and a reply goes to the chair. Nobody has to read
          the addresses email comes from.
        </p>
        {view.reporting ? (
          <p className="help">
            SendGrid reports what became of each message to <span className="break-all el-code">{view.webhookAddress}</span>
          </p>
        ) : (
          <p className="help" style={{ maxWidth: 860 }}>
            SendGrid is not reporting back yet, so a message shows Sent once SendGrid takes it and nothing after that. To see Delivered, Bounced and Marked as spam: in
            SendGrid, open Settings, Mail Settings, Event Webhooks, add a webhook that posts to <span className="break-all el-code">{view.webhookAddress}</span> with
            Signed Event Webhook switched on, then add its public key to the app&apos;s Secrets as <span className="el-code">SENDGRID_WEBHOOK_PUBLIC_KEY</span>.
          </p>
        )}
      </section>

      <section className="card" aria-labelledby="el-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="el-h">
          Messages
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          The latest messages the platform sent, for every site: invitations, confirmations, alerts and outreach. In the last 30 days:
        </p>
        <ul className="el-counts" aria-label="The last 30 days">
          {COUNTED.map((outcome) => (
            <li key={outcome}>
              <span className="el-count">{view.counts[outcome]}</span> {OUTCOME_LABEL[outcome].toLowerCase()}
            </li>
          ))}
        </ul>
        <EmailLogTable rows={view.rows} />
      </section>
    </>
  );
}
