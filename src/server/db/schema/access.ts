import { boolean, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
