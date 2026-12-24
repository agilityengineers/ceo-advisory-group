import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or } from "drizzle-orm";
import {
  answerFor,
  answerLines,
  answerText,
  invitationMessage,
  placeParts,
  requestChangeSchema,
  requestStage,
  requestSlackMessage,
  REQUEST_STAGES,
  SINCE_LABEL,
  thankYouSchema,
  type RequestChange,
  type RequestStage,
} from "@/features/dashboard-landing/request-rules";
import { USUAL_THANK_YOU } from "@/features/dashboard-landing/invitation";
import { inviteWhoAsked, OutreachError } from "@/features/admin/outreach/store";
import { ownVoice } from "@/features/admin/outreach/view";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { encryptSecret, lastFour } from "@/server/crypto";
import { postToDashboardSlack } from "@/server/dashboard-notices";
import { platformDb, schema } from "@/server/db/client";
import { appOrigin } from "@/server/invitations";
import { slack, slackWebhookAddress } from "@/server/services/slack";
import { DashboardError } from "./store";

/**
 * The super admin's side of the people who asked for an invitation: the
 * list, the answer to each, and how a new one is announced. A request is
 * not a lead and reaches no site's board. Every function checks for the
 * super admin itself.
 */

/** One request, ready to print. */
export type RequestView = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  domain: string;
  /** "Their answers" in the list. */
  lines: string[];
  /** Every question as it was worded, with the whole answer. */
  answers: { question: string; answer: string }[];
  arrivedOn: string;
  asked: string;
  stage: RequestStage;
  /** "Asked Mar 3, 2027". */
  since: string;
  /** The dashboard of the site they lead, once they have joined. */
  site: string | null;
};

export type SlackChannelView = { lastFour: string; connectedOn: string; problem: string | null };

export type RequestsEdit = {
  requests: RequestView[];
  counts: Record<RequestStage, number>;
  notices: { email: boolean; slack: boolean; thankYou: string };
  channel: SlackChannelView | null;
};

function superAdminOnly(actor: Viewer) {
  if (!actor.isSuperAdmin) throw new NotAllowedError();
}

type Row = typeof schema.dashboardRequests.$inferSelect;

/** What the platform knows about these addresses: the site each leads, and the invitations Chair outreach has sent. */
async function lookUp(emails: string[]) {
  const db = platformDb();
  const { users: u, siteMembers: m, sites, outreachChairs: c, outreachMessages: sent } = schema;
  if (emails.length === 0) return { members: [], invitations: [] };
  const [members, invitations] = await Promise.all([
    db
      .select({ email: u.email, since: m.createdAt, slug: sites.slug })
      .from(m)
      .innerJoin(u, eq(u.id, m.userId))
      .innerJoin(sites, eq(sites.id, m.siteId))
      .where(and(inArray(u.email, emails), eq(m.status, "active"), inArray(m.role, ["chair", "co_chair"])))
      .orderBy(asc(m.createdAt)),
    db
      .select({ email: c.email, at: sent.createdAt })
      .from(sent)
      .innerJoin(c, eq(c.id, sent.chairId))
      .where(and(inArray(c.email, emails), eq(sent.kind, "invitation"), ne(sent.status, "failed")))
      .orderBy(desc(sent.createdAt)),
  ]);
  return { members, invitations };
}

function standing(row: Row, known: Awaited<ReturnType<typeof lookUp>>) {
  const member = known.members.find((one) => one.email === row.email) ?? null;
  // An invitation sent from Chair outreach since they asked is an answer too.
  const outreach = known.invitations.find((one) => one.email === row.email && one.at >= row.createdAt)?.at ?? null;
  const invitedAt = row.invitedAt && outreach ? (outreach > row.invitedAt ? outreach : row.invitedAt) : (row.invitedAt ?? outreach);
  return { member, invitedAt, ...requestStage({ askedAt: row.createdAt, invitedAt, notNowAt: row.notNowAt, memberSince: member?.since ?? null }) };
}

