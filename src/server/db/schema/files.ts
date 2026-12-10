import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sites, users } from "./platform";

/**
 * Every uploaded file, and every file kept as a link.
 *
 * A stored file has a `storage_key` in the S3-compatible bucket. A linked
 * file (for example a Google Drive share link) has `source_url` instead.
 * `site_id` is empty for platform files such as the default program PDFs.
 */
export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    storageKey: text("storage_key"),
    sourceUrl: text("source_url"),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
    visibility: text("visibility").$type<"public" | "private">().notNull().default("public"),
    /** What the file is for, such as "program_pdf" or "profile_photo". */
    purpose: text("purpose").notNull(),
    uploadedByUserId: uuid("uploaded_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("files_site_idx").on(t.siteId),
    check("files_visibility_valid", sql`${t.visibility} in ('public','private')`),
    check(
      "files_has_location",
      sql`(${t.storageKey} is not null) <> (${t.sourceUrl} is not null)`,
    ),
  ],
);
