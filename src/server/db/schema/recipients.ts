import { sql } from "drizzle-orm";
import { check, index, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { events } from "./events";
import { meetingPages } from "./meetings";
import { siteMembers, sites, users } from "./platform";

/**
 * A chair's answer to "send this page's requests to the new co-chair too?".
 *
 * When a chair or co-chair takes their role after a published meeting
 * page or event was made, the page does not send them its requests. The
 * Group meeting pages and Events screens ask, once per person and page,
 * whether to add them. The answer is kept here so the question is not
 * asked again, unless the person later takes a role on the site anew.
 * Which pages are asked about is worked out when the screen is read
 * (`src/features/recipients/`).
 */
export const recipientAnswers = pgTable(
  "recipient_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The chair or co-chair the question was about. */
    memberId: uuid("member_id")
      .notNull()
      .references(() => siteMembers.id, { onDelete: "cascade" }),
    /** One of these two is set: the page the question was about. */
    meetingPageId: uuid("meeting_page_id").references(() => meetingPages.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => events.id, { onDelete: "cascade" }),
    /** "added": they were added to the page. "left": the chair chose to leave the page as it was. */
    answer: text("answer").$type<"added" | "left">().notNull(),
    answeredByUserId: uuid("answered_by_user_id").references(() => users.id, { onDelete: "set null" }),
    answeredAt: timestamp("answered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("recipient_answers_meeting_key").on(t.meetingPageId, t.memberId),
    uniqueIndex("recipient_answers_event_key").on(t.eventId, t.memberId),
    index("recipient_answers_site_idx").on(t.siteId),
    check("recipient_answers_one_page", sql`(${t.meetingPageId} is not null) <> (${t.eventId} is not null)`),
    check("recipient_answers_answer_valid", sql`${t.answer} in ('added','left')`),
  ],
);
