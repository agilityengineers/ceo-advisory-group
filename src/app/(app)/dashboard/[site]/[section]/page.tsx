import { notFound } from "next/navigation";
import { requireSiteAccess } from "@/server/auth/guards";
import type { Capability } from "@/server/auth/permissions";
import { primaryAddress } from "@/server/tenancy/sites";
import { PageHeader } from "@/ui/DashboardShell";

/**
 * Screens that are next in the build order. Each already enforces who may
 * open it and whether its feature is on; the screen itself arrives in the
 * step named here.
 */
const SCREENS: Record<string, { title: string; capability?: Capability; step: number; chairOnly?: boolean }> = {
  profile: { title: "Profile & integrations", capability: "site.settings", step: 3 },
  team: { title: "Team & access", capability: "site.team", step: 3 },
  "front-page": { title: "Front page", capability: "front_page.edit", step: 4 },
  "chair-page": { title: "Chair page", capability: "chair_page.edit", step: 5 },
  meetings: { title: "Group meeting pages", capability: "meetings.edit", step: 6 },
  leads: { title: "Guests & leads", capability: "leads.work", step: 6 },
  speakers: { title: "Speakers", capability: "speakers.edit", step: 7 },
  events: { title: "Events", capability: "events.edit", step: 8 },
  "trusted-advisors": { title: "Trusted Advisors", chairOnly: true, step: 9 },
  "landing-pages": { title: "Landing pages", capability: "landing_pages.edit", step: 10 },
  "add-ons": { title: "Add-ons", capability: "addons.view", step: 11 },
};

export async function generateMetadata(props: { params: Promise<{ section: string }> }) {
  const { section } = await props.params;
  return { title: SCREENS[section]?.title ?? "Not found" };
}

export default async function SectionPage(props: { params: Promise<{ site: string; section: string }> }) {
  const { site, section } = await props.params;
  const screen = SCREENS[section];
  if (!screen) notFound();
  const context = await requireSiteAccess(site, screen.capability);
  if (screen.chairOnly && context.role !== "chair" && context.role !== "co_chair") notFound();

  return (
    <>
      <PageHeader kicker={await primaryAddress(context.site)} title={screen.title} />
      <section className="card" style={{ marginTop: 22, maxWidth: 760 }}>
        <h2 className="h2">This screen is being built</h2>
        <p className="prose">
          {screen.title} arrives in step {screen.step} of the build. Access to it is already enforced:
          you are seeing this because your role may use it and it is switched on for this site.
        </p>
      </section>
    </>
  );
}
