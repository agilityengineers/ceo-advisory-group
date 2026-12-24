import { landingPath } from "@/features/settings/landing";
import { PLATFORM } from "@/features/platform/identity";
import { requireSiteAccess, requireViewer } from "@/server/auth/guards";
import { loadCoHosting } from "@/server/event-hosts";
import { DashboardShell } from "@/ui/DashboardShell";
import type { NavGroup } from "@/ui/nav";

/**
 * The frame for a chair who co-hosts another group's event: the events
 * they co-host, a link back to their own site if they have one, and sign
 * out. Nothing of the host site's own dashboard is here.
 */
export default async function CoHostLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireViewer();
  const coHosting = await loadCoHosting(viewer);
  const own = viewer.memberships.find((membership) => membership.role !== "advisor");
  const home = own ? await landingPath(await requireSiteAccess(own.siteSlug)) : null;

  const nav: NavGroup[] = [
    {
      label: "Co-hosting",
      links: [
        { href: "/co-host", label: "Invitations and events", exact: true },
        ...coHosting.events.map((event) => {
          const href = `/co-host/${event.siteSlug}/${event.eventId}`;
          return { href, label: event.eventName, parts: [{ href: `${href}/sign-ups`, label: "Sign-ups" }] };
        }),
      ],
    },
  ];
  if (own && home) nav.push({ label: "Your site", links: [{ href: home, label: own.siteName }] });
  return (
    <DashboardShell viewer={viewer} roleLabel="Co-host" brandName={PLATFORM.name} nav={nav}>
      {children}
    </DashboardShell>
  );
}
