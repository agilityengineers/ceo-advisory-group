import type { Capability } from "@/server/auth/permissions";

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
};

export function buildNav(input: NavInput): NavGroup[] {
  const groups: NavGroup[] = [];
  const base = input.siteSlug ? `/dashboard/${input.siteSlug}` : null;

  if (base) {
    const link = (when: boolean, path: string, label: string): NavLink[] =>
      when ? [{ href: `${base}/${path}`, label }] : [];

    groups.push({
      label: "Website & pages",
      links: [
        ...link(input.can("front_page.edit"), "front-page", "Front page").map((frontPage) => ({
          ...frontPage,
          parts: [
            { href: `${frontPage.href}#templates`, label: "Template" },
            { href: `${frontPage.href}#logo`, label: "Logo" },
            { href: `${frontPage.href}#videos`, label: "Videos" },
            { href: `${frontPage.href}#feeds`, label: "Articles & RSS feeds" },
            { href: `${frontPage.href}#banner`, label: "Promo banner" },
            { href: `${frontPage.href}#footer`, label: "Footer & legal" },
          ],
        })),
        ...link(input.can("chair_page.edit"), "chair-page", "Chair page"),
        ...link(input.can("landing_pages.edit"), "landing-pages", "Landing pages"),
        // Until the group is verified, a chair still needs the page to ask.
        ...link(
          input.managesAdvisors && (input.trustedAdvisorsOn || !input.taVerified),
          "trusted-advisors",
          "Trusted Advisors",
        ),
      ],
    });
    groups.push({
      label: "Meetings & events",
      links: [
        ...link(input.can("meetings.edit"), "meetings", "Group meeting pages"),
        ...link(input.can("events.edit"), "events", "Events"),
        ...link(input.can("speakers.edit"), "speakers", "Speakers"),
      ],
    });
    groups.push({
      label: "Guests & add-ons",
      links: [
        ...link(input.can("leads.work"), "leads", "Guests & leads"),
        ...link(input.can("addons.view"), "add-ons", "Add-ons"),
      ],
    });
    groups.push({
      label: "Settings",
      links: [
        ...link(input.can("site.settings"), "profile", "Profile & integrations").map((profile) => ({
          ...profile,
          parts: [
            { href: `${profile.href}#profile`, label: "Your profile" },
            { href: `${profile.href}#domain`, label: "Domain" },
            { href: `${profile.href}#email`, label: "Email" },
            { href: `${profile.href}#integrations`, label: "Integrations" },
          ],
        })),
        ...link(input.can("site.team"), "team", "Team & access"),
      ],
    });
  }

  if (input.isSuperAdmin) {
    groups.push({
      label: "Super admin",
      admin: true,
      links: [
        { href: "/admin/sites", label: "All chair sites" },
        { href: "/admin/outreach", label: "Chair outreach" },
      ],
    });
  }

  return groups.filter((g) => g.links.length > 0);
}
