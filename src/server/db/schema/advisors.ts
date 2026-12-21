import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { groups } from "./chair-page";
import { invitations, siteMembers, sites, users } from "./platform";

/**
 * Trusted Advisors.
 *
 * `advisor_pages` is the site's one /trusted-advisors page. Its content
 * is kept twice, like the front page: `draft` is what the chair is
 * working on and `published` is what visitors see. The rest is not page
 * content and changes at once: the members' private link, and the two
 * rules about what an advisor may do.
 */
export const advisorPages = pgTable("advisor_pages", {
  siteId: uuid("site_id")
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  /** The Trusted Advisor group the page is for: its public name and its chairs are what visitors read. */
  groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
  draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
  published: jsonb("published").$type<Record<string, unknown>>(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
  /** The private link's key, for a members-only page or advisor. Long and random; the chair can replace it. */
  membersKey: text("members_key").notNull(),
  /** "Advisors choose whether their contact details show". */
  advisorsChoose: boolean("advisors_choose").notNull().default(true),
  /** "Review changes before they go live". */
  reviewChanges: boolean("review_changes").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One Trusted Advisor of a site and their profile.
 *
 * An advisor is invited by email; `invitation_id` is that invitation and
 * `member_id` is the membership it becomes when they first sign in.
 * `profile` is what visitors see. With "Review changes before they go
 * live" on, what the advisor saves waits in `pending` until the chair
 * approves or discards it.
 *
 * `contact_shown` and `members_only` are the two controls in the chair's
 * table. Private contact details stay in `profile`, but are never sent
 * to a visitor: the public pages print fixed placeholder text instead.
 */
export const advisors = pgTable(
  "advisors",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The profile's address: /trusted-advisors/<slug>. Unique on the site. */
    slug: text("slug").notNull(),
    /** The address the chair invited, lowercased. */
    email: text("email").notNull(),
    invitationId: uuid("invitation_id").references(() => invitations.id, { onDelete: "set null" }),
    memberId: uuid("member_id").references(() => siteMembers.id, { onDelete: "set null" }),
    profile: jsonb("profile").$type<Record<string, unknown>>().notNull(),
    pending: jsonb("pending").$type<Record<string, unknown>>(),
    pendingAt: timestamp("pending_at", { withTimezone: true }),
    contactShown: boolean("contact_shown").notNull().default(true),
    membersOnly: boolean("members_only").notNull().default(false),
    sort: integer("sort").notNull().default(0),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("advisors_site_slug_key").on(t.siteId, t.slug),
    uniqueIndex("advisors_site_email_key").on(t.siteId, t.email),
    index("advisors_member_idx").on(t.memberId),
    check("advisors_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("advisors_email_lowercase", sql`${t.email} = lower(${t.email})`),
  ],
);
