import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { files } from "./files";
import { sites } from "./platform";

/**
 * The Vistage programs a group meeting can belong to, plus "custom".
 * Platform-wide reference data, seeded from the design. The super admin
 * uploads the default overview PDF for each program; a chair may replace
 * one for their own site.
 */
export const programs = pgTable("programs", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  short: text("short").notNull(),
  label: text("label").notNull(),
  headline: text("headline").notNull(),
  lead: text("lead").notNull(),
  who: text("who").notNull(),
  format: text("format").notNull(),
  blurb: text("blurb").notNull(),
  exploreUrl: text("explore_url").notNull(),
  hasProgram: boolean("has_program").notNull(),
  askRevenue: boolean("ask_revenue").notNull(),
  /**
   * The guest request form a new meeting page of this type starts with:
   * which fields are ticked, and whether the company is called a firm.
   * Kept by the super admin; read with `readGuestForm`.
   */
  guestForm: jsonb("guest_form").$type<Record<string, unknown>>().notNull().default({}),
  defaultPdfFileId: uuid("default_pdf_file_id").references(() => files.id, {
    onDelete: "set null",
  }),
  sort: integer("sort").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const siteProgramPdfs = pgTable(
  "site_program_pdfs",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    programId: text("program_id")
      .notNull()
      .references(() => programs.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => files.id, { onDelete: "cascade" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.programId] })],
);

/**
 * The industry list the whole platform shares: group meeting forms,
 * landing pages and Trusted Advisor profiles all offer it. Platform data
 * kept by the super admin, read only through `src/server/industries.ts`.
 */
export const industries = pgTable("industries", {
  name: text("name").primaryKey(),
  sort: integer("sort").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
