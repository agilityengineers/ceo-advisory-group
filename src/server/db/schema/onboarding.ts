import { sql } from "drizzle-orm";
import { check, index, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { siteMembers, sites } from "./platform";

export const ONBOARDING_STATUSES = ["in_progress", "skipped", "completed"] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

/**
 * Get started: where one chair or co-chair stands in their first set-up.
 *
 * A row is made when a chair accepts an invitation that asked for it, so
 * a chair who was here before the screen existed has none and is never
 * sent to it. What the steps collect is not kept here: a name goes to the
 * chair's profile, a group to `groups`, a meeting to its meeting page,
 * the template to the front page's draft. This row holds only the steps
 * ticked off, and the few answers no other table has a place for (how
 * the group usually meets, and which meeting page each group's date made).
 */
export const chairOnboarding = pgTable(
  "chair_onboarding",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    /** "in_progress" sends the chair here after sign-in; "skipped" was put aside; "completed" is done. */
    status: text("status").$type<OnboardingStatus>().notNull().default("in_progress"),
    completedSteps: text("completed_steps").array().notNull().default(sql`'{}'::text[]`),
    /** The shape lives in `src/features/onboarding/rules.ts`. */
    answers: jsonb("answers").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("chair_onboarding_member_key").on(t.memberId),
    index("chair_onboarding_site_idx").on(t.siteId),
    check("chair_onboarding_status_valid", sql`${t.status} in ('in_progress','skipped','completed')`),
  ],
);
