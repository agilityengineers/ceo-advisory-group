import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AccountLevel } from "@/features/access/levels";

/**
 * Platform and access.
 *
 * `sites` is one chair site. Every site-owned table elsewhere carries a
 * `site_id` that points here, and row-level security keys on it.
 */

export const SITE_ROLES = ["chair", "co_chair", "assistant", "advisor"] as const;
export type SiteRole = (typeof SITE_ROLES)[number];

export const SITE_KINDS = ["chair", "main"] as const;
export type SiteKind = (typeof SITE_KINDS)[number];

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The label in the starter address: `<slug>.<platform root domain>`. */
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    /**
     * "chair" is one chair's site. "main" is the platform's own site on the
     * main domain: it names no chair, and what people ask for there waits
     * for the super admin to choose a chair. There is one at most.
     */
    kind: text("kind").$type<SiteKind>().notNull().default("chair"),
    status: text("status").$type<"active" | "suspended">().notNull().default("active"),
    /**
     * What the account may have (src/features/access/levels.ts). A free
     * account has one page and its form; paid and complimentary have
     * everything switched on. Changed only through setAccountLevel.
     */
    accountLevel: text("account_level").$type<AccountLevel>().notNull().default("complimentary"),
    /**
     * Who last set the level: the super admin by hand, or a payment. A
     * payment that ends only ever takes away a level a payment gave.
     */
    accountLevelBy: text("account_level_by").$type<"hand" | "payment">().notNull().default("hand"),
    /**
     * The home site: the one chair site whose board takes the requests
     * that belong to no chair (from the platform's own site), and a copy
     * of each request sent from a free chair's page. One at most, chosen
     * by the super admin (`setHomeSite`).
     */
    isHome: boolean("is_home").notNull().default(false),
    /** Front page setting: one chair, or chair and co-chair shown together. */
    chairsMode: text("chairs_mode").$type<"single" | "co">().notNull().default("single"),
    /** The time zone meeting times are written in, and every date on the dashboard is shown in. */
    timeZone: text("time_zone").notNull().default("America/New_York"),
    /** Per-site dashboard and left-hand menu layout preferences, set by the super admin. */
    dashboardPrefs: jsonb("dashboard_prefs").$type<Record<string, unknown>>().notNull().default({}),
    createdByUserId: uuid("created_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sites_slug_key").on(t.slug),
    uniqueIndex("sites_one_main").on(t.kind).where(sql`${t.kind} = 'main'`),
    uniqueIndex("sites_one_home").on(t.isHome).where(sql`${t.isHome}`),
    check("sites_home_is_a_chair_site", sql`not (${t.isHome} and ${t.kind} <> 'chair')`),
    check("sites_kind_valid", sql`${t.kind} in ('chair','main')`),
    check("sites_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'`),
    check("sites_status_valid", sql`${t.status} in ('active','suspended')`),
    check("sites_account_level_by_valid", sql`${t.accountLevelBy} in ('hand','payment')`),
    check("sites_account_level_valid", sql`${t.accountLevel} in ('free','paid','complimentary')`),
    check("sites_chairs_mode_valid", sql`${t.chairsMode} in ('single','co')`),
  ],
);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Set the first time the person signs in through Clerk. */
    clerkUserId: text("clerk_user_id"),
    email: text("email").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    isSuperAdmin: boolean("is_super_admin").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("users_email_key").on(t.email),
    uniqueIndex("users_clerk_user_id_key").on(t.clerkUserId),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);

export const siteMembers = pgTable(
  "site_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Chair and co-chair are two labels for one set of permissions. */
    role: text("role").$type<SiteRole>().notNull(),
    status: text("status").$type<"active" | "removed">().notNull().default("active"),
    /**
     * The screens an assistant may use, as capability names. Empty for
     * everyone else, and for an assistant it means "the usual two screens".
     */
    capabilities: text("capabilities").array(),
    /**
     * An assistant the super admin trusts with everything a chair does on
     * the site: every screen, now and later, keys and other assistants'
     * access. Still an assistant: never in a group, never on a public page.
     * Only the super admin turns it on or off. False for everyone else.
     */
    fullAccess: boolean("full_access").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * When they took the role they hold now: when they accepted an
     * invitation, came back after being removed, or were made a co-chair.
     * A page made before this did not know them.
     */
    roleSince: timestamp("role_since", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("site_members_site_user_key").on(t.siteId, t.userId),
    index("site_members_user_idx").on(t.userId),
    check("site_members_role_valid", sql`${t.role} in ('chair','co_chair','assistant','advisor')`),
    check("site_members_status_valid", sql`${t.status} in ('active','removed')`),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    role: text("role").$type<SiteRole>().notNull(),
    status: text("status")
      .$type<"pending" | "accepted" | "revoked" | "expired">()
      .notNull()
      .default("pending"),
    /** Clerk's id for the sign-up invitation behind this one, when there is one. */
    clerkInvitationId: text("clerk_invitation_id"),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Role-specific extras, such as an advisor's profession. */
    meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
    /**
     * A hash of the token in the invitation link (`/invite/<token>`). The
     * token itself is only ever in the email. Opening the link changes
     * nothing; the invitation is used when the person sets a password.
     */
    tokenHash: text("token_hash"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    index("invitations_site_idx").on(t.siteId),
    uniqueIndex("invitations_token_hash_idx").on(t.tokenHash),
    index("invitations_email_idx").on(t.email),
    check("invitations_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("invitations_role_valid", sql`${t.role} in ('chair','co_chair','assistant','advisor')`),
    check(
      "invitations_status_valid",
      sql`${t.status} in ('pending','accepted','revoked','expired')`,
    ),
  ],
);

/**
 * Who did what, and when. Keys and tokens are never written here; the
 * `metadata` column is for names, ids and before/after switch values only.
 */
export const auditLog = pgTable(
  "audit_log",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    /**
     * Set when the super admin did this while viewing as someone else: the
     * super admin's own id. `actor_user_id` is then the person they viewed as.
     */
    impersonatorUserId: uuid("impersonator_user_id").references(() => users.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("audit_log_site_idx").on(t.siteId, t.createdAt),
    index("audit_log_action_idx").on(t.action),
  ],
);

/**
 * "View as": the super admin using the platform as another person, to see
 * what that person sees. One row per time it was started. It belongs to
 * the platform, not to a site: no site's door can read it.
 *
 * The browser holds a random token; only its hash is kept here. The row
 * is good while `ended_at` is empty and `expires_at` has not passed, and
 * only for the sign-in it was started in (`session_hash`).
 */
export const impersonations = pgTable(
  "impersonations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The super admin who is really signed in. */
    adminUserId: uuid("admin_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The person they are viewing as. Never a super admin. */
    targetUserId: uuid("target_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** A hash of the sign-in service's id for the super admin's session, when it has one. */
    sessionHash: text("session_hash"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Set when the super admin stops, or starts viewing as someone else. */
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("impersonations_token_hash_key").on(t.tokenHash),
    index("impersonations_admin_idx").on(t.adminUserId, t.startedAt),
    index("impersonations_target_idx").on(t.targetUserId, t.startedAt),
    check("impersonations_not_self", sql`${t.adminUserId} <> ${t.targetUserId}`),
  ],
);
