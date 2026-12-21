import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { integrationFeatureKey } from "@/features/access/registry";
import { submitInterviewRequest } from "@/features/interview/requests";
import { loadBoard } from "@/features/leads/store";
import { meetingSchema, startingDoc, type Program } from "@/features/meetings/rules";
import { publishMeeting, saveMeeting } from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { slackArrivalMessage, slackEscape } from "@/features/slack/rules";
import {
  connectSlackInstall,
  connectSlackWebhook,
  disconnectSlack,
  loadSlack,
  postNewLeadToSlack,
  sendSlackTest,
  setSlackKind,
  SlackAlertsError,
  slackOutcomeMessage,
} from "@/features/slack/store";
import { submitGuestRequest } from "@/features/meetings/requests";
import { todayIn } from "@/features/time/zones";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { getIntegrationSecret } from "@/server/integrations";
import { scrub } from "@/server/log";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { slack, slackWebhookAddress } from "@/server/services/slack";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const SLACK = integrationFeatureKey("slack");
/**
 * Made-up webhook addresses, put together from their parts so that no
 * whole one sits in the code: a secret scanner cannot tell them from real ones.
 */
const hook = (secret: string, base = "https://hooks.slack.com/services") => [base, "T0ALPHA01", "B0ALPHA01", secret].join("/");
const WEBHOOK = hook("abcdEFGHijklMNOPqrst1234");

const CE: Program = (() => {
  const seed = PROGRAMS.find((candidate) => candidate.id === "ce")!;
  return { ...seed, exploreUrl: seed.url };
})();

/** The next January 19 still to come, as the site's own calendar sees it. */
function nextJanuary19(): string {
  const today = todayIn("America/New_York");
  const year = Number(today.slice(0, 4));
  return `${today.slice(5) < "01-19" ? year : year + 1}-01-19`;
}

/**
 * The Alpharetta site of the acceptance check: Clarence the chair, Laird
 * his co-chair and Abeera their assistant, and a published group meeting
 * page for January 19 that sends its requests to all three.
 */
async function alpharetta() {
  const row = await makeSite("alpharetta");
  await platformDb().update(schema.sites).set({ name: "Alpharetta" }).where(eq(schema.sites.id, row.id));
  const site = (await findSiteBySlug("alpharetta"))!;
  const clarence = await makeMember(site.id, "chair", "clarence@alpharetta.test");
  const laird = await makeMember(site.id, "co_chair", "laird@alpharetta.test");
  const abeera = await makeMember(site.id, "assistant", "abeera@alpharetta.test");
  const values = meetingSchema.parse({
    ...startingDoc(CE, [clarence.member.id, laird.member.id, abeera.member.id]),
    headline: "Leading through a slow year",
    slug: "january-19",
    date: nextJanuary19(),
    startTime: "08:00",
    endTime: "12:00",
    guestSeats: 4,
  });
  const meetingId = await saveMeeting({ siteId: site.id, id: null, values, actorUserId: clarence.user.id });
  await publishMeeting({ siteId: site.id, id: meetingId, actorUserId: clarence.user.id });
  return { site, clarence, laird, abeera, host: "alpharetta.platform.test" };
}

/** Connects Slack the way "Connect Slack" does, once Slack has sent the chair back. */
async function connectThroughSlack(siteId: string, actorUserId: string) {
  const install = await slack().exchangeCode({ code: "fake-slack-code", redirectUri: "https://app.platform.test/integrations/slack/callback" });
  return connectSlackInstall({ siteId, install, actorUserId });
}

