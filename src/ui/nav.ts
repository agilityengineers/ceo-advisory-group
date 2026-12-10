import type { Capability } from "@/server/auth/permissions";

/**
 * The dashboard sidebar. Groups and order are as drawn. A link appears
 * only when the person's role allows it and the feature is on for the site.
 */

export type NavLink = { href: string; label: string };
export type NavGroup = { label: string; admin?: boolean; links: NavLink[] };

export type NavInput = {
  siteSlug: string | null;
  can: (capability: Capability) => boolean;
  isChair: boolean;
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
      label: "Set up your site",
      links: [
        ...link(input.can("site.settings"), "profile", "Profile & integrations"),
        ...link(input.can("front_page.edit"), "front-page", "Front page"),
        ...link(input.can("chair_page.edit"), "chair-page", "Chair page"),
        ...link(input.can("site.team"), "team", "Team & access"),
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
      label: "Grow your group",
      links: [
        ...link(input.can("leads.work"), "leads", "Guests & leads"),
        ...link(input.can("landing_pages.edit"), "landing-pages", "Landing pages"),
        // Until the group is verified, a chair still needs the page to ask.
        ...link(
          input.isChair && (input.trustedAdvisorsOn || !input.taVerified),
          "trusted-advisors",
          "Trusted Advisors",
        ),
        ...link(input.can("addons.view"), "add-ons", "Add-ons"),
      ],
    });
  }

  if (input.isSuperAdmin) {
    groups.push({
      label: "Super admin only",
      admin: true,
      links: [
        { href: "/admin/sites", label: "All chair sites" },
        { href: "/admin/outreach", label: "Chair outreach" },
      ],
    });
  }

  return groups.filter((g) => g.links.length > 0);
}
