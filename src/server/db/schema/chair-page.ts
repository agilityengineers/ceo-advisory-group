import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { siteMembers, sites, users } from "./platform";
import { programs } from "./programs";

/** A chair page's video: only the video's id is kept, with what the video site said about it. */
export type ChairPageVideo = {
  provider: "youtube" | "vimeo";
  videoId: string;
  /** Vimeo's key for an unlisted video. */
  hash?: string;
  title: string;
  channel: string;
  /** A picture of the video kept on this platform, or empty for none. */
  thumbnail: string;
};

/**
 * One chair page per chair or co-chair. "Save" on the Chair page screen
 * writes straight here: there is no draft.
 *
 * The chair's name, city, photo and Vistage link are not here. They live
 * on `chair_profiles`, so this screen and Profile & integrations edit the
 * same fields.
 */
export const chairPages = pgTable(
  "chair_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    /** "A page on my own site" or "The page Vistage provides". */
    mode: text("mode").$type<"own" | "vistage">().notNull().default("own"),
    /** The page name in `/chair/<slug>`. Kept while the Vistage page is chosen, so switching back loses nothing. */
    slug: text("slug").notNull(),
    tagline: text("tagline"),
    story: text("story"),
    approach: text("approach"),
    experience: jsonb("experience").$type<string[]>().notNull().default([]),
    showVideo: boolean("show_video").notNull().default(false),
    video: jsonb("video").$type<ChairPageVideo>(),
    showQuote: boolean("show_quote").notNull().default(false),
    quoteText: text("quote_text"),
    quoteName: text("quote_name"),
    quoteTitle: text("quote_title"),
    quoteCompany: text("quote_company"),
    showVistageLink: boolean("show_vistage_link").notNull().default(false),
    mainButton: text("main_button").$type<"interview" | "meeting">().notNull().default("interview"),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("chair_pages_member_key").on(t.memberId),
    uniqueIndex("chair_pages_site_slug_key").on(t.siteId, t.slug),
    check("chair_pages_mode_valid", sql`${t.mode} in ('own','vistage')`),
    check("chair_pages_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'`),
    check("chair_pages_main_button_valid", sql`${t.mainButton} in ('interview','meeting')`),
  ],
);

/**
 * The groups a chair leads, as listed on their chair page. A group's type
 * is one of the Vistage programs, or a label the chair typed. Group
 * meeting pages and the Trusted Advisors page attach to these later.
 */
export const groups = pgTable(
  "groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The chair or co-chair who leads the group. */
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    programId: text("program_id").references(() => programs.id, { onDelete: "restrict" }),
    /** The type as the chair wrote it, when it is not one of the programs. */
    customType: text("custom_type"),
    /** Who the group is for and when it meets. */
    description: text("description"),
    /** Where the group's card links: its next meeting page, or the Trusted Advisors page. */
    linksTo: text("links_to").$type<"meeting" | "advisors">().notNull().default("meeting"),
    sort: integer("sort").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("groups_site_member_idx").on(t.siteId, t.memberId, t.sort),
    check("groups_links_to_valid", sql`${t.linksTo} in ('meeting','advisors')`),
    check("groups_one_type", sql`(${t.programId} is not null) <> (${t.customType} is not null)`),
  ],
);