function guestForm(changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    meeting: "january-19",
    name: "Gia Guest",
    email: "gia@example.com",
    phone: "(404) 555-0100",
    company: "Guest Co",
    title: "CEO",
    employees: "11 to 50",
    revenue: "$5M to $20M",
    message: "Please call my cell after five.",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

const emailsTo = () => fakeWorld().sent.filter((mail) => mail.subject.startsWith("New guest request")).map((mail) => mail.to).sort();

describe("Slack alerts", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  it("posts one message for a guest request on the January 19 meeting page, and still emails Clarence, Laird and Abeera", async () => {
    const { site, clarence, host } = await alpharetta();
    await switchOn(site.id, SLACK);
    expect(await connectThroughSlack(site.id, clarence.user.id)).toBe("connected");
    // Connecting posted its first message: the test before the connection was kept.
    expect(fakeWorld().slackPosts).toHaveLength(1);
    expect(fakeWorld().slackPosts[0].text).toContain("is connected to this channel");
    fakeWorld().slackPosts.length = 0;

    expect((await submitGuestRequest(host, "203.0.113.9", guestForm())).status).toBe("sent");

    expect(emailsTo()).toEqual(["abeera@alpharetta.test", "clarence@alpharetta.test", "laird@alpharetta.test"]);
    expect(fakeWorld().slackPosts).toHaveLength(1);
    const [post] = fakeWorld().slackPosts;
    const [card] = (await loadBoard(site.id)).cards;
    expect(post.text).toContain("*New guest request: Gia Guest*");
    expect(post.text).toContain("Company: Guest Co");
    expect(post.text).toContain("Came from: Group meeting page · Leading through a slow year, ");
    expect(post.text).toContain("January 19,");
    expect(post.text).toContain("Group: Chief Executive");
    expect(post.text).toContain(`<https://app.platform.test/dashboard/alpharetta/leads?person=${card.id}|Open their card on Guests &amp; leads>`);

    // Nothing that belongs in an inbox only.
    const everything = JSON.stringify(post);
    for (const secret of ["gia@example.com", "555-0100", "404", "call my cell", "CEO\"", "11 to 50", "$5M"]) expect(everything).not.toContain(secret);

    const view = await loadSlack(site.id, await getSiteFeatures(site.id));
    expect(view).toMatchObject({ connected: true, how: "oauth", channel: "#new-guests", team: "Fake Workspace", lastPost: { ok: true, reason: null } });
  });

  it("shows nothing of Slack and posts nothing while it is switched off, even with a connection kept from before", async () => {
    const { site, clarence, host } = await alpharetta();
    await switchOn(site.id, SLACK);
    await connectSlackWebhook({ siteId: site.id, webhookAddress: WEBHOOK, actorUserId: clarence.user.id });
    await switchOn(site.id, SLACK, false);
    resetFakeWorld();

    expect(await loadSlack(site.id, await getSiteFeatures(site.id))).toBeNull();
    expect(await getIntegrationSecret(site.id, "slack")).toBeNull();
    expect((await submitGuestRequest(host, "203.0.113.9", guestForm())).status).toBe("sent");
    expect(emailsTo()).toHaveLength(3);
    expect(fakeWorld().slackPosts).toEqual([]);
    expect(fakeWorld().calls.filter((call) => call.startsWith("slack."))).toEqual([]);

    // The server refuses the writes too.
    await expect(connectSlackWebhook({ siteId: site.id, webhookAddress: WEBHOOK, actorUserId: clarence.user.id })).rejects.toThrow(SlackAlertsError);
    await expect(setSlackKind({ siteId: site.id, kind: "guest", on: false, actorUserId: clarence.user.id })).rejects.toThrow(SlackAlertsError);
    await expect(sendSlackTest(site.id)).rejects.toThrow(SlackAlertsError);
  });

  it("never holds up the email: a refused post is logged, shown as Last post failed with Slack's reason, and the person is on the board", async () => {
    const { site, clarence, host } = await alpharetta();
    await switchOn(site.id, SLACK);
    await connectThroughSlack(site.id, clarence.user.id);
    resetFakeWorld();
    fakeWorld().slackRefuse = "channel_is_archived";

    expect(await submitGuestRequest(host, "203.0.113.9", guestForm())).toMatchObject({ status: "sent" });
    expect(emailsTo()).toHaveLength(3);
    expect((await loadBoard(site.id)).cards).toHaveLength(1);
    expect(fakeWorld().slackPosts).toEqual([]);
    const view = await loadSlack(site.id, await getSiteFeatures(site.id));
    expect(view?.lastPost).toMatchObject({ ok: false, reason: "The channel has been archived in Slack." });

    // Slack not answering at all is no different for the email.
    fakeWorld().slackRefuse = "timeout";
    expect((await submitGuestRequest(host, "203.0.113.10", guestForm({ name: "Second Guest", email: "second@example.com" }))).status).toBe("sent");
    expect(emailsTo()).toHaveLength(6);
    expect((await loadSlack(site.id, await getSiteFeatures(site.id)))?.lastPost).toMatchObject({ ok: false, reason: "Slack did not answer in time." });

    // A later post that goes through clears the warning.
    fakeWorld().slackRefuse = null;
    expect(await sendSlackTest(site.id)).toEqual({ ok: true });
    expect((await loadSlack(site.id, await getSiteFeatures(site.id)))?.lastPost).toMatchObject({ ok: true, reason: null });
  });

  it("posts only the kinds of arrival ticked under Also post to Slack, all four to begin with", async () => {
    const { site, clarence, host } = await alpharetta();
    await switchOn(site.id, SLACK);
    await connectSlackWebhook({ siteId: site.id, webhookAddress: WEBHOOK, actorUserId: clarence.user.id });
    expect((await loadSlack(site.id, await getSiteFeatures(site.id)))?.postKinds).toEqual(["guest", "lead", "event", "introduction"]);
    resetFakeWorld();

    expect(await setSlackKind({ siteId: site.id, kind: "guest", on: false, actorUserId: clarence.user.id })).toEqual(["lead", "event", "introduction"]);
    expect((await submitGuestRequest(host, "203.0.113.9", guestForm())).status).toBe("sent");
    expect(emailsTo()).toHaveLength(3);
    expect(fakeWorld().slackPosts).toEqual([]);

    const interview = new FormData();
    for (const [name, value] of Object.entries({ name: "Ivy Lead", email: "ivy@example.com", phone: "(404) 555-0101", company: "Ivy Co", title: "CEO", employees: "11 to 50", revenue: "$5M to $20M", consent: "yes", website: "", from: "front" })) {
      interview.set(name, value);
    }
    expect((await submitInterviewRequest(host, "203.0.113.9", interview)).state.status).toBe("sent");
    expect(fakeWorld().slackPosts.map((post) => post.text.split("\n")[0])).toEqual(["*New CEO interview request: Ivy Lead*"]);
    expect(fakeWorld().slackPosts[0].text).toContain("Came from: Front page");
    expect(fakeWorld().slackPosts[0].text).not.toContain("Group:");

    expect(await setSlackKind({ siteId: site.id, kind: "guest", on: true, actorUserId: clarence.user.id })).toEqual(["guest", "lead", "event", "introduction"]);
    const log = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "slack.post_kind_changed"));
    expect(log.map((entry) => [entry.targetId, entry.metadata])).toEqual([
      ["guest", { on: false }],
      ["guest", { on: true }],
    ]);
  });

  it("tests a pasted webhook address by posting before it keeps it, encrypted, and records who connected and disconnected", async () => {
    const { site, clarence } = await alpharetta();
    await switchOn(site.id, SLACK);
    const connect = (webhookAddress: string) => connectSlackWebhook({ siteId: site.id, webhookAddress, actorUserId: clarence.user.id });

    await expect(connect("https://example.com/services/T0/B0/abc")).rejects.toThrow("not a Slack webhook address");
    await expect(connect(hook("abcdEFGHijkl", "http://hooks.slack.com/services"))).rejects.toThrow("not a Slack webhook address");
    await expect(connect(hook("invalidinvalid"))).rejects.toThrow("Slack no longer accepts this connection");
    expect(await platformDb().select().from(schema.siteIntegrations)).toEqual([]);

    await connect(`  ${WEBHOOK}  `);
    const [stored] = await platformDb().select().from(schema.siteIntegrations);
    expect(stored).toMatchObject({ integrationKey: "slack", secretLast4: "1234", connectedByUserId: clarence.user.id });
    expect(stored.secretCiphertext).toMatch(/^v1\./);
    expect(stored.secretCiphertext).not.toContain("abcdEFGH");

    const view = await loadSlack(site.id, await getSiteFeatures(site.id));
    expect(view).toMatchObject({ connected: true, how: "webhook", channel: "", lastFour: "1234" });
    const shown = JSON.stringify(view);
    expect(shown).not.toContain("abcdEFGH");
    expect(JSON.stringify(fakeWorld())).not.toContain("abcdEFGH");

    await disconnectSlack({ siteId: site.id, actorUserId: clarence.user.id });
    expect(await getIntegrationSecret(site.id, "slack")).toBeNull();
    expect((await loadSlack(site.id, await getSiteFeatures(site.id)))?.connected).toBe(false);
    const log = await platformDb().select().from(schema.auditLog).orderBy(schema.auditLog.id);
    expect(log.filter((entry) => entry.targetId === "slack").map((entry) => [entry.action, entry.actorUserId, entry.metadata])).toEqual([
      ["integration.connected", clarence.user.id, { lastFour: "1234" }],
      ["integration.disconnected", clarence.user.id, { lastFour: "1234" }],
    ]);
    expect(JSON.stringify(log)).not.toContain("abcdEFGH");
  });

  it("revokes the Slack app's access on disconnect, and keeps nothing when the first message cannot be posted", async () => {
    const { site, clarence } = await alpharetta();
    await switchOn(site.id, SLACK);
    fakeWorld().slackRefuse = "channel_not_found";
    expect(await connectThroughSlack(site.id, clarence.user.id)).toBe("post.channel_not_found");
    expect(await platformDb().select().from(schema.siteIntegrations)).toEqual([]);
    expect(fakeWorld().calls.filter((call) => call.startsWith("slack.revoke"))).toHaveLength(1);

    fakeWorld().slackRefuse = null;
    expect(await connectThroughSlack(site.id, clarence.user.id)).toBe("connected");
    const [stored] = await platformDb().select().from(schema.siteIntegrations);
    expect(JSON.stringify(stored.meta)).not.toContain("xoxb");
    await disconnectSlack({ siteId: site.id, actorUserId: clarence.user.id });
    expect(fakeWorld().calls.filter((call) => call.startsWith("slack.revoke"))).toHaveLength(2);
  });

  it("does not reach another site's Slack", async () => {
    const alpha = await alpharetta();
    const other = await makeSite("bravo");
    const bravoChair = await makeMember(other.id, "chair", "chair@bravo.test");
    await switchOn(alpha.site.id, SLACK);
    await switchOn(other.id, SLACK);
    await connectSlackWebhook({ siteId: alpha.site.id, webhookAddress: WEBHOOK, actorUserId: alpha.clarence.user.id });
    expect(await getIntegrationSecret(other.id, "slack")).toBeNull();
    expect((await loadSlack(other.id, await getSiteFeatures(other.id)))?.connected).toBe(false);
    await disconnectSlack({ siteId: other.id, actorUserId: bravoChair.user.id });
    expect(await getIntegrationSecret(alpha.site.id, "slack")).toBe(WEBHOOK);
    // A person on one board is never posted with another site's connection.
    const [card] = (await loadBoard(alpha.site.id)).cards;
    expect(card).toBeUndefined();
    expect(await postNewLeadToSlack({ site: { id: other.id, slug: "bravo", name: "Bravo" }, leadId: "00000000-0000-4000-8000-000000000000", kind: "guest" })).toBeNull();
  });
});