/** Null when the dashboard is held for later: nobody can ask it for anything. */
export async function loadRequests(actor: Viewer, dashboardId: string): Promise<RequestsEdit | null> {
  superAdminOnly(actor);
  const db = platformDb();
  const { dashboards: d, dashboardRequests: r, dashboardSlack: s } = schema;
  const [row] = await db.select({ role: d.role, email: d.requestEmail, slack: d.requestSlack, thankYou: d.thankYou }).from(d).where(eq(d.id, dashboardId));
  if (!row || row.role === null) return null;
  const [rows, [connection], { day }] = await Promise.all([
    db.select().from(r).where(eq(r.dashboardId, dashboardId)).orderBy(desc(r.createdAt), asc(r.id)),
    db.select({ lastFour: s.webhookLast4, connectedAt: s.connectedAt, problem: s.lastPostError }).from(s).where(eq(s.dashboardId, dashboardId)),
    ownVoice(actor),
  ]);
  const known = await lookUp([...new Set(rows.map((one) => one.email))]);
  const requests = rows.map((one): RequestView => {
    const { stage, since, member } = standing(one, known);
    return {
      id: one.id,
      name: one.name,
      email: one.email,
      phone: one.phone,
      company: one.company,
      domain: answerFor(one.answers, "domain"),
      lines: answerLines(one.answers),
      answers: one.answers.map((answer) => ({ question: answer.question, answer: answerText(answer) })),
      arrivedOn: one.arrivedOn,
      asked: day(one.createdAt),
      stage,
      since: `${SINCE_LABEL[stage]} ${day(since)}`,
      site: member ? `/dashboard/${member.slug}` : null,
    };
  });
  const counts = Object.fromEntries(REQUEST_STAGES.map((stage) => [stage, requests.filter((one) => one.stage === stage).length])) as Record<RequestStage, number>;
  return {
    requests,
    counts,
    notices: { email: row.email, slack: row.slack, thankYou: row.thankYou || USUAL_THANK_YOU },
    channel: connection ? { lastFour: connection.lastFour, connectedOn: day(connection.connectedAt), problem: connection.problem } : null,
  };
}

const GONE = "That request is no longer here. Reload the page.";

/** One change on the Requests tab. Returns what to say about it. */
export async function changeRequests(actor: Viewer, dashboardId: string, input: RequestChange, now: Date = new Date()): Promise<string> {
  superAdminOnly(actor);
  const change = requestChangeSchema.parse(input);
  const db = platformDb();
  const { dashboards: d, dashboardRequests: r } = schema;
  const [dashboard] = await db.select().from(d).where(eq(d.id, dashboardId));
  if (!dashboard || dashboard.role === null) throw new DashboardError("That dashboard takes no requests.");
  const audit = (action: string, targetId: string, metadata: Record<string, unknown> = {}) =>
    recordAudit({ actorUserId: actor.userId, action, targetType: action.startsWith("dashboard.request_") ? "dashboard_request" : "dashboard", targetId, metadata });

  switch (change.kind) {
    case "invite":
      return invite(actor, dashboard, change.id, now, audit);
    case "notNow": {
      const [row] = await db
        .update(r)
        .set({ notNowAt: change.on ? now : null })
        .where(and(eq(r.id, change.id), eq(r.dashboardId, dashboardId)))
        .returning({ name: r.name });
      if (!row) throw new DashboardError(GONE);
      await audit("dashboard.request_not_now", change.id, { on: change.on });
      return change.on ? `${row.name} is under Not now. Nothing was sent to them.` : `${row.name} is back where they were.`;
    }
    case "remove": {
      const [row] = await db
        .delete(r)
        .where(and(eq(r.id, change.id), eq(r.dashboardId, dashboardId)))
        .returning({ name: r.name });
      if (!row) throw new DashboardError(GONE);
      await audit("dashboard.request_removed", change.id);
      return `The request from ${row.name} was removed.`;
    }
    case "notice": {
      if (change.what === "slack" && change.on) {
        const [connected] = await db.select({ id: schema.dashboardSlack.dashboardId }).from(schema.dashboardSlack).where(eq(schema.dashboardSlack.dashboardId, dashboardId));
        if (!connected) throw new DashboardError("Connect a Slack channel first, below.");
      }
      await db.update(d).set(change.what === "email" ? { requestEmail: change.on } : { requestSlack: change.on }).where(eq(d.id, dashboardId));
      await audit("dashboard.request_notice", dashboardId, { what: change.what, on: change.on });
      return "Saved.";
    }
    case "thankYou": {
      await db.update(d).set({ thankYou: thankYouSchema.parse(change.text) }).where(eq(d.id, dashboardId));
      await audit("dashboard.thank_you_saved", dashboardId);
      return "Saved. The next person to send the form reads this.";
    }
    case "connectSlack": {
      const address = slackWebhookAddress(change.address);
      if (!address) throw new DashboardError("That is not a Slack webhook address. It starts with https://hooks.slack.com/services/.", "address");
      const posted = await slack().post(address, { text: `${plainName(dashboard.name)} is connected to this channel. New invitation requests will be posted here.`, blocks: [] });
      if (!posted.ok) throw new DashboardError(`Nothing was saved. ${posted.reason}`, "address");
      const values = { webhookCiphertext: encryptSecret(address), webhookLast4: lastFour(address), connectedByUserId: actor.userId, connectedAt: now, lastPostAt: now, lastPostError: null };
      await db.insert(schema.dashboardSlack).values({ dashboardId, ...values }).onConflictDoUpdate({ target: schema.dashboardSlack.dashboardId, set: values });
      // They connected it to be told.
      await db.update(d).set({ requestSlack: true }).where(eq(d.id, dashboardId));
      await audit("dashboard.slack_connected", dashboardId, { last4: values.webhookLast4 });
      return "Slack is connected, and a first message was posted. New requests are posted there from now on.";
    }
    case "testSlack": {
      const example = requestSlackMessage({ name: "A test", company: "No one asked: this is a test", arrivedOn: "sent by you" }, dashboard.name, `${appOrigin()}/admin/dashboards/${dashboard.key}/requests`);
      const result = await postToDashboardSlack(dashboardId, example);
      if (!result) throw new DashboardError("Slack is not connected yet.");
      if (!result.ok) throw new DashboardError(result.reason);
      return "A test message was posted.";
    }
    case "disconnectSlack": {
      await db.transaction(async (tx) => {
        await tx.delete(schema.dashboardSlack).where(eq(schema.dashboardSlack.dashboardId, dashboardId));
        await tx.update(d).set({ requestSlack: false }).where(eq(d.id, dashboardId));
      });
      await audit("dashboard.slack_disconnected", dashboardId);
      return "Slack is disconnected. Nothing more is posted there.";
    }
  }
}

