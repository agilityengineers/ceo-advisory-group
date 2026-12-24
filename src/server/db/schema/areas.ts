import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { siteMembers, sites, users } from "./platform";

/**
 * Area pages: the chairs in one place, on the platform's own site, at an
 * address shorter than a chair's own, such as `/of/ga/alpharetta` or
 * `/of/ga/alpharetta/chief-executive`.
 *
 * They are the platform's own data, not a site's: no `site_id` on the
 * page, and no site's, event's or advisor's door may read them
 * (0055_step36_area_pages.sql). Only the super admin makes one,
 * chooses who is on it, and puts them in order: nothing is added by itself.
 */
export const areaPages = pgTable(
  "area_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Without the "/of/" in front: "ga/alpharetta", or with a group type, "ga/alpharetta/chief-executive". */
    path: text("path").notNull(),
    /** The page's heading, and its title for search engines. */
    title: text("title").notNull(),
    /** A few sentences under the heading, and the page's description for search engines. */
    intro: text("intro").notNull().default(""),
    /** Visitors see it only once it is published. */
    published: boolean("published").notNull().default(false),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("area_pages_path_key").on(t.path),
    check("area_pages_path_format", sql`${t.path} ~ '^[a-z0-9-]+/[a-z0-9-]+(/[a-z0-9-]+)?$'`),
  ],
);

/** The chairs the super admin put on an area page, in the order they chose. */
export const areaPageChairs = pgTable(
  "area_page_chairs",
  {
    areaPageId: uuid("area_page_id")
      .notNull()
      .references(() => areaPages.id, { onDelete: "cascade" }),
    /** The chair's own site: when it goes, so do they. */
    chairSiteId: uuid("chair_site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.areaPageId, t.memberId] }), index("area_page_chairs_page_idx").on(t.areaPageId, t.sort)],
);
