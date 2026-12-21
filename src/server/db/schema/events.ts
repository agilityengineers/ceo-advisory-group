import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { leads } from "./leads";
import { siteMembers, sites, users } from "./platform";

/**
 * An event: the page visitors open at /events/<slug>, with its sign-up form.
 *
 * Like a group meeting page it is kept twice: `draft` is what the hosts
 * are working on and `published` is what visitors see, empty until the
 * event is first published. Both hold the whole page as one document
 * (details, who it is for, sessions, partners, hosts shown, sign-up
 * rules, sections, recap); the shape lives in `src/features/events/rules.ts`.
 * `slug` repeats the address visitors use (the published copy's once
 * there is one, the draft's before that).
 */
export const events = pgTable(
  "events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    /**
     * Addresses visitors used before the page was published under a new one,
     * oldest first. Each still leads to the page: the request proxy answers
     * /events/<old> with a permanent redirect (src/features/addresses/moved.ts).
     */
    previousSlugs: text("previous_slugs").array().notNull().default(sql`'{}'::text[]`),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
    published: jsonb("published").$type<Record<string, unknown>>(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("events_site_slug_key").on(t.siteId, t.slug),
    index("events_site_idx").on(t.siteId, t.status),
    check("events_status_valid", sql`${t.status} in ('draft','published')`),
    check("events_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("events_published_has_copy", sql`${t.status} = 'draft' or ${t.published} is not null`),
  ],
);

export const EVENT_HOST_STATUSES = ["pending", "accepted", "declined", "removed", "left"] as const;
export type EventHostStatus = (typeof EVENT_HOST_STATUSES)[number];

/**
 * A chair from another group who co-hosts one event. The row belongs to
 * the host site; it gives its person that one event and nothing else on
 * the site. `home_site_id` and `home_member_id` say where they are a chair
 * themselves, so the event page can link their name to their own chair page.
 */
export const eventHosts = pgTable(
  "event_hosts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    /** The address the invitation went to. Only that person can accept it. */
    email: text("email").notNull(),
    /** Set when the invitation is accepted. */
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    /** Their name as they accepted, kept for the host site's screens. */
    name: text("name"),
    homeSiteId: uuid("home_site_id").references(() => sites.id, { onDelete: "set null" }),
    homeMemberId: uuid("home_member_id").references(() => siteMembers.id, { onDelete: "set null" }),
    status: text("status").$type<EventHostStatus>().notNull().default("pending"),
    invitedByUserId: uuid("invited_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("event_hosts_event_email_key").on(t.eventId, t.email),
    index("event_hosts_user_idx").on(t.userId, t.status),
    index("event_hosts_email_idx").on(t.email, t.status),
    check("event_hosts_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("event_hosts_status_valid", sql`${t.status} in ('pending','accepted','declined','removed','left')`),
  ],
);

export const SIGNUP_STATUSES = ["confirmed", "requested", "waitlist", "declined", "cancelled"] as const;
export type SignupStatus = (typeof SIGNUP_STATUSES)[number];

/**
 * One person signed up for one event, with where they stand. The person is
 * also on the Guests & leads board (`lead_id`); this row is the event's own
 * record, so the event's hosts can work their list without the board.
 */
export const eventSignups = pgTable(
  "event_signups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    eventId: uuid("event_id")
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    company: text("company"),
    title: text("title"),
    /** "I am a": Vistage member, guest or partner invitee. */
    attendeeType: text("attendee_type"),
    /** "My group or chair", as chosen. */
    groupName: text("group_name"),
    status: text("status").$type<SignupStatus>().notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decidedByUserId: uuid("decided_by_user_id").references(() => users.id, { onDelete: "set null" }),
    decidedByName: text("decided_by_name"),
    consentAt: timestamp("consent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("event_signups_event_idx").on(t.siteId, t.eventId, t.status),
    check("event_signups_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("event_signups_status_valid", sql`${t.status} in ('confirmed','requested','waitlist','declined','cancelled')`),
  ],
);
