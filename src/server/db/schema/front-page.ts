import { sql } from "drizzle-orm";
import { check, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sites, users } from "./platform";

/**
 * The front page of a chair site.
 *
 * `draft` is what the chair is working on; `published` is what visitors
 * see. Both hold the whole set of front page settings as one document
 * (template, sections, logo, videos, feeds, banner, footer and legal
 * text), so "Publish changes" is a single copy and nothing can be half
 * published. The shape lives in `src/features/front-page/settings.ts`.
 */
export const siteFrontPages = pgTable("site_front_pages", {
  siteId: uuid("site_id")
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  draft: jsonb("draft").$type<Record<string, unknown>>().notNull(),
  published: jsonb("published").$type<Record<string, unknown>>().notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  publishedByUserId: uuid("published_by_user_id").references(() => users.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CachedArticle = {
  title: string;
  link: string;
  excerpt: string;
  image: string | null;
  /** The day the post was published, as YYYY-MM-DD, or null when the feed did not say. */
  date: string | null;
};

/**
 * What was last read from one of a site's RSS feeds. The front page shows
 * articles from here and asks the feed again once this has gone stale.
 */
export const siteFeedCache = pgTable(
  "site_feed_cache",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    title: text("title"),
    items: jsonb("items").$type<CachedArticle[]>().notNull().default([]),
    status: text("status").$type<"ok" | "failed">().notNull().default("ok"),
    /** Why the last try failed, in plain words. Never an error object. */
    error: text("error"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.siteId, t.url] }),
    check("site_feed_cache_status_valid", sql`${t.status} in ('ok','failed')`),
  ],
);
