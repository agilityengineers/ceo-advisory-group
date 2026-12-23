import "server-only";
import { asc, eq } from "drizzle-orm";
import { askedQuestions, groupTypes, STARTING_QUESTIONS, USUAL_THANK_YOU, type FixedAnswers, type GroupType, type RequestAnswer, type StoredQuestion } from "@/features/dashboard-landing/invitation";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";

/**
 * A dashboard's invitation form, for the public page: the questions it
 * asks and the one way a request is written down. Dashboards are the
 * platform's own data, so this is the narrow door to them. The super
 * admin's side is in src/features/admin/dashboards/.
 */

/** Every question of one dashboard in order, asked or not, and its group types. */
export async function loadInvitation(dashboardId: string, db: Db | SiteTx = platformDb()): Promise<{ questions: StoredQuestion[]; types: GroupType[] }> {
  const { dashboardQuestions: q, dashboardGroupTypes: g, programs: p } = schema;
  // One after another: a transaction has one connection.
  const questions = await db.select().from(q).where(eq(q.dashboardId, dashboardId)).orderBy(asc(q.sort), asc(q.createdAt), asc(q.id));
  const stored = await db.select().from(g).where(eq(g.dashboardId, dashboardId)).orderBy(asc(g.createdAt), asc(g.id));
  const programs = await db.select({ id: p.id, name: p.name, short: p.short, hasProgram: p.hasProgram }).from(p).orderBy(asc(p.sort));
  return { questions, types: groupTypes(programs, stored) };
}

/** What the form asks now, and what it says once it is sent. */
export async function loadPublicForm(dashboardId: string): Promise<{ questions: StoredQuestion[]; thankYou: string }> {
  const [{ questions, types }, [row]] = await Promise.all([
    loadInvitation(dashboardId),
    platformDb().select({ thankYou: schema.dashboards.thankYou }).from(schema.dashboards).where(eq(schema.dashboards.id, dashboardId)),
  ]);
  return { questions: askedQuestions(questions, types), thankYou: row?.thankYou || USUAL_THANK_YOU };
}

/** Writes down one request, with each question as it was worded. The caller has checked the form. */
export async function createRequest(input: { dashboardId: string; fixed: FixedAnswers; answers: RequestAnswer[]; arrivedOn: string; now?: Date }): Promise<string> {
  const [made] = await platformDb()
    .insert(schema.dashboardRequests)
    .values({ dashboardId: input.dashboardId, ...input.fixed, answers: input.answers, arrivedOn: input.arrivedOn, createdAt: input.now })
    .returning({ id: schema.dashboardRequests.id });
  return made.id;
}

/** The questions a new Chair Dashboard starts with. */
export async function addStartingQuestions(dashboardId: string, db: Db | SiteTx = platformDb()) {
  await db.insert(schema.dashboardQuestions).values(STARTING_QUESTIONS.map((question, sort) => ({ dashboardId, ...question, sort })));
}
