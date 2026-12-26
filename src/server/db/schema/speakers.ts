import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { events } from "./events";
import { meetingPages } from "./meetings";
import { sites, users } from "./platform";

/**
 * A speaker page: the page visitors open at /speakers/<slug>.
 *
 * Like a group meeting page it is kept twice: `draft` is what the chair is
 * working on and `published` is what visitors see. Both hold the whole
 * page as one document; the shape lives in `src/features/speakers/rules.ts`.
 * `slug` repeats the address visitors use (the published copy's once there
 * is one, the draft's before that), so it can be looked up and kept unique.
 *
 * The rest is not page content and is never copied by Publish:
 *
 * - `members_key` is the private link for group members (`?key=`).
 * - Speaker access: the code the chair chose, stored only as a slow hash,
 *   and the secret that signs the speaker's cookie. Changing the code or
 *   turning access off replaces the secret, which ends every open visit.
 * - `submission` is what the speaker added on their own page. Nothing in
 *   it reaches visitors until the chair approves it into the draft.
 */
export const speakers = pgTable(
  "speakers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
    published: jsonb("published").$type<Record<string, unknown>>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),

    /** The private link's key, for members to open members-only resources. Long and random; the chair can replace it. */
    membersKey: text("members_key").notNull(),

    accessOn: boolean("access_on").notNull().default(false),
    /** The chair's code, as a salted scrypt hash. Never stored or shown as typed. */
    accessCodeHash: text("access_code_hash"),
    accessCodeSetAt: timestamp("access_code_set_at", { withTimezone: true }),
    /** Signs the speaker's cookie. Replaced whenever the code changes or access is turned off. */
    accessSecret: text("access_secret").notNull(),
    /** Wrong codes since the last right one or the last lock. */
    accessFailures: integer("access_failures").notNull().default(0),
    accessLockedUntil: timestamp("access_locked_until", { withTimezone: true }),
    /**
     * Where the chair emailed the speaker their link, and when. Private:
     * it is the chair's note of how to reach the speaker, never part of
     * the page, and never sent to a visitor.
     */
    contactEmail: text("contact_email"),
    linkEmailedAt: timestamp("link_emailed_at", { withTimezone: true }),

    submission: jsonb("submission").$type<Record<string, unknown>>(),
    /** "saved": the speaker is still working on it. "sent": the speaker sent it to the chair. */
    submissionStatus: text("submission_status").$type<"none" | "saved" | "sent">().notNull().default("none"),
    submissionSentAt: timestamp("submission_sent_at", { withTimezone: true }),

    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("speakers_site_slug_key").on(t.siteId, t.slug),
    index("speakers_site_idx").on(t.siteId, t.status),
    check("speakers_status_valid", sql`${t.status} in ('draft','published')`),
    check("speakers_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("speakers_published_has_copy", sql`${t.status} = 'draft' or ${t.published} is not null`),
    check("speakers_submission_status_valid", sql`${t.submissionStatus} in ('none','saved','sent')`),
  ],
);

/**
 * Where a speaker speaks: one row per meeting or event, with the talk
 * chosen for it. A meeting has at most one speaker; an event can have
 * several, one row each.
 */
export const speakerAttachments = pgTable(
  "speaker_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    speakerId: uuid("speaker_id")
      .notNull()
      .references(() => speakers.id, { onDelete: "cascade" }),
    kind: text("kind").$type<"meeting" | "event">().notNull(),
    meetingPageId: uuid("meeting_page_id").references(() => meetingPages.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    /** A talk's id in the speaker's page. Unknown or empty means the first talk. */
    talkId: text("talk_id"),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("speaker_attachments_speaker_idx").on(t.siteId, t.speakerId),
    uniqueIndex("speaker_attachments_one_per_meeting").on(t.meetingPageId),
    uniqueIndex("speaker_attachments_event_speaker_key").on(t.eventId, t.speakerId),
    check("speaker_attachments_kind_valid", sql`${t.kind} in ('meeting','event')`),
    check(
      "speaker_attachments_target",
      sql`(${t.kind} = 'meeting' and ${t.meetingPageId} is not null and ${t.eventId} is null) or (${t.kind} = 'event' and ${t.eventId} is not null and ${t.meetingPageId} is null)`,
    ),
  ],
);

/**
 * Wrong access codes from one visitor address, across all of a site's
 * speaker links. The address is kept only as a hash tied to the site.
 */
export const speakerAccessTries = pgTable(
  "speaker_access_tries",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    addressHash: text("address_hash").notNull(),
    failures: integer("failures").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.addressHash] })],
);

/** The site's own Speakers page: whether past speakers are listed. */
export const speakerListSettings = pgTable("speaker_list_settings", {
  siteId: uuid("site_id")
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  showPast: boolean("show_past").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
