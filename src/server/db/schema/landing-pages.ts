import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { sites, users } from "./platform";

/**
 * AI industry landing pages: a page for one industry in a chair's local
 * area, at /for/<slug>.
 *
 * Like a group meeting page, a page is kept twice: `draft` is what the
 * chair is reviewing and `published` is what visitors see, empty until
 * the page is first published. Each holds the whole page as one document
 * (who it is for, the meeting it promotes, which sections show and the
 * wording the AI drafted and the chair reviewed); the shape lives in
 * `src/features/landing-pages/rules.ts`.
 *
 * `slug` repeats what visitors use (the published copy once there is
 * one, the draft before that), so an address can be looked up and kept
 * unique without opening the documents. `visits` and `interview_clicks`
 * are counted as the published page is read and as CEO interview
 * requests arrive from it.
 */
export const landingPages = pgTable(
  "landing_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The page name in `/for/<slug>`. */
    slug: text("slug").notNull(),
    /**
     * Addresses visitors used before the page was published under a new one,
     * oldest first. Each still leads to the page: the request proxy answers
     * /for/<old> with a permanent redirect (src/features/addresses/moved.ts).
     */
    previousSlugs: text("previous_slugs").array().notNull().default(sql`'{}'::text[]`),
    status: text("status").$type<"draft" | "published">().notNull().default("draft"),
    draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
    published: jsonb("published").$type<Record<string, unknown>>(),
    visits: integer("visits").notNull().default(0),
    interviewClicks: integer("interview_clicks").notNull().default(0),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("landing_pages_site_slug_key").on(t.siteId, t.slug),
    index("landing_pages_site_idx").on(t.siteId, t.status),
    check("landing_pages_status_valid", sql`${t.status} in ('draft','published')`),
    check("landing_pages_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("landing_pages_published_has_copy", sql`${t.status} = 'draft' or ${t.published} is not null`),
    check("landing_pages_counts_valid", sql`${t.visits} >= 0 and ${t.interviewClicks} >= 0`),
  ],
);

/**
 * The chair's own AI keys, one per provider, for this site only. The key
 * is stored encrypted (`src/server/crypto.ts`) and never shown again: the
 * screen says Connected or Not connected and nothing more. Who connected
 * it and when is kept here and in the audit log.
 */
export const landingAiKeys = pgTable(
  "landing_ai_keys",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    provider: text("provider").$type<"anthropic" | "openai">().notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    connectedByUserId: uuid("connected_by_user_id").references(() => users.id, { onDelete: "set null" }),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.provider] }),
    check("landing_ai_keys_provider_valid", sql`${t.provider} in ('anthropic','openai')`),
  ],
);

/**
 * Deleted landing page addresses, per site. When a chair removes a
 * landing page, its slug is recorded here so visitors who follow an old
 * `/for/<slug>` link are redirected to the site's main address instead of
 * seeing a 404. Publishing a new page at the same slug clears the row.
 */
export const landingPageDeletions = pgTable(
  "landing_page_deletions",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    deletedByUserId: uuid("deleted_by_user_id").references(() => users.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.slug] }),
    check("landing_page_deletions_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
  ],
);
