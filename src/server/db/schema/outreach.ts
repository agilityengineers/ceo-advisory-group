import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { files } from "./files";
import { sites, users } from "./platform";

/**
 * Add-ons and Chair outreach: the platform's own data, not one site's.
 *
 * None of these tables has a `site_id`, and none is granted to a site's,
 * an event's or an advisor's database role (see
 * drizzle/0018_step11_addons_outreach_lock.sql): only the super admin's
 * screens and a few narrow server functions read them.
 */

/**
 * The add-ons every chair's Add-ons page lists. The super admin edits
 * these and adds more; nothing about an add-on is drawn in code apart
 * from the four it starts with. `promoted` is the "Promote to chairs"
 * switch; `audience` is who sees it.
 *
 * A picture is an uploaded file, or one of the pictures shipped with the
 * app (`picture_path`, under /add-ons/) for the add-ons it starts with.
 * `seed_key` marks those four, so seeding again never adds them twice or
 * undoes an edit.
 */
export const addOns = pgTable(
  "add_ons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seedKey: text("seed_key"),
    name: text("name").notNull(),
    description: text("description").notNull(),
    link: text("link").notNull(),
    logoFileId: uuid("logo_file_id").references(() => files.id, { onDelete: "set null" }),
    pictureFileId: uuid("picture_file_id").references(() => files.id, { onDelete: "set null" }),
    picturePath: text("picture_path"),
    promoted: boolean("promoted").notNull().default(true),
    audience: text("audience").$type<"joined" | "feedback">().notNull().default("joined"),
    sort: integer("sort").notNull().default(0),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("add_ons_seed_key").on(t.seedKey),
    check("add_ons_audience_valid", sql`${t.audience} in ('joined','feedback')`),
    check("add_ons_link_https", sql`${t.link} like 'https://%'`),
    check("add_ons_picture_path_local", sql`${t.picturePath} is null or ${t.picturePath} ~ '^/add-ons/[a-z0-9-]+\\.(jpg|png|webp)$'`),
  ],
);

/**
 * "Ask about this" on a chair's Add-ons page: one per add-on, per site,
 * per day in the site's time zone. The super admin is emailed each time
 * one is recorded.
 */
export const addOnAsks = pgTable(
  "add_on_asks",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    addOnId: uuid("add_on_id")
      .notNull()
      .references(() => addOns.id, { onDelete: "cascade" }),
    /** The site the question came from. Not `site_id`: this row is the platform's, not the site's. */
    askingSiteId: uuid("asking_site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    askedByUserId: uuid("asked_by_user_id").references(() => users.id, { onDelete: "set null" }),
    askedOn: date("asked_on").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("add_on_asks_once_a_day").on(t.addOnId, t.askingSiteId, t.askedOn)],
);

export const OUTREACH_STAGES = ["invited", "joined", "feedback"] as const;
export type OutreachStage = (typeof OUTREACH_STAGES)[number];

/**
 * Chairs the super admin is telling about the platform. A chair's stage
 * is worked out when the list is read (see src/features/admin/outreach/rules.ts):
 * `stage_override` is a stage set by hand, kept until the chair moves on
 * their own after `stage_override_at`.
 *
 * `joined_site_id` is the site the chair made through their join link.
 * `feedback` holds their latest answers, as the questions read when
 * they answered.
 */
export const outreachChairs = pgTable(
  "outreach_chairs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name"),
    email: text("email").notNull(),
    city: text("city"),
    state: text("state"),
    stageOverride: text("stage_override").$type<OutreachStage>(),
    stageOverrideAt: timestamp("stage_override_at", { withTimezone: true }),
    unsubscribedAt: timestamp("unsubscribed_at", { withTimezone: true }),
    joinedSiteId: uuid("joined_site_id").references(() => sites.id, { onDelete: "set null" }),
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    feedback: jsonb("feedback").$type<{ question: string; answer: string }[]>(),
    feedbackAt: timestamp("feedback_at", { withTimezone: true }),
    addedByUserId: uuid("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("outreach_chairs_email_key").on(t.email),
    check("outreach_chairs_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("outreach_chairs_stage_valid", sql`${t.stageOverride} is null or ${t.stageOverride} in ('invited','joined','feedback')`),
  ],
);

export const OUTREACH_KINDS = ["invitation", "feedback", "addon"] as const;
export type OutreachKind = (typeof OUTREACH_KINDS)[number];

/** Every outreach message, one row per chair it went to. The table's Last message column reads this. */
export const outreachMessages = pgTable(
  "outreach_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    chairId: uuid("chair_id")
      .notNull()
      .references(() => outreachChairs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<OutreachKind>().notNull(),
    /** For an add-on introduction: the add-on it introduced. */
    addOnId: uuid("add_on_id").references(() => addOns.id, { onDelete: "set null" }),
    status: text("status").$type<"sent" | "logged" | "failed">().notNull(),
    subject: text("subject").notNull(),
    sentByUserId: uuid("sent_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outreach_messages_chair_idx").on(t.chairId, t.createdAt),
    check("outreach_messages_kind_valid", sql`${t.kind} in ('invitation','feedback','addon')`),
    check("outreach_messages_status_valid", sql`${t.status} in ('sent','logged','failed')`),
  ],
);

/**
 * The links in an outreach message: join, feedback and unsubscribe. Each
 * carries a random token for one chair, kept only as its SHA-256 hash,
 * that stops working at `expires_at`. A join token makes one site only.
 */
export const outreachTokens = pgTable(
  "outreach_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    chairId: uuid("chair_id")
      .notNull()
      .references(() => outreachChairs.id, { onDelete: "cascade" }),
    purpose: text("purpose").$type<"join" | "feedback" | "unsubscribe">().notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    /** Who sent the message the link was in. The site a join link makes is set up in their name. */
    sentByUserId: uuid("sent_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("outreach_tokens_hash_key").on(t.tokenHash),
    index("outreach_tokens_chair_idx").on(t.chairId),
    check("outreach_tokens_purpose_valid", sql`${t.purpose} in ('join','feedback','unsubscribe')`),
  ],
);

/** The feedback questions. One row; none means the four drawn questions. */
export const outreachSettings = pgTable(
  "outreach_settings",
  {
    id: integer("id").primaryKey().default(1),
    questions: jsonb("questions").$type<string[]>().notNull(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("outreach_settings_one_row", sql`${t.id} = 1`)],
);

/**
 * Forms anyone can send that belong to no site (the outreach join and
 * feedback forms): counted against the address they came from, kept only
 * as a hash. See allowPublicForm in src/features/leads/protect.ts.
 */
export const platformFormHits = pgTable(
  "platform_form_hits",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    form: text("form").notNull(),
    addressHash: text("address_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_form_hits_idx").on(t.form, t.addressHash, t.createdAt)],
);
