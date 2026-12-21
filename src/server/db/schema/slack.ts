import { sql } from "drizzle-orm";
import { boolean, check, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { sites } from "./platform";

/**
 * Slack alerts: a second, optional way to hear about somebody new on the
 * Guests & leads board.
 *
 * The connection itself (the webhook address Slack gave, encrypted) lives
 * in `site_integrations` under the key "slack", with the workspace and
 * channel names in its `meta`, like every other service a chair connects.
 * This table keeps only what the board asks for and how the last post went.
 */
export const SLACK_POST_KINDS = ["guest", "lead", "event", "introduction"] as const;

export const siteSlack = pgTable(
  "site_slack",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The kinds of arrival posted to Slack ("Also post to Slack"). All four until a box is unticked. */
    postKinds: text("post_kinds")
      .array()
      .notNull()
      .default(sql`'{guest,lead,event,introduction}'::text[]`),
    /** The last post, a test included: when, whether it worked, and Slack's reason in plain words if not. */
    lastPostAt: timestamp("last_post_at", { withTimezone: true }),
    lastPostOk: boolean("last_post_ok"),
    lastPostError: text("last_post_error"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("site_slack_kinds_valid", sql`${t.postKinds} <@ array['guest','lead','event','introduction']::text[]`),
  ],
);
