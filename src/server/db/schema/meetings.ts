import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sites, users } from "./platform";
import { groups } from "./chair-page";
import { programs } from "./programs";

/**
 * A group meeting page: the page a guest opens at /meetings/<slug>.
 *
 * `draft` is what the chair is working on; `published` is what visitors
 * see, and is empty until the page is first published. Both hold the
 * whole page as one document (type, wording, date and times, sections,
 * agenda, who gets requests and what guests are asked), so "Publish page"
 * is a single copy. The shape lives in `src/features/meetings/rules.ts`.
 *
 * `slug` and `program_id` repeat what visitors see (the published copy
 * once there is one, the draft before that), so an address can be looked
 * up and kept unique without opening the documents.
 */
export const meetingPages = pgTable(
  "meeting_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "restrict" }),
    /** The group the meeting is for. Its chairs are the ones the page names. */
    groupId: uuid("group_id").references(() => groups.id, { onDelete: "set null" }),
    /** The page name in `/meetings/<slug>`. */
    slug: text("slug").notNull(),
    /**
     * Addresses visitors used before the page was published under a new one,
     * oldest first. Each still leads to the page: the request proxy answers
     * /meetings/<old> with a permanent redirect (src/features/addresses/moved.ts).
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
    uniqueIndex("meeting_pages_site_slug_key").on(t.siteId, t.slug),
    index("meeting_pages_site_idx").on(t.siteId, t.status),
    check("meeting_pages_status_valid", sql`${t.status} in ('draft','published')`),
    check("meeting_pages_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("meeting_pages_published_has_copy", sql`${t.status} = 'draft' or ${t.published} is not null`),
  ],
);
