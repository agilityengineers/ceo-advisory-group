import type { Pool } from "pg";
import { STARTING_QUESTIONS } from "../../src/features/dashboard-landing/invitation";

/** Chair Dashboard's invitation form exactly as the platform starts it: its five questions, and no change to the group types. */
export async function startingQuestions(db: Pick<Pool, "query">) {
  await db.query("delete from dashboard_group_types");
  await db.query("delete from dashboard_questions");
  for (const [sort, one] of STARTING_QUESTIONS.entries()) {
    await db.query("insert into dashboard_questions (dashboard_id, label, short_label, placeholder, kind, purpose, sort) select id, $1, $2, $3, $4, $5, $6 from dashboards where key = 'chair'", [
      one.label,
      one.shortLabel,
      one.placeholder,
      one.kind,
      one.purpose,
      sort,
    ]);
  }
}
