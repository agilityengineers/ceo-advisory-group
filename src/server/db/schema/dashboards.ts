import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./platform";
import { programs } from "./programs";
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
    /** "Email me": a notice to the super admin addresses for each request. */
    requestEmail: boolean("request_email").notNull().default(true),
    /** "Slack alert": a post in the connected channel (`dashboardSlack`) for each request. */
    requestSlack: boolean("request_slack").notNull().default(false),
    /** What a person reads once their request is sent. Empty: the usual words. */
    thankYou: text("thank_you").notNull().default(""),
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

/** The kinds of answer a question on the invitation form can ask for. */
export const QUESTION_KINDS = ["short", "long", "yesno", "one", "many"] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];
/** What the platform itself reads from an answer: their domain, where they work, and the choices kept under Group types. */
export const QUESTION_PURPOSES = ["domain", "area", "group_types"] as const;
export type QuestionPurpose = (typeof QUESTION_PURPOSES)[number];

/** The questions a dashboard asks after the four every form has: name, company, email and phone. */
export const dashboardQuestions = pgTable(
  "dashboard_questions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    /** What visitors read. */
    label: text("label").notNull(),
    /** A few words for the super admin's list of requests. Empty: the whole question. */
    shortLabel: text("short_label").notNull().default(""),
    /** The example inside an empty box. */
    placeholder: text("placeholder").notNull().default(""),
    kind: text("kind").$type<QuestionKind>().notNull(),
    choices: jsonb("choices").$type<string[]>().notNull().default([]),
    /** Adds "Other" with a box for their own words. */
    hasOther: boolean("has_other").notNull().default(false),
    required: boolean("required").notNull().default(false),
    asked: boolean("asked").notNull().default(true),
    purpose: text("purpose").$type<QuestionPurpose>(),
    sort: integer("sort").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("dashboard_questions_dashboard_idx").on(t.dashboardId, t.sort),
    uniqueIndex("dashboard_questions_one_purpose").on(t.dashboardId, t.purpose),
    check("dashboard_questions_kind_valid", sql`${t.kind} in ('short','long','yesno','one','many')`),
    check("dashboard_questions_purpose_valid", sql`${t.purpose} is null or ${t.purpose} in ('domain','area','group_types')`),
  ],
);

/**
 * The super admin's changes to the choices under "What type of group do you
 * have?". The list itself starts from the platform's meeting types
 * (`programs`) as it is read: a type with no row here is offered under its
 * usual name, so the two lists cannot drift apart. A row with neither a
 * program nor `is_other` is a type the super admin added.
 */
export const dashboardGroupTypes = pgTable(
  "dashboard_group_types",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "cascade" }),
    programId: text("program_id").references(() => programs.id, { onDelete: "cascade" }),
    isOther: boolean("is_other").notNull().default(false),
    /** What the form prints. */
    name: text("name").notNull(),
    offered: boolean("offered").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dashboard_group_types_program_key").on(t.dashboardId, t.programId),
    uniqueIndex("dashboard_group_types_one_other").on(t.dashboardId).where(sql`${t.isOther}`),
    check("dashboard_group_types_other_alone", sql`not ${t.isOther} or ${t.programId} is null`),
  ],
);

/** One answer, with the question as it was worded when it was asked. */
export type RequestAnswer = {
  question: string;
  shortLabel: string;
  kind: QuestionKind;
  purpose: QuestionPurpose | null;
  answers: string[];
  /** Their own words, when they chose "Other". */
  other?: string;
};

/** Somebody who asked for an invitation. Not a lead: no chair's site ever sees one. */
export const dashboardRequests = pgTable(
  "dashboard_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    dashboardId: uuid("dashboard_id")
      .notNull()
      .references(() => dashboards.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    company: text("company").notNull(),
    email: text("email").notNull(),
    phone: text("phone").notNull(),
    answers: jsonb("answers").$type<RequestAnswer[]>().notNull().default([]),
    /** The address they sent the form from. */
    arrivedOn: text("arrived_on").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /**
     * What the super admin did about it. There is no stage column: where a
     * request stands is worked out as the list is read, from these, from the
     * invitations Chair outreach sent and from who has signed in
     * (`requestStage`).
     */
    invitedAt: timestamp("invited_at", { withTimezone: true }),
    notNowAt: timestamp("not_now_at", { withTimezone: true }),
  },
  (t) => [index("dashboard_requests_dashboard_idx").on(t.dashboardId, t.createdAt), check("dashboard_requests_email_lowercase", sql`${t.email} = lower(${t.email})`)],
);

/** The Slack channel one dashboard's requests are posted in. The webhook address is a key: encrypted, and never shown but its last four characters. */
export const dashboardSlack = pgTable("dashboard_slack", {
  dashboardId: uuid("dashboard_id")
    .primaryKey()
    .references(() => dashboards.id, { onDelete: "cascade" }),
  webhookCiphertext: text("webhook_ciphertext").notNull(),
  webhookLast4: text("webhook_last4").notNull(),
  connectedByUserId: uuid("connected_by_user_id").references(() => users.id, { onDelete: "set null" }),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  /** Why the last post did not go, in plain words. Empty when it did. */
  lastPostError: text("last_post_error"),
  lastPostAt: timestamp("last_post_at", { withTimezone: true }),
});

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
