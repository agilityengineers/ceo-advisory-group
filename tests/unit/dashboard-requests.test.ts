import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as rules from "@/features/dashboard-landing/request-rules";
import type { RequestAnswer } from "@/features/dashboard-landing/invitation";
import type { Viewer } from "@/server/auth/viewer";

/** The people who asked for an invitation: where each stands, the answer to them, and how a new one is announced. */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/server/auth/guards", async (original) => {
  const real = await original<typeof import("@/server/auth/guards")>();
  return {
    ...real,
    assertSuperAdmin: async () => {
      if (!signedIn.viewer?.isSuperAdmin) throw new real.NotAllowedError();
      return signedIn.viewer;
    },
  };
});

const admin = await import("@/features/admin/dashboards/requests");
const outreach = await import("@/features/admin/outreach/store");
const store = await import("@/features/admin/dashboards/store");
const { changeRequestsAction } = await import("@/features/admin/dashboards/actions");
const { submitInvitationRequest } = await import("@/features/dashboard-landing/requests");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { loadPublicForm } = await import("@/server/dashboard-invitations");
const { forgetDashboardCache } = await import("@/server/dashboards");
const { platformDb, schema, siteDb } = await import("@/server/db/client");
const { superAdminEmails } = await import("@/server/env");
const { fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { makeSite, makeUser, resetDatabase } = await import("./helpers");

let owner: Viewer;
let id: string;
const HOST = "chair-dashboard.com";
const HOOK = ["https://hooks.slack.com/services", "TREQUEST1", "BREQUEST1", "dashboardsecret9876"].join("/");
const db = () => platformDb();
const change = (input: rules.RequestChange) => changeRequestsAction(id, input);
const load = async () => (await admin.loadRequests(owner, id))!;
const mail = (to: string) => fakeWorld().sent.filter((one) => one.to === to);
const answer = (more: Partial<RequestAnswer>): RequestAnswer => ({ question: "Q?", shortLabel: "", kind: "short", purpose: null, answers: ["A"], ...more });
const ANSWERS = [
  answer({ question: "Your domain, if you have one", purpose: "domain", answers: ["doe.test"] }),
  answer({ question: "Area you serve", purpose: "area", answers: ["Macon, GA"] }),
  answer({ question: "What type of group do you have?", kind: "many", purpose: "group_types", answers: ["Inside group", "Other"], other: "A family council" }),
  answer({ question: "Do you have a co-chair?", shortLabel: "Co-chair", kind: "yesno", answers: ["Yes"] }),
];
const ask = async (more: Partial<typeof schema.dashboardRequests.$inferInsert> = {}) =>
  (
    await db()
      .insert(schema.dashboardRequests)
      .values({ dashboardId: id, name: "Pat Doe", company: "Doe Coaching", email: "pat@doe.test", phone: "(404) 555-0100", answers: ANSWERS, arrivedOn: HOST, ...more })
      .returning()
  )[0];

beforeEach(async () => {
  await resetDatabase();
  resetFakeWorld();
  await ensureReferenceData();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Olive Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
  id = (await store.loadDashboards(owner))[0].id;
  await db().update(schema.dashboards).set({ landingPublished: {}, enabled: true });
  await db().update(schema.dashboardAddresses).set({ status: "active" });
  forgetDashboardCache();
});

describe("the rules", () => {
  const day = (n: number) => new Date(Date.UTC(2027, 0, n));
  it("works out where a request stands", () => {
    const stage = (invited: number | null, notNow: number | null, joined: number | null) =>
      rules.requestStage({ askedAt: day(1), invitedAt: invited ? day(invited) : null, notNowAt: notNow ? day(notNow) : null, memberSince: joined ? day(joined) : null });
    expect(stage(null, null, null)).toEqual({ stage: "new", since: day(1) });
    expect(stage(2, null, null)).toEqual({ stage: "invited", since: day(2) });
    expect(stage(null, 3, null)).toEqual({ stage: "not_now", since: day(3) });
    expect(stage(2, 3, null).stage).toBe("not_now");
    expect(stage(4, 3, null).stage).toBe("invited");
    expect(stage(2, 3, 5)).toEqual({ stage: "joined", since: day(5) });
  });

  it("prints the answers as drawn, with a question that has no short name under its own words", () => {
    expect(rules.answerLines([...ANSWERS, answer({ question: "How did you hear about us?", answers: ["x".repeat(200)] })])).toEqual([
      "Inside group, Other: A family council",
      "Co-chair: Yes",
      `How did you hear about us: ${"x".repeat(120)}...`,
      "Macon, GA",
    ]);
    expect(rules.placeParts("St. Paul, MN")).toEqual({ city: "St. Paul", state: "MN" });
    expect(rules.placeParts("Metro Atlanta")).toEqual({ city: "Metro Atlanta", state: null });
  });
});

describe("a new request", () => {
  async function send() {
    const data = new FormData();
    for (const [name, value] of Object.entries({ name: "Pat <!channel> Doe", company: "Doe Coaching", email: "pat@doe.test", phone: "404 555 0100" })) data.set(name, value);
    for (const question of (await loadPublicForm(id)).questions) if (question.purpose === "area") data.set(`q-${question.id}`, "A secret place");
    return submitInvitationRequest(HOST, "203.0.113.5", data);
  }

  it("emails each super admin address, from the no-reply address, with everything they wrote", async () => {
    expect(await send()).toEqual({ status: "sent" });
    expect(superAdminEmails().length).toBeGreaterThan(0);
    for (const to of superAdminEmails()) {
      const [message] = mail(to);
      expect(message.subject).toBe("Invitation request: Pat <!channel> Doe");
      expect(message.text).toContain("Area you serve A secret place");
      expect(message.text).toContain("Phone: 404 555 0100");
      expect(message.text).toContain("/admin/dashboards/chair/requests");
    }
    // Nothing goes to the person who asked until it is sent by hand.
    expect(mail("pat@doe.test")).toEqual([]);
    expect(fakeWorld().slackPosts).toEqual([]);
  });

  it("says nothing by email once that is off", async () => {
    expect(await change({ kind: "notice", what: "email", on: false })).toMatchObject({ ok: true });
    await send();
    expect(fakeWorld().sent).toEqual([]);
  });

  it("is posted to the dashboard's own Slack channel, with nothing private in it", async () => {
    expect(await change({ kind: "notice", what: "slack", on: true })).toMatchObject({ ok: false, message: "Connect a Slack channel first, below." });
    expect(await change({ kind: "connectSlack", address: "https://evil.test/services/T1/B1/x" })).toMatchObject({ ok: false });
    fakeWorld().slackRefuse = "channel_is_archived";
    expect(await change({ kind: "connectSlack", address: HOOK })).toMatchObject({ ok: false, message: "Nothing was saved. The channel has been archived in Slack." });
    expect((await load()).channel).toBeNull();
    fakeWorld().slackRefuse = null;
    expect(await change({ kind: "connectSlack", address: HOOK })).toMatchObject({ ok: true });
    const kept = await load();
    expect(kept.notices.slack).toBe(true);
    expect(kept.channel).toMatchObject({ lastFour: "9876", problem: null });
    // The address itself is encrypted, and in nothing the screen or the log is given.
    const everything = JSON.stringify([kept, await db().select().from(schema.dashboardSlack), await db().select().from(schema.auditLog)]);
    expect(everything).not.toContain("dashboardsecret");

    fakeWorld().slackPosts.length = 0;
    await send();
    const post = JSON.stringify(fakeWorld().slackPosts);
    expect(fakeWorld().slackPosts).toHaveLength(1);
    expect(post).toContain("Doe Coaching");
    expect(post).toContain("&lt;!channel&gt;");
    expect(post).not.toMatch(/555|pat@doe|secret place/);

    // A post that fails changes nothing for the person who asked, and is shown here.
    fakeWorld().slackRefuse = "no_service";
    expect(await send()).toEqual({ status: "sent" });
    expect((await load()).channel?.problem).toContain("Slack no longer accepts this connection");
    fakeWorld().slackRefuse = null;
    expect(await change({ kind: "testSlack" })).toMatchObject({ ok: true });
    expect((await load()).channel?.problem).toBeNull();
    expect(await change({ kind: "disconnectSlack" })).toMatchObject({ ok: true });
    expect(await load()).toMatchObject({ channel: null, notices: { slack: false } });
    expect(await change({ kind: "testSlack" })).toMatchObject({ ok: false });
  });

  it("is thanked in the super admin's own words, which never name Vistage", async () => {
    expect(await change({ kind: "thankYou", text: "Thanks for asking a Vistage chair." })).toMatchObject({ ok: false });
    expect(await change({ kind: "thankYou", text: " Thanks. We will call you. " })).toMatchObject({ ok: true });
    expect((await loadPublicForm(id)).thankYou).toBe("Thanks. We will call you.");
    expect(await change({ kind: "thankYou", text: "" })).toMatchObject({ ok: true });
    expect((await loadPublicForm(id)).thankYou).toBe("Thank you. We have your request and will be in touch.");
  });
});

describe("the answer to a request", () => {
  it("Send invitation puts them on Chair outreach at Invited with the usual join link, once", async () => {
    const request = await ask();
    expect((await load()).counts).toEqual({ new: 1, invited: 0, joined: 0, not_now: 0 });
    const [first, second] = await Promise.all([change({ kind: "invite", id: request.id }), change({ kind: "invite", id: request.id })]);
    expect([first.ok, second.ok].sort()).toEqual([false, true]);

    const [message, ...others] = mail("pat@doe.test");
    expect(others).toEqual([]);
    expect(message.subject).toBe("Your invitation to Chair Dashboard");
    expect(message.text).toMatch(/^Hi Pat,/);
    expect(message.text).toContain("Olive Owner");
    expect(`${message.subject} ${message.text}`).not.toMatch(/vistage|\[/i);
    const token = /\/outreach\/join\/([\w-]+)/.exec(message.text ?? "")![1];
    expect((await outreach.findLink("join", token))?.chair).toMatchObject({ name: "Pat Doe", email: "pat@doe.test", city: "Macon", state: "GA" });
    expect((await outreach.loadOutreachChairs())[0]).toMatchObject({ stage: "invited", lastMessage: { kind: "invitation" } });

    const after = await load();
    expect(after.counts).toEqual({ new: 0, invited: 1, joined: 0, not_now: 0 });
    expect(after.requests[0].since).toMatch(/^Sent /);
    // Taken off the outreach list by hand, they were still invited.
    await outreach.removeChair(owner, (await outreach.loadOutreachChairs())[0].id);
    expect((await load()).counts.invited).toBe(1);
  });

  it("a resend works after a minute, and an email that fails leaves the request as it was", async () => {
    const request = await ask();
    fakeWorld().refuseMail["pat@doe.test"] = "The mailbox does not exist.";
    expect(await change({ kind: "invite", id: request.id })).toMatchObject({ ok: false });
    expect((await load()).counts.new).toBe(1);
    delete fakeWorld().refuseMail["pat@doe.test"];
    expect(await change({ kind: "invite", id: request.id })).toMatchObject({ ok: true });
    await admin.changeRequests(owner, id, { kind: "invite", id: request.id }, new Date(Date.now() + 5 * 60_000));
    expect(mail("pat@doe.test").filter((one) => one.subject.startsWith("Your invitation")).length).toBeGreaterThanOrEqual(2);
  });

  it("an invitation from Chair outreach since they asked counts, and one from before does not", async () => {
    const before = await ask({ createdAt: new Date(Date.now() + 60_000), email: "old@doe.test" });
    const after = await ask({ createdAt: new Date(Date.now() - 60_000), email: "new@doe.test" });
    await outreach.sendOutreach(owner, { kind: "invitation", subject: "Hello", body: "Come: [Join link]", invite: "old@doe.test\nnew@doe.test", to: "picked", picked: [] });
    const stages = Object.fromEntries((await load()).requests.map((one) => [one.id, one.stage]));
    expect(stages).toEqual({ [before.id]: "new", [after.id]: "invited" });
  });

  it("someone who unsubscribed and then asked gets that one email, and stays unsubscribed", async () => {
    const chairId = await outreach.addChair(owner, { name: "Pat Doe", email: "pat@doe.test", city: "", state: "" });
    await outreach.unsubscribeChair(owner, chairId, new Date(Date.now() - 60_000));
    const request = await ask();
    expect(await change({ kind: "invite", id: request.id })).toMatchObject({ ok: true });
    expect(mail("pat@doe.test")).toHaveLength(1);
    expect((await outreach.loadOutreachChairs())[0].unsubscribed).toBe(true);
    await expect(admin.changeRequests(owner, id, { kind: "invite", id: request.id }, new Date(Date.now() + 5 * 60_000))).rejects.toThrow("They have unsubscribed");
    expect(mail("pat@doe.test")).toHaveLength(1);
    // The failed try left the first invitation's date alone.
    expect((await load()).counts.invited).toBe(1);
  });

  it("someone who asked and then unsubscribed gets nothing", async () => {
    const request = await ask({ createdAt: new Date(Date.now() - 120_000) });
    const chairId = await outreach.addChair(owner, { name: "Pat Doe", email: "pat@doe.test", city: "", state: "" });
    await outreach.unsubscribeChair(owner, chairId);
    expect(await change({ kind: "invite", id: request.id })).toMatchObject({ ok: false });
    expect(mail("pat@doe.test")).toEqual([]);
    expect((await load()).counts.new).toBe(1);
  });

  it("moves to Joined when they sign in, with their site to open and nothing more to send", async () => {
    const request = await ask();
    const site = await makeSite("alpha");
    const user = await makeUser("pat@doe.test");
    await siteDb(site.id, (tx) => tx.insert(schema.siteMembers).values({ siteId: site.id, userId: user.id, role: "chair" }));
    const [shown] = (await load()).requests;
    expect(shown).toMatchObject({ stage: "joined", site: "/dashboard/alpha" });
    expect(shown.since).toMatch(/^Signed in /);
    expect(await change({ kind: "invite", id: request.id })).toMatchObject({ ok: false, message: "Pat Doe already has a site." });
  });

  it("Not now sends nothing and can be undone, and Remove deletes what they wrote", async () => {
    const request = await ask();
    expect(await change({ kind: "notNow", id: request.id, on: true })).toMatchObject({ ok: true });
    expect((await load()).counts.not_now).toBe(1);
    expect(await change({ kind: "notNow", id: request.id, on: false })).toMatchObject({ ok: true });
    expect((await load()).counts.new).toBe(1);
    expect(fakeWorld().sent).toEqual([]);
    expect(await change({ kind: "remove", id: request.id })).toMatchObject({ ok: true });
    expect(await db().select().from(schema.dashboardRequests)).toEqual([]);
    expect(await change({ kind: "remove", id: request.id })).toMatchObject({ ok: false });
  });

  it("is the super admin's alone, and one dashboard's request cannot be answered from another", async () => {
    const request = await ask();
    const chair: Viewer = { ...owner, isSuperAdmin: false };
    await expect(admin.loadRequests(chair, id)).rejects.toThrow();
    await expect(admin.changeRequests(chair, id, { kind: "remove", id: request.id })).rejects.toThrow();
    await expect(outreach.inviteWhoAsked(chair, { name: "x", email: "x@x.test", city: null, state: null }, { subject: "", body: "" }, { answersUnsubscribed: () => true })).rejects.toThrow();
    const [other] = await db().insert(schema.dashboards).values({ key: "other", name: "Other", role: "chair" }).returning();
    for (const kind of ["invite", "remove"] as const) await expect(admin.changeRequests(owner, other.id, { kind, id: request.id })).rejects.toThrow("no longer here");
    await db().update(schema.dashboards).set({ role: null }).where(eq(schema.dashboards.id, other.id));
    expect(await admin.loadRequests(owner, other.id)).toBeNull();
  });
});
