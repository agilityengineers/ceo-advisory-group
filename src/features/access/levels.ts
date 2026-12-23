import type { Capability } from "@/server/auth/permissions";
import { isIntegrationFeatureKey } from "./registry";

/**
 * Account levels: what a chair's account may have.
 *
 *   Free           one page and its request form, and a short dashboard
 *   Paid           everything the super admin switches on
 *   Complimentary  the same as Paid, given by the super admin
 *
 * A level is a ceiling over the feature switches, never a second set of
 * them: a feature shows when its switch is on and the level allows it. So
 * a chair who moves down a level keeps every setting, and has it back the
 * day they move up. This file is the one place that says what a level
 * allows; everything else asks it.
 */

export const ACCOUNT_LEVELS = ["free", "paid", "complimentary"] as const;
export type AccountLevel = (typeof ACCOUNT_LEVELS)[number];

export const LEVEL_LABEL: Record<AccountLevel, string> = {
  free: "Free",
  paid: "Paid",
  complimentary: "Complimentary",
};

export const LEVEL_NOTE: Record<AccountLevel, string> = {
  free: "One page with its request form, and a short dashboard.",
  paid: "Everything switched on for the site in Feature access.",
  complimentary: "The same as Paid, given by you.",
};

export function isAccountLevel(value: unknown): value is AccountLevel {
  return typeof value === "string" && (ACCOUNT_LEVELS as readonly string[]).includes(value);
}

/** Things an account has that are not a feature switch or a screen. */
export type Allowance =
  /** An address of its own under the main domain, such as jane-doe.<root domain>. */
  | "own_address"
  /** A domain the chair brings. */
  | "own_domain";

/** The features a free account can use, whatever the switches say. */
const FREE_FEATURES: ReadonlySet<string> = new Set(["leads", "chair_page", "onboarding"]);

/** The screens a free account has: Profile, the chair's page, Guests & leads and Add-ons. */
const FREE_CAPABILITIES: ReadonlySet<Capability> = new Set<Capability>(["site.settings", "chair_page.edit", "leads.work", "addons.view"]);

/** True for the levels with nothing held back. */
export function hasFullAccount(level: AccountLevel): boolean {
  return level !== "free";
}

/** Whether a feature or an integration can be on at this level. */
export function levelAllowsFeature(level: AccountLevel, featureKey: string): boolean {
  if (hasFullAccount(level)) return true;
  // A free account connects no service of its own.
  if (isIntegrationFeatureKey(featureKey)) return false;
  return FREE_FEATURES.has(featureKey);
}

/** Whether a screen exists at this level. */
export function levelAllowsCapability(level: AccountLevel, capability: Capability): boolean {
  return hasFullAccount(level) || FREE_CAPABILITIES.has(capability);
}

/** What a free account has of these: none. */
const FREE_ALLOWANCES: ReadonlySet<Allowance> = new Set<Allowance>();

export function levelAllows(level: AccountLevel, allowance: Allowance): boolean {
  return hasFullAccount(level) || FREE_ALLOWANCES.has(allowance);
}

/** What moving up adds, in the words shown to a free chair. */
export const PAID_ADDS: readonly string[] = [
  "An address of your own, and your own domain if you have one",
  "A full website with a front page, in a design you choose",
  "Group meeting pages, events and speaker pages",
  "Co-chairs and assistants",
];
