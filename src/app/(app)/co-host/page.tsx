import { CoHostInvitations } from "@/features/events/CoHostInvitations";
import { CoHostedCard } from "@/features/events/EventsList";
import { requireViewer } from "@/server/auth/guards";
import { loadCoHosting } from "@/server/event-hosts";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Co-hosting" };

/** Invitations to co-host another group's event, and the events this person co-hosts. */
export default async function CoHostPage() {
  const viewer = await requireViewer();
  const { invitations, events } = await loadCoHosting(viewer);
  return (
    <>
      <PageHeader kicker="Co-hosting" title="Events you co-host" lead="Events other chairs invited you to co-host with them." />
      <div className="cols">
        <div className="col col-main">
          {invitations.length > 0 ? <CoHostInvitations items={invitations} /> : null}
          {events.length > 0 ? <CoHostedCard items={events} /> : null}
          {invitations.length === 0 && events.length === 0 ? (
            <section className="card">
              <h2 className="h2">Nothing to co-host yet</h2>
              <p className="prose">When a chair invites you to co-host an event, the invitation waits here for you. Ask them to send it to {viewer.email}.</p>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
