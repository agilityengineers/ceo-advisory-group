import "server-only";
import { and, asc, eq, isNull, ne, sql } from "drizzle-orm";
import {
  formChangeSchema,
  hasChoices,
  OTHER,
  QUESTION_LIMITS,
  questionSchema,
  type FormChange,
  type GroupType,
  type StoredQuestion,
} from "@/features/dashboard-landing/invitation";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { loadInvitation } from "@/server/dashboard-invitations";
import { platformDb, schema, type SiteTx } from "@/server/db/client";
import { DashboardError } from "./store";

/**
 * The super admin's side of a dashboard's invitation form. There is no
 * draft: what is saved here is what the form asks from then on. A request
 * already sent keeps its questions as they were worded.
 *
 * Every function checks for the super admin itself.
 */
export type InvitationEdit = {
  questions: StoredQuestion[];
  types: GroupType[];
  /** The other dashboards with questions to copy. */
  others: { id: string; name: string }[];
};

function superAdminOnly(actor: Viewer) {
  if (!actor.isSuperAdmin) throw new NotAllowedError();
}

/** Null when the dashboard is held for later: it has no form. */
export async function loadInvitationEdit(actor: Viewer, dashboardId: string): Promise<InvitationEdit | null> {
  superAdminOnly(actor);
  const db = platformDb();
  const [row] = await db.select({ role: schema.dashboards.role }).from(schema.dashboards).where(eq(schema.dashboards.id, dashboardId));
  if (!row || row.role === null) return null;
  const [form, others] = await Promise.all([
    loadInvitation(dashboardId),
    db
      .selectDistinct({ id: schema.dashboards.id, name: schema.dashboards.name })
      .from(schema.dashboards)
      .innerJoin(schema.dashboardQuestions, eq(schema.dashboardQuestions.dashboardId, schema.dashboards.id))
      .where(ne(schema.dashboards.id, dashboardId))
      .orderBy(asc(schema.dashboards.name)),
  ]);
  return { ...form, others };
}

const GONE = "That question is no longer here. Reload the page.";
const TYPE_GONE = "That group type is no longer here. Reload the page.";

/** One change, saved at once. */
export async function changeInvitation(actor: Viewer, dashboardId: string, input: FormChange): Promise<void> {
  superAdminOnly(actor);
  const change = formChangeSchema.parse(input);
  await platformDb().transaction(async (tx) => {
    // One change at a time, so two tabs cannot both take the last place.
    const [row] = await tx.select().from(schema.dashboards).where(eq(schema.dashboards.id, dashboardId)).for("update");
    if (!row || row.role === null) throw new DashboardError("That dashboard has no invitation form.");
    const { questions, types } = await loadInvitation(dashboardId, tx);
    await apply(tx, dashboardId, change, questions, types);
    await recordAudit({ actorUserId: actor.userId, action: "dashboard.form_changed", targetType: "dashboard", targetId: dashboardId, metadata: { ...change } }, tx);
  });
}

