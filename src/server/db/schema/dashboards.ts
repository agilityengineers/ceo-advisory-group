import { sql } from "drizzle-orm";
import { boolean, check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./platform";
import type { DnsRecord } from "./settings";

/**
 * Dashboards: the platform under a name that fits the people it is for,
 * such as Chair Dashboard, each with addresses of its own.
 *
 * They are the platform's own data, not a site's: no `site_id`, and no
 * site's, event's or advisor's door may read them (0045_step23_dashboards_lock.sql).
 */

/** The people a dashboard can serve today. A later one brings its own screens with it. */
export const DASHBOARD_ROLES = ["chair"] as const;
export type DashboardRole = (typeof DASHBOARD_ROLES)[number];

export const dashboards = pgTable(
  "dashboards",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Its place in the super admin's addresses, such as "chair". Never changes. */
    key: text("key").notNull(),
    /** Whose screens it leads to. Empty: held for later, and it cannot be switched on. */
    role: text("role").$type<DashboardRole>(),
    /** Printed beside the logo everywhere on its pages. */
    name: text("name").notNull(),
    /** Who it is for, for the super admin's own list. */
    madeFor: text("made_for").notNull().default(""),
    /** Off: none of its addresses answers, not even to send a visitor on. */
    enabled: boolean("enabled").notNull().default(false),
    /** Its landing page as the super admin is editing it (src/features/dashboard-landing/settings.ts). */
    landingDraft: jsonb("landing_draft").notNull().default({}),
    /** What visitors read. Empty until the first Publish: no dashboard ever starts as a copy of another. */
    landingPublished: jsonb("landing_published"),
    landingPublishedAt: timestamp("landing_published_at", { withTimezone: true }),
    /** "Let search engines list this page". It counts only while the dashboard is on and its main address is connected. */
    searchListed: boolean("search_listed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("dashboards_key_key").on(t.key),
    check("dashboards_key_format", sql`${t.key} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'`),
    check("dashboards_role_valid", sql`${t.role} is null or ${t.role} in ('chair')`),
    check("dashboards_on_needs_role", sql`not ${t.enabled} or ${t.role} is not null`),
    check("dashboards_listed_needs_page", sql`not ${t.searchListed} or ${t.landingPublished} is not null`),
    check("dashboards_on_needs_page", sql`not ${t.enabled} or ${t.landingPublished} is not null`),
  ],
);

export const dashboardAddresses = pgTable(
  "dashboard_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull(),
    /** The one address its pages are listed under. The others send visitors on to it. */
    isMain: boolean("is_main").notNull().default(false),
    status: text("status").$type<"pending" | "active" | "failed">().notNull().default("pending"),
    /** Cloudflare's id for the custom hostname, once it has been created. */
    cloudflareHostnameId: text("cloudflare_hostname_id"),
    records: jsonb("records").$type<DnsRecord[]>().notNull().default([]),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dashboard_addresses_hostname_key").on(t.hostname),
    uniqueIndex("dashboard_addresses_one_main").on(t.dashboardId).where(sql`${t.isMain}`),
    index("dashboard_addresses_dashboard_idx").on(t.dashboardId),
    check("dashboard_addresses_hostname_lowercase", sql`${t.hostname} = lower(${t.hostname})`),
    check("dashboard_addresses_status_valid", sql`${t.status} in ('pending','active','failed')`),
  ],
);

/**
 * One register of every connected address, whoever holds it, so a chair's
 * site and a dashboard can never both have the same one. The database
 * keeps it itself, from `site_domains` and `dashboard_addresses`: nothing
 * in the app writes to it.
 */
export const hostnameClaims = pgTable(
  "hostname_claims",
  {
    hostname: text("hostname").primaryKey(),
    heldBy: text("held_by").$type<"site" | "dashboard">().notNull(),
  },
  (t) => [check("hostname_claims_held_by_valid", sql`${t.heldBy} in ('site','dashboard')`)],
);
