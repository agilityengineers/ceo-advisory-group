/**
 * Per-chair dashboard and left-hand menu preferences, configured by the
 * super admin on All chair sites.
 */

export const MENU_GROUPING_MODES = ["original", "by_area"] as const;
export type MenuGroupingMode = (typeof MENU_GROUPING_MODES)[number];

export const MENU_COLLAPSE_MODES = ["start_open", "accordion", "always_open"] as const;
export type MenuCollapseMode = (typeof MENU_COLLAPSE_MODES)[number];

export const MENU_SCROLL_MODES = ["floating", "static"] as const;
export type MenuScrollMode = (typeof MENU_SCROLL_MODES)[number];

export const START_PAGES = ["front-page", "leads", "meetings", "events", "profile"] as const;
export type StartPage = (typeof START_PAGES)[number];

export type DashboardPreferences = {
  menuGrouping: MenuGroupingMode;
  menuCollapse: MenuCollapseMode;
  menuScroll: MenuScrollMode;
  startPage: StartPage;
};

export const DEFAULT_DASHBOARD_PREFERENCES: DashboardPreferences = {
  menuGrouping: "original",
  menuCollapse: "start_open",
  menuScroll: "floating",
  startPage: "front-page",
};

export const MENU_GROUPING_OPTIONS: readonly { value: MenuGroupingMode; label: string }[] = [
  { value: "original", label: "Original (4 groups)" },
  { value: "by_area", label: "By work area (5 groups)" },
];

export const MENU_COLLAPSE_OPTIONS: readonly { value: MenuCollapseMode; label: string }[] = [
  { value: "start_open", label: "Start open (collapsible)" },
  { value: "accordion", label: "Auto-collapse (accordion)" },
  { value: "always_open", label: "Always open" },
];

export const MENU_SCROLL_OPTIONS: readonly { value: MenuScrollMode; label: string }[] = [
  { value: "floating", label: "Floating with scroll" },
  { value: "static", label: "Static" },
];

export const START_PAGE_OPTIONS: readonly { value: StartPage; label: string }[] = [
  { value: "front-page", label: "Front page" },
  { value: "leads", label: "Guests & leads" },
  { value: "meetings", label: "Group meeting pages" },
  { value: "events", label: "Events" },
  { value: "profile", label: "Profile & integrations" },
];

function pick<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Normalizes a stored JSONB value into complete, valid dashboard preferences. */
export function normalizeDashboardPreferences(raw: unknown): DashboardPreferences {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    menuGrouping: pick(obj.menuGrouping, MENU_GROUPING_MODES, DEFAULT_DASHBOARD_PREFERENCES.menuGrouping),
    menuCollapse: pick(obj.menuCollapse, MENU_COLLAPSE_MODES, DEFAULT_DASHBOARD_PREFERENCES.menuCollapse),
    menuScroll: pick(obj.menuScroll, MENU_SCROLL_MODES, DEFAULT_DASHBOARD_PREFERENCES.menuScroll),
    startPage: pick(obj.startPage, START_PAGES, DEFAULT_DASHBOARD_PREFERENCES.startPage),
  };
}
