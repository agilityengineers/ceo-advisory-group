import { redirect } from "next/navigation";
import { membershipToSetUp, onboardingStanding } from "@/features/onboarding/store";
import { landingPath } from "@/features/settings/landing";
import { requireSiteAccess, requireViewer } from "@/server/auth/guards";
import { claimInvitations } from "@/server/auth/viewer";
import { loadCoHosting } from "@/server/event-hosts";

export const metadata = { title: "Dashboard" };

/**
 * Sends each person to the right place after sign-in:
 * a chair or co-chair to Get started while their first set-up is open,
 * then to Front page once their profile has a name, and to Profile &
 * integrations before that; an assistant to the first screen they may
 * use; the super admin to All chair sites when they have no site of their
 * own.
 */
export default async function DashboardEntry() {
  const viewer = await requireViewer();

  // Someone who already had an account may have been invited to a site
  // since. Their memberships were read before the claim, so start again.
  const claimed = await claimInvitations(viewer);
  if (claimed > 0) redirect("/dashboard");

  // An invitation to co-host an event waits for an answer first.
  const coHosting = await loadCoHosting(viewer);
  if (coHosting.invitations.length > 0) redirect("/co-host");

  const staff = viewer.memberships.filter((m) => m.role !== "advisor");
  // Someone with more than one site goes first to the one whose set-up is waiting for them,
  // while that site would really send them there (its switch may be off).
  const waiting = await membershipToSetUp(staff);
  if (waiting && waiting !== staff[0]) {
    const context = await requireSiteAccess(waiting.siteSlug);
    if ((await onboardingStanding(context)).sendThere) redirect(`/dashboard/${context.site.slug}/get-started`);
  }
  if (staff[0]) {
    const context = await requireSiteAccess(staff[0].siteSlug);
    const target = await landingPath(context);
    if (target) redirect(target);
  }
  if (viewer.isSuperAdmin) redirect("/admin/sites");
  // A chair from another group whose only business here is the events they co-host.
  if (staff.length === 0 && coHosting.events.length > 0) redirect("/co-host");
  // A Trusted Advisor has their own screen, and no dashboard of the site.
  if (staff.length === 0 && viewer.memberships.some((m) => m.role === "advisor")) redirect("/advisor");

  // An assistant whose chair has switched every screen off still belongs to the site.
  const waitingForAccess = staff.length > 0;
  return (
    <main id="main" style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "var(--ink)" }}>
        {waitingForAccess ? "You have no screens to use yet" : "Your account is not linked to a site yet"}
      </h1>
      <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
        {waitingForAccess
          ? `You are signed in as ${viewer.email}. Ask your chair to give you access under Team & access.`
          : `You are signed in as ${viewer.email}. Ask the person who invited you to send the invitation again, to this email address.`}
      </p>
    </main>
  );
}
