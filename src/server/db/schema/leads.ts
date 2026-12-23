import { sql } from "drizzle-orm";
import { bigserial, boolean, check, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { meetingPages } from "./meetings";
import { sites, users } from "./platform";
import { programs } from "./programs";

/**
 * Guests & leads: the board every request lands on.
 *
 * Each site has its own stages, in its own order. One stage carries the
 * "not a fit" flag: stages can be renamed, so the rule that people leave
 * the board from it follows the flag, never the name.
 */
export const leadStages = pgTable(
  "lead_stages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sort: integer("sort").notNull().default(0),
    /** People placed here leave the board after the site's number of days. */
    isNotAFit: boolean("is_not_a_fit").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lead_stages_site_idx").on(t.siteId, t.sort),
    uniqueIndex("lead_stages_one_not_a_fit").on(t.siteId).where(sql`${t.isNotAFit}`),
  ],
);

export const leadBoardSettings = pgTable(
  "lead_board_settings",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => sites.id, { onDelete: "cascade" }),
    notAFitDays: integer("not_a_fit_days").notNull().default(14),
    /**
     * Members who unticked "Email when someone new arrives". Kept as the
     * people who said no, so somebody who joins later starts ticked, as drawn.
     */
    notifyOffMemberIds: jsonb("notify_off_member_ids").$type<string[]>().notNull().default([]),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("lead_board_days_valid", sql`${t.notAFitDays} between 1 and 365`)],
);

export const LEAD_KINDS = ["guest", "lead", "event", "introduction"] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];

/** How a person reached a board: see `leads.came_through`. */
export const CAME_THROUGH = ["own", "general", "other_chair"] as const;
export type CameThrough = (typeof CAME_THROUGH)[number];

/** The page a person came from. "manual" is somebody added by hand on the board. */
export const LEAD_SOURCES = ["meeting", "landing", "speaker", "event", "advisors", "chair", "front", "manual"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

/**
 * A person on the board: a guest, a lead, an event sign-up or an
 * introduction. Nobody is ever deleted by the "not a fit" rule: whether a
 * person still shows is worked out from `stage_entered_at` when the board
 * is read.
 */
export const leads = pgTable(
  "leads",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    kind: text("kind").$type<LeadKind>().notNull(),
    stageId: uuid("stage_id")
      .notNull()
      .references(() => leadStages.id, { onDelete: "restrict" }),
    /** When the person was put in their current stage. The "not a fit" days count from here. */
    stageEnteredAt: timestamp("stage_entered_at", { withTimezone: true }).notNull().defaultNow(),
    name: text("name").notNull(),
    email: text("email"),
    phone: text("phone"),
    company: text("company"),
    title: text("title"),
    employees: text("employees"),
    revenue: text("revenue"),
    /**
     * Where the person is: asked on the platform's own site, where nobody
     * is their chair yet, so the super admin knows which area they are in.
     * `state` is the two-letter code of a US state.
     */
    city: text("city"),
    state: text("state"),
    message: text("message"),
    /**
     * What a professional service leader is asked on a Trusted Advisor
     * meeting page: their profession, the industries they serve (as the
     * words they chose), their ideal client and who referred them.
     */
    profession: text("profession"),
    industries: jsonb("industries").$type<string[]>().notNull().default([]),
    idealClient: text("ideal_client"),
    referredBy: text("referred_by"),
    source: text("source").$type<LeadSource>().notNull(),
    /** As shown on the card, such as "Group meeting page · Chief Executive". */
    sourceLabel: text("source_label").notNull(),
    /** The address of the site the person sent the form from. Empty for somebody added by hand. */
    arrivedOn: text("arrived_on"),
    /**
     * How the person reached this board. "own": from the site's own pages,
     * or added by hand. The other two are only ever on the home site's
     * board: "general" is a request from the platform's own site, which
     * has no chair, and "other_chair" is a copy of a request sent from a
     * free chair's page, kept apart from the board's stages.
     */
    cameThrough: text("came_through").$type<CameThrough>().notNull().default("own"),
    /** For a copy: the free chair's site, and their name as it was that day. */
    viaSiteId: uuid("via_site_id").references(() => sites.id, { onDelete: "set null" }),
    viaChair: text("via_chair"),
    /** The program the request was about, for the Group filter. */
    programId: text("program_id").references(() => programs.id, { onDelete: "set null" }),
    /** The meeting a guest asked about. */
    meetingPageId: uuid("meeting_page_id").references(() => meetingPages.id, { onDelete: "set null" }),
    /** A guest whose seat at that meeting is confirmed: one guest seat fewer is left. */
    seatConfirmed: boolean("seat_confirmed").notNull().default(false),
    /** Extras a later step attaches, such as the event or the advisor asked for. */
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    /** When the person ticked the consent box on a public form. */
    consentAt: timestamp("consent_at", { withTimezone: true }),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("leads_site_stage_idx").on(t.siteId, t.stageId),
    index("leads_meeting_idx").on(t.meetingPageId),
    check("leads_kind_valid", sql`${t.kind} in ('guest','lead','event','introduction')`),
    check("leads_came_through_valid", sql`${t.cameThrough} in ('own','general','other_chair')`),
    check("leads_source_valid", sql`${t.source} in ('meeting','landing','speaker','event','advisors','chair','front','manual')`),
  ],
);

/**
 * What happened to a person: arrived, moved, a note, a seat confirmed.
 * Stage names are kept as they were at the time, because stages can be
 * renamed or removed later.
 */
export const leadEvents = pgTable(
  "lead_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    leadId: uuid("lead_id")
      .notNull()
      .references(() => leads.id, { onDelete: "cascade" }),
    type: text("type").$type<"created" | "moved" | "note" | "seat">().notNull(),
    fromStage: text("from_stage"),
    toStage: text("to_stage"),
    note: text("note"),
    /** Empty when the person did it themselves by sending a form. */
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorName: text("actor_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("lead_events_lead_idx").on(t.leadId, t.createdAt),
    check("lead_events_type_valid", sql`${t.type} in ('created','moved','note','seat')`),
  ],
);

/**
 * One row per public form sent, kept only long enough to count how many
 * came from one address lately. The address is stored hashed.
 */
export const publicFormHits = pgTable(
  "public_form_hits",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    form: text("form").notNull(),
    addressHash: text("address_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("public_form_hits_idx").on(t.siteId, t.form, t.addressHash, t.createdAt)],
);