async function apply(tx: SiteTx, dashboardId: string, change: ReturnType<typeof formChangeSchema.parse>, questions: StoredQuestion[], types: GroupType[]) {
  const q = schema.dashboardQuestions;
  const g = schema.dashboardGroupTypes;
  const now = new Date();
  const question = (id: string) => {
    const found = questions.find((one) => one.id === id);
    if (!found) throw new DashboardError(GONE);
    return found;
  };
  const room = (extra: number) => {
    if (questions.length + extra > QUESTION_LIMITS.questions) throw new DashboardError(`A form can have ${QUESTION_LIMITS.questions} questions at most.`);
  };
  const last = sql<number>`(select coalesce(max(${q.sort}), -1) from ${q} where ${q.dashboardId} = ${dashboardId})`;

  switch (change.kind) {
    case "add": {
      const clean = questionSchema.parse(change.question);
      checkChoices(clean);
      refuseRepeat(questions, clean.label);
      room(1);
      await tx.insert(q).values({ dashboardId, ...clean, sort: sql`${last} + 1` });
      return;
    }
    case "save": {
      const before = question(change.id);
      const clean = questionSchema.parse(change.question);
      refuseRepeat(questions.filter((one) => one.id !== before.id), clean.label);
      const fixedKind = before.purpose !== null;
      if (fixedKind && clean.kind !== before.kind) throw new DashboardError("The kind of answer of this question cannot be changed.", "kind");
      if (before.purpose !== "group_types") checkChoices(clean);
      // Its short name and its example were written for the old words.
      const reworded = clean.label !== before.label;
      await tx
        .update(q)
        .set({
          ...clean,
          ...(before.purpose === "group_types" ? { choices: [], hasOther: false } : {}),
          ...(reworded ? { shortLabel: "", placeholder: "" } : {}),
          updatedAt: now,
        })
        .where(eq(q.id, before.id));
      return;
    }
    case "remove":
      await tx.delete(q).where(eq(q.id, question(change.id).id));
      return;
    case "switch":
      await tx.update(q).set({ [change.what]: change.on, updatedAt: now }).where(eq(q.id, question(change.id).id));
      return;
    case "order": {
      if (change.ids.length !== questions.length || new Set(change.ids).size !== questions.length || change.ids.some((id) => !questions.some((one) => one.id === id))) {
        throw new DashboardError("The questions changed while you were moving them. Reload the page and try again.");
      }
      for (const [sort, id] of change.ids.entries()) await tx.update(q).set({ sort }).where(eq(q.id, id));
      return;
    }
    case "copy": {
      const from = await loadInvitation(change.from, tx);
      const purposes = new Set(questions.map((one) => one.purpose));
      const fresh = from.questions.filter((one) => !questions.some((mine) => same(mine.label, one.label)) && (one.purpose === null || !purposes.has(one.purpose)));
      if (fresh.length === 0) throw new DashboardError("Every question there is already on this form.", "from");
      room(fresh.length);
      await tx.insert(q).values(
        fresh.map(({ label, shortLabel, placeholder, kind, choices, hasOther, required, asked, purpose }, index) => ({
          dashboardId,
          label,
          shortLabel,
          placeholder,
          kind,
          choices,
          hasOther,
          required,
          asked,
          purpose,
          sort: sql`${last} + ${index + 1}::int`,
        })),
      );
      return;
    }
    case "offer":
      await setType(tx, dashboardId, type(types, change.key), { offered: change.on });
      return;
    case "nameType": {
      const target = type(types, change.key);
      if (target.from === "other") throw new DashboardError('"Other" keeps its name.', "name");
      refuseTakenType(types.filter((one) => one.key !== target.key), change.name);
      await setType(tx, dashboardId, target, { name: change.name });
      return;
    }
    case "addType":
      refuseTakenType(types, change.name);
      if (types.length >= QUESTION_LIMITS.choices) throw new DashboardError(`Offer ${QUESTION_LIMITS.choices} group types or fewer.`, "name");
      await tx.insert(g).values({ dashboardId, name: change.name });
      return;
    case "removeType": {
      // Only one the super admin added: a meeting type is switched off instead.
      const removed = await tx
        .delete(g)
        .where(and(eq(g.id, change.key), eq(g.dashboardId, dashboardId), isNull(g.programId), eq(g.isOther, false)))
        .returning({ id: g.id });
      if (!removed[0]) throw new DashboardError(TYPE_GONE);
    }
  }
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function refuseRepeat(others: StoredQuestion[], label: string) {
  if (others.some((one) => same(one.label, label))) throw new DashboardError("This form already asks that.", "label");
}

function checkChoices(question: { kind: StoredQuestion["kind"]; choices: string[]; hasOther: boolean }) {
  if (hasChoices(question.kind) && question.choices.length + Number(question.hasOther) < 2) throw new DashboardError("Write at least two choices, one on each line.", "choices");
}

function type(types: GroupType[], key: string): GroupType {
  const found = types.find((one) => one.key === key);
  if (!found) throw new DashboardError(TYPE_GONE);
  return found;
}

function refuseTakenType(others: GroupType[], name: string) {
  if (same(name, OTHER) || others.some((one) => same(one.name, name))) throw new DashboardError("There is already a group type with that name.", "name");
}

async function setType(tx: SiteTx, dashboardId: string, target: GroupType, change: { name?: string; offered?: boolean }) {
  const g = schema.dashboardGroupTypes;
  const mine =
    target.from === "own" ? eq(g.id, target.key) : target.from === "other" ? eq(g.isOther, true) : eq(g.programId, target.key);
  const updated = await tx.update(g).set(change).where(and(eq(g.dashboardId, dashboardId), mine)).returning({ id: g.id });
  if (updated[0] || target.from === "own") return;
  // The first change to a meeting type, or to Other, writes its row.
  await tx.insert(g).values({
    dashboardId,
    programId: target.from === "program" ? target.key : null,
    isOther: target.from === "other",
    name: change.name ?? target.name,
    offered: change.offered ?? target.offered,
  });
}