describe("what a Slack post says", () => {
  it("writes out Slack's own marks, so a visitor cannot mention a channel or hide a link", () => {
    expect(slackEscape("<!channel> & <https://evil.example|click>")).toBe("&lt;!channel&gt; &amp; &lt;https://evil.example|click&gt;");
    const message = slackArrivalMessage({
      kind: "introduction",
      name: "<!here> Pat",
      company: "Firm & Sons",
      cameFrom: "Trusted Advisors page · Dana Lee",
      group: "",
      link: "https://app.platform.test/dashboard/a/leads?person=1",
      siteName: "Alpha",
    });
    expect(message.text).not.toMatch(/<!/);
    expect(message.text).toContain("*New introduction request: &lt;!here&gt; Pat*");
    expect(message.text).toContain("Company: Firm &amp; Sons");
    // A Trusted Advisor guest's form asks for a firm: the post calls it one too.
    expect(slackArrivalMessage({ kind: "guest", name: "Tara", company: "Tara Law", firm: true, cameFrom: "", group: "", link: "https://a.test/x", siteName: "Alpha" }).text).toContain("Firm: Tara Law");
    expect(message.text).not.toContain("Group");
    expect(JSON.stringify(message.blocks)).toContain('"verbatim":true');
  });

  it("only accepts Slack's own webhook addresses, rebuilt from their parts", () => {
    expect(slackWebhookAddress(WEBHOOK)).toBe(WEBHOOK);
    expect(slackWebhookAddress(hook("abcdEFGHijklMNOPqrst1234", "https://hooks.slack.com"))).toBe(WEBHOOK);
    for (const wrong of [
      "",
      "not an address",
      hook("abcdEFGHijkl", "https://hooks.slack.com.evil.example/services"),
      hook("abcdEFGHijkl", "https://hooks.slack.com:8443/services"),
      hook("abcdEFGHijkl", "https://user@hooks.slack.com/services"),
      hook("abc/../../x"),
    ]) {
      expect(slackWebhookAddress(wrong), wrong).toBeNull();
    }
  });

  it("keeps a webhook address out of the log", () => {
    expect(scrub(`posting to ${WEBHOOK} failed`)).toBe("posting to (a Slack webhook address) failed");
  });

  it("says how Connect Slack ended in plain words, and nothing for an outcome it does not know", () => {
    expect(slackOutcomeMessage("connected", "#new-guests")).toEqual({ ok: true, message: "Slack is connected. A first message was posted in #new-guests." });
    expect(slackOutcomeMessage("oauth.access_denied", "")?.message).toBe("Slack was not connected. The request was cancelled in Slack.");
    expect(slackOutcomeMessage("post.channel_is_archived", "")?.message).toContain("The channel has been archived in Slack.");
    expect(slackOutcomeMessage("<script>", "")).toBeNull();
    expect(slackOutcomeMessage(undefined, "")).toBeNull();
  });
});
