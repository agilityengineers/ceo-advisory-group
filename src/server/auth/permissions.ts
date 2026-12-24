import type { SiteRole } from "@/server/db/schema";

/**
 * What each role may do. This is the single place roles turn into
 * permissions, and it is checked on the server for every page and action.
 *
 * A chair and a co-chair are the same role: both use CHAIR_CAN below, so
 * neither can ever be given something the other lacks.
 */

export const CAPABILITIES = [
  "site.settings", // Profile & integrations: profile, domain, email, integrations
  "site.team", // Team & access
  "front_page.edit",
  "chair_page.edit",
  "meetings.edit",
  "events.edit",
  "speakers.edit",
  "leads.work", // Guests & leads board
  "landing_pages.edit",
  "advisors.manage", // Trusted Advisors setup
  "addons.view",
  "advisor.self", // a Trusted Advisor's own page
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** In the order the sidebar lists the screens. */
const CHAIR_CAN: readonly Capability[] = [
  "site.settings",
  "front_page.edit",
  "chair_page.edit",
  "site.team",
  "meetings.edit",
  "events.edit",
  "speakers.edit",
  "leads.work",
  "landing_pages.edit",
  "advisors.manage",
  "addons.view",
];

/**
 * What an assistant starts with. Team & access: "Creates and edits group
 * meeting pages and handles guest requests."
 */
export const ASSISTANT_DEFAULT: readonly Capability[] = ["meetings.edit", "leads.work"];

/**
 * The screens a chair may give an assistant: every dashboard screen. What
 * a screen lets an assistant do can still be narrower than for a chair
 * (keys stay hidden, and nobody's access can be changed), and those limits
 * are enforced where the action happens.
 */
export const ASSISTANT_GRANTABLE: readonly Capability[] = CHAIR_CAN;

const ROLE_CAN: Record<SiteRole, readonly Capability[]> = {
  chair: CHAIR_CAN,
  co_chair: CHAIR_CAN,
  assistant: ASSISTANT_DEFAULT,
  // "Their own dashboard. Edits their own advisor page only."
  advisor: ["advisor.self"],
};

/** What a role holds before any per-person choice. */
export function roleCan(role: SiteRole, capability: Capability): boolean {
  return ROLE_CAN[role].includes(capability);
}

/**
 * What one member holds. Only an assistant has a per-person list, chosen
 * by their chair; nothing stored means the usual two screens. Names that
 * are not grantable are ignored, so a stored list can never widen a role.
 */
export function capabilitiesFor(
  role: SiteRole,
  grants: readonly string[] | null | undefined,
  fullAccess = false,
): readonly Capability[] {
  // Full access is every screen a chair has, so a screen added later is included too.
  if (role === "assistant" && fullAccess) return CHAIR_CAN;
  if (role !== "assistant" || !grants) return ROLE_CAN[role];
  return ASSISTANT_GRANTABLE.filter((capability) => grants.includes(capability));
}

export function memberCan(
  role: SiteRole,
  grants: readonly string[] | null | undefined,
  capability: Capability,
  fullAccess = false,
): boolean {
  return capabilitiesFor(role, grants, fullAccess).includes(capability);
}

/** Tidies a list of screens before it is stored for an assistant. */
export function cleanGrants(grants: readonly string[]): Capability[] {
  return ASSISTANT_GRANTABLE.filter((capability) => grants.includes(capability));
}

/** The dashboard screen behind each capability, as the sidebar names it. */
export const CAPABILITY_SCREEN: Partial<Record<Capability, string>> = {
  "site.settings": "Profile & integrations",
  "front_page.edit": "Front page",
  "chair_page.edit": "Chair page",
  "site.team": "Team & access",
  "meetings.edit": "Group meeting pages",
  "events.edit": "Events",
  "speakers.edit": "Speakers",
  "leads.work": "Guests & leads",
  "landing_pages.edit": "Landing pages",
  "advisors.manage": "Trusted Advisors",
  "addons.view": "Add-ons",
};

export function isChairRole(role: SiteRole): boolean {
  return role === "chair" || role === "co_chair";
}

/** A capability only matters while the feature behind it is on for the site. */
export const CAPABILITY_FEATURE: Partial<Record<Capability, string>> = {
  // Always on, except where the account's level has no front page.
  "front_page.edit": "front_page",
  "chair_page.edit": "chair_page",
  "meetings.edit": "meetings",
  "events.edit": "events",
  "speakers.edit": "speakers",
  "leads.work": "leads",
  "landing_pages.edit": "ai_landing_pages",
  "advisors.manage": "trusted_advisors",
  "advisor.self": "trusted_advisors",
};

export const ROLE_LABEL: Record<SiteRole, string> = {
  chair: "Chair",
  co_chair: "Co-chair",
  assistant: "Assistant",
  advisor: "Trusted Advisor",
};
