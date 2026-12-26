import type { Capability } from "@/server/auth/permissions";
import type { MenuGroupingMode } from "./dashboard-prefs";

/**
 * The dashboard sidebar. Groups and order are as drawn. A link appears
 * only when the person's role allows it and the feature is on for the site.
 */

export type NavLink = {
  href: string;
  label: string;
  /** Links to the parts of the page, shown beneath it while it is the current page. */
  parts?: NavLink[];
  /** Current only at this very address, not at the addresses beneath it. */
  exact?: boolean;
};
export type NavGroup = { label: string; admin?: boolean; links: NavLink[] };

export type NavInput = {
  siteSlug: string | null;
  can: (capability: Capability) => boolean;
  /**
   * Trusted Advisors setup: a chair, or an assistant the chair has given
   * that screen. Asked apart from `can` because the screen is also where a
   * chair asks for the feature to be switched on.
   */
  managesAdvisors: boolean;
  /** Trusted Advisors: the feature is on for the site. */
  trustedAdvisorsOn: boolean;
  /** Trusted Advisors: the group has been verified by the super admin. */
  taVerified: boolean;
  isSuperAdmin: boolean;
  /** Which sidebar grouping preset to use. Defaults to "original". */
  grouping?: MenuGroupingMode;
  /** This person's guided set-up is still open: Get started leads the menu until they finish it. */
  gettingStarted?: boolean;
};

export function buildNav(input: NavInput): NavGroup[] {
  const groups: NavGroup[] = [];
  const base = input.siteSlug ? `/dashboard/${input.siteSlug}` : null;
  const grouping = input.grouping ?? "original";

  if (base) {
    const link = (when: boolean, path: string, label: string): NavLink[] =>
      when ? [{ href: `${base}/${path}`, label }] : [];

    const profileLinks = link(input.can("site.settings"), "profile", "Profile & integrations").map((profile) => ({
      ...profile,
      parts: [
        { href: `${profile.href}#profile`, label: "Your profile" },
        { href: `${profile.href}#domain`, label: "Domain" },
        { href: `${profile.href}#email`, label: "Email" },
        { href: `${profile.href}#integrations`, label: "Integrations" },
      ],
    }));

    const frontPageParts = [
      { href: `${base}/front-page#templates`, label: "Template" },
      { href: `${base}/front-page#logo`, label: "Logo" },
      { href: `${base}/front-page#videos`, label: "Videos" },
      { href: `${base}/front-page#feeds`, label: "Articles & RSS feeds" },
      { href: `${base}/front-page#banner`, label: "Promo banner" },
      ...(grouping === "by_area" ? [{ href: `${base}/front-page#footer`, label: "Footer & legal" }] : []),
    ];
    const frontPageLinks = link(input.can("front_page.edit"), "front-page", "Front page").map((frontPage) => ({
      ...frontPage,
      parts: frontPageParts,
    }));

    const chairPageLinks = link(input.can("chair_page.edit"), "chair-page", "Chair page");
    const teamLinks = link(input.can("site.team"), "team", "Team & access");
    const meetingsLinks = link(input.can("meetings.edit"), "meetings", "Group meeting pages");
    const eventsLinks = link(input.can("events.edit"), "events", "Events");
    const speakersLinks = link(input.can("speakers.edit"), "speakers", "Speakers");
    const leadsLinks = link(input.can("leads.work"), "leads", "Guests & leads");
    const landingPagesLinks = link(input.can("landing_pages.edit"), "landing-pages", "Landing pages");
    // Until the group is verified, a chair still needs the page to ask.
    const advisorsLinks = link(
      input.managesAdvisors && (input.trustedAdvisorsOn || !input.taVerified),
      "trusted-advisors",
      "Trusted Advisors",
    );
    const addOnsLinks = link(input.can("addons.view"), "add-ons", "Add-ons");
    // Not in the drawings: the owner's addition, first in the menu while a chair's first set-up is open.
    const getStartedLinks = link(input.gettingStarted === true, "get-started", "Get started");

    if (grouping === "by_area") {
      // "Set up your site" has no place in this grouping, so the link gets a heading of its own.
      groups.push({ label: "Start here", links: getStartedLinks });
      groups.push({
        label: "Website & pages",
        links: [...frontPageLinks, ...chairPageLinks, ...landingPagesLinks, ...advisorsLinks],
      });
      groups.push({
        label: "Meetings & events",
        links: [...meetingsLinks, ...eventsLinks, ...speakersLinks],
      });
      groups.push({
        label: "Guests & add-ons",
        links: [...leadsLinks, ...addOnsLinks],
      });
      groups.push({
        label: "Settings",
        links: [...profileLinks, ...teamLinks],
      });
    } else {
      groups.push({
        label: "Set up your site",
        links: [...getStartedLinks, ...profileLinks, ...frontPageLinks, ...chairPageLinks, ...teamLinks],
      });
      groups.push({
        label: "Meetings & events",
        links: [...meetingsLinks, ...eventsLinks, ...speakersLinks],
      });
      groups.push({
        label: "Grow your group",
        links: [...leadsLinks, ...landingPagesLinks, ...advisorsLinks, ...addOnsLinks],
      });
    }
  }

  if (input.isSuperAdmin) {
    groups.push({
      label: grouping === "by_area" ? "Super admin" : "Super admin only",
      admin: true,
      links: [
        { href: "/admin/sites", label: "All chair sites" },
        { href: "/admin/outreach", label: "Chair outreach" },
        { href: "/admin/dashboards", label: "Dashboards" },
        // The platform's own site: its requests, and from there its front page.
        { href: "/admin/main-site", label: "Main site" },
        // Pages on the main site that list the chairs in one place.
        { href: "/admin/areas", label: "Areas" },
        // What chairs can pay for, and each chair's account.
        { href: "/admin/billing", label: "Plans & billing" },
        // Everyone who has signed in, and View as.
        { href: "/admin/people", label: "People" },
        // Every message the platform sent, and what became of it.
        { href: "/admin/email", label: "Email" },
      ],
    });
  }

  return groups.filter((g) => g.links.length > 0);
}