const plainName = (name: string) => name.replace(/[<>&]/g, " ");

/** A second press within this time is the same press. */
const AGAIN_MS = 60_000;

/**
 * "Send invitation" and "Resend invite". The request is marked before the
 * email goes, so two presses at once send one email, and put back as it was
 * if the email could not be sent.
 */
async function invite(actor: Viewer, dashboard: typeof schema.dashboards.$inferSelect, id: string, now: Date, audit: (action: string, id: string, metadata?: Record<string, unknown>) => Promise<unknown>): Promise<string> {
  const db = platformDb();
  const { dashboardRequests: r } = schema;
  const [row] = await db.select().from(r).where(and(eq(r.id, id), eq(r.dashboardId, dashboard.id)));
  if (!row) throw new DashboardError(GONE);
  const stands = standing(row, await lookUp([row.email]));
  if (stands.stage === "joined") throw new DashboardError(`${row.name} already has a site.`);

  const [claimed] = await db
    .update(r)
    .set({ invitedAt: now, notNowAt: null })
    .where(and(eq(r.id, id), or(isNull(r.invitedAt), lt(r.invitedAt, new Date(now.getTime() - AGAIN_MS)))))
    .returning({ id: r.id });
  if (!claimed) throw new DashboardError("The invitation was sent a moment ago. Wait a minute before you send it again.");
  const putBack = () => db.update(r).set({ invitedAt: row.invitedAt, notNowAt: row.notNowAt }).where(eq(r.id, id));
  try {
    const { signature } = await ownVoice(actor);
    const result = await inviteWhoAsked(
      actor,
      { name: row.name, email: row.email, ...placeParts(answerFor(row.answers, "area")) },
      invitationMessage(dashboard.name, signature),
      // They asked after they unsubscribed: this one email answers them. A second would be outreach.
      { answersUnsubscribed: (at) => at < row.createdAt && stands.invitedAt === null, now },
    );
    if (result.status === "failed") throw new DashboardError(`The invitation was not sent. ${result.error ?? "No reason was given."}`);
  } catch (error) {
    await putBack();
    if (error instanceof OutreachError) throw new DashboardError(error.message);
    throw error;
  }
  await audit("dashboard.request_invited", id, { again: stands.invitedAt !== null });
  return `The invitation was sent to ${row.name}.`;
}

