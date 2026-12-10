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

const CHAIR_CAN: readonly Capability[] = [
  "site.settings",
  "site.team",
  "front_page.edit",
  "chair_page.edit",
  "meetings.edit",
  "events.edit",
  "speakers.edit",
  "leads.work",
  "landing_pages.edit",
  "advisors.manage",
  "addons.view",
];

const ROLE_CAN: Record<SiteRole, readonly Capability[]> = {
  chair: CHAIR_CAN,
  co_chair: CHAIR_CAN,
  // Team & access: "Creates and edits group meeting pages and handles guest requests."
  assistant: ["meetings.edit", "leads.work"],
  // "Their own dashboard. Edits their own advisor page only."
  advisor: ["advisor.self"],
};

export function roleCan(role: SiteRole, capability: Capability): boolean {
  return ROLE_CAN[role].includes(capability);
}

export function isChairRole(role: SiteRole): boolean {
  return role === "chair" || role === "co_chair";
}

/** A capability only matters while the feature behind it is on for the site. */
export const CAPABILITY_FEATURE: Partial<Record<Capability, string>> = {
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
