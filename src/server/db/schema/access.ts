import { sql } from "drizzle-orm";
import { boolean, check, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sites, users } from "./platform";

/**
 * Feature switches.
 *
 * The list of features and what a new site starts with lives in code
 * (`src/features/access/registry.ts`). A row here is the super admin's
 * choice for one site; no row means "use the launch default".
 */
export const siteFeatures = pgTable(
  "site_features",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    featureKey: text("feature_key").notNull(),
    enabled: boolean("enabled").notNull(),
    updatedByUserId: uuid("updated_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.featureKey] })],
);

/**
 * Trusted Advisor group verification. The Trusted Advisors switch for a
 * site stays locked until the super admin has marked the group verified.
 */
export const taVerifications = pgTable(
  "ta_verifications",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => sites.id, { onDelete: "cascade" }),
    groupName: text("group_name"),
    status: text("status")
      .$type<"none" | "requested" | "verified">()
      .notNull()
      .default("none"),
    requestedAt: timestamp("requested_at", { withTimezone: true }),
    requestedByUserId: uuid("requested_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    verifiedByUserId: uuid("verified_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    howVerified: text("how_verified"),
  },
  (t) => [check("ta_verifications_status_valid", sql`${t.status} in ('none','requested','verified')`)],
);
