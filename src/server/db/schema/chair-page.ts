import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { files } from "./files";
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
    /**
     * What fills the space beside the chair's story, under Experience:
     * nothing, a picture the chair uploads, or the page's own video moved
     * up from its section further down (shown once). The owner's addition.
     */
    aboutMedia: text("about_media").$type<"none" | "picture" | "video">().notNull().default("none"),
    aboutPictureFileId: uuid("about_picture_file_id").references(() => files.id, { onDelete: "set null" }),
    /** What the picture shows, for people who cannot see it. */
    aboutPictureAlt: text("about_picture_alt"),
    /**
     * The page's own design: "site" follows the front page, or a key from
     * the design registry (src/features/designs/registry.ts). Not checked
     * here, so a design added later needs no database change; one that is
     * no longer offered reads as "site".
     */
    design: text("design").notNull().default("site"),
    /** The chair's photo at the top of the page: a framed square, or a round photo. The owner's addition. */
    photoShape: text("photo_shape").$type<"square" | "round">().notNull().default("square"),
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
    check("chair_pages_about_media_valid", sql`${t.aboutMedia} in ('none','picture','video')`),
    check("chair_pages_photo_shape_valid", sql`${t.photoShape} in ('square','round')`),
  ],
);

/**
 * A group the site runs: one of its Vistage groups, led by one or more of
 * the site's chairs and co-chairs (`group_chairs`).
 *
 * `internal_name` is Vistage's own name or number for the group, such as
 * "TA 01533". It is private: it shows on the dashboard and the super
 * admin's screens only, and never reaches a visitor. `public_name` is
 * what visitors read; while it is empty, public pages say "our Trusted
 * Advisor group" and the like (`groupPublicName`).
 *
 * Meeting pages and the Trusted Advisors page point at their group.
 */
export const groups = pgTable(
  "groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** Private: Vistage's name or number for the group. */
    internalName: text("internal_name").notNull().default(""),
    /** What visitors read. Empty means "use the generic wording". */
    publicName: text("public_name").notNull().default(""),
    city: text("city").notNull().default(""),
    state: text("state").notNull().default(""),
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
    index("groups_site_idx").on(t.siteId, t.sort),
    check("groups_links_to_valid", sql`${t.linksTo} in ('meeting','advisors')`),
    check("groups_one_type", sql`(${t.programId} is not null) <> (${t.customType} is not null)`),
  ],
);

/**
 * Who leads a group: one row per chair or co-chair ticked under "Led by".
 * Pages that belong to the group name these chairs and send requests to
 * them. `sort` is the group's place in that chair's own list.
 */
export const groupChairs = pgTable(
  "group_chairs",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    sort: integer("sort").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.memberId] }), index("group_chairs_member_idx").on(t.siteId, t.memberId, t.sort)],
);

/**
 * Trusted Advisor verification, one per Trusted Advisor group. The
 * Trusted Advisors switch stays locked until the super admin has marked
 * one of the site's groups verified.
 */
export const groupVerifications = pgTable(
  "group_verifications",
  {
    groupId: uuid("group_id")
      .primaryKey()
      .references(() => groups.id, { onDelete: "cascade" }),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    status: text("status").$type<"none" | "requested" | "verified">().notNull().default("none"),
    requestedAt: timestamp("requested_at", { withTimezone: true }),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, { onDelete: "set null" }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedByUserId: uuid("verified_by_user_id").references(() => users.id, { onDelete: "set null" }),
    howVerified: text("how_verified"),
  },
  (t) => [
    index("group_verifications_site_idx").on(t.siteId),
    check("group_verifications_status_valid", sql`${t.status} in ('none','requested','verified')`),
  ],
);
