import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { STARTING_ADD_ONS } from "@/features/add-ons/catalogue.data";
import { askAboutAddOn, ASK_ALREADY, ASK_SENT, ASK_UNAVAILABLE } from "@/features/add-ons/ask";
import { addOnSchema, addOnShown, cleanAddOnLink, linkHost, pictureAlt } from "@/features/add-ons/rules";
import { loadAdminAddOns, saveAddOn, setAddOnAudience, setAddOnPromoted } from "@/features/admin/outreach/add-ons-admin";
import { JOIN_USED, LINK_GONE, joinLinkState, submitFeedback, submitJoin, unsubscribeByLink } from "@/features/admin/outreach/requests";
import {
  DEFAULT_QUESTIONS,
  fillPlaceholders,
  firstNameOf,
  linksNeeded,
  outreachStage,
  parseCsv,
  readChairList,
  readInviteList,
  sendSchema,
  startingMessage,
  unsubscribeHeaders,
  type SendInput,
} from "@/features/admin/outreach/rules";
import {
  addChair,
  findLink,
  hashToken,
  importChairs,
  issueLink,
  loadOutreachChairs,
  loadQuestions,
  OutreachError,
  previewSend,
  removeChair,
  saveQuestions,
  sendOutreach,
  sendTestToSelf,
  setChairStage,
  stageCounts,
  unsubscribeChair,
} from "@/features/admin/outreach/store";
import { loadAdminSites } from "@/features/admin/queries";
import { allowPublicForm } from "@/features/leads/protect";
import { claimInvitations } from "@/server/auth/viewer";
import { readInvite } from "@/server/invite-links";
import { addOnsForSite, ensureStartingAddOns, siteGaveFeedback } from "@/server/add-ons";
import { makeSiteContext, NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { ensureReferenceData } from "@/server/bootstrap";
import { advisorDb, eventDb, platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { hostingAddressSite, isAppPath } from "@/server/tenancy/host";
import { makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;

async function superAdmin(): Promise<Viewer> {
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  return { userId: user.id, email: user.email, name: "Olive Owner", isSuperAdmin: true, memberships: [] };
}

async function chairViewer(): Promise<Viewer> {
  const site = await makeSite();
  const { user, member } = await makeMember(site.id, "chair");
  return {
    userId: user.id,
    email: user.email,
    name: "Cal Chair",
    isSuperAdmin: false,
    memberships: [{ memberId: member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair", capabilities: null }],
  };
}

const message = (kind: SendInput["kind"], changes: Partial<SendInput> = {}): SendInput =>
  sendSchema.parse({ ...startingMessage(kind, "Olive Owner"), kind, ...changes });

/** The links in the last message to an address. */
function linksTo(email: string) {
  const mail = fakeWorld().sent.filter((m) => m.to === email).at(-1);
  const find = (purpose: string) => mail?.text?.match(new RegExp(`/outreach/${purpose}/([A-Za-z0-9_-]+)`))?.[1] ?? null;
  return { mail, join: find("join"), feedback: find("feedback"), unsubscribe: find("unsubscribe") };
}

function joinForm(values: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ firstName: "Pat", lastName: "Prospect", siteName: "Pat's CEO Group", slug: "patgroup", ...values })) form.set(key, value);
  return form;
}

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
});

describe("where a chair stands", () => {
  const at = (days: number) => new Date(Date.UTC(2026, 0, 1) + days * DAY);
  const none = { override: null, overrideAt: null, joinedAt: null, memberSince: null, feedbackAt: null };

  it("moves from Invited to Joined to Gave feedback on what the chair does", () => {
    expect(outreachStage(none)).toBe("invited");
    expect(outreachStage({ ...none, memberSince: at(1) })).toBe("joined");
    // A site made through the join link is not joining: only signing in is.
    expect(outreachStage({ ...none, joinedAt: at(1) })).toBe("invited");
    expect(outreachStage({ ...none, memberSince: at(1), feedbackAt: at(2) })).toBe("feedback");
  });

  it("keeps a stage set by hand until the chair moves on past it", () => {
    expect(outreachStage({ ...none, override: "joined", overrideAt: at(1) })).toBe("joined");
    // Set back by hand after they joined: it holds.
    expect(outreachStage({ ...none, memberSince: at(1), override: "invited", overrideAt: at(2) })).toBe("invited");
    // They answered the questions afterwards: they moved on.
    expect(outreachStage({ ...none, memberSince: at(1), override: "invited", overrideAt: at(2), feedbackAt: at(3) })).toBe("feedback");
    // Joining after being set to Gave feedback is not moving on.
    expect(outreachStage({ ...none, override: "feedback", overrideAt: at(1), joinedAt: at(2) })).toBe("feedback");
  });

  it("is worked out from a real membership when the list is read", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "Atlanta", state: "GA" });
    await addChair(admin, { name: "Ben Bold", email: "ben@chairs.test", city: "", state: "" });
    expect((await loadOutreachChairs()).map((c) => c.stage)).toEqual(["invited", "invited"]);

    // Ben signs in to a chair membership on a site; an assistant's membership does not count.
    const site = await makeSite();
    await makeMember(site.id, "chair", "ben@chairs.test");
    const other = await makeSite();
    await makeMember(other.id, "assistant", "ann@chairs.test");
    const chairs = await loadOutreachChairs();
    expect(chairs.map((c) => [c.email, c.stage])).toEqual([
      ["ann@chairs.test", "invited"],
      ["ben@chairs.test", "joined"],
    ]);
    expect(chairs[0].place).toBe("Atlanta, GA");
    expect(stageCounts(chairs)).toEqual({ invited: 1, joined: 1, feedback: 0 });

    // Set by hand with the More button, and audited.
    await setChairStage(admin, chairs[0].id, "feedback");
    expect((await loadOutreachChairs())[0]).toMatchObject({ stage: "feedback", setByHand: true });
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.stage_set"));
    expect(audit).toHaveLength(1);
  });
});

describe("a list of chairs from a spreadsheet", () => {
  it("reads quoted cells, header rows in any order, and lines without a header", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n1,2,3')).toEqual([
      ["a", "b, c", 'say "hi"'],
      ["1", "2", "3"],
    ]);
    const withHeader = readChairList("﻿Email,Name,State,City\nann@chairs.test,Ann Able,GA,Atlanta\n\nBEN@chairs.test,Ben Bold,,\n");
    expect(withHeader.chairs).toEqual([
      { line: 2, email: "ann@chairs.test", name: "Ann Able", city: "Atlanta", state: "GA" },
      { line: 4, email: "ben@chairs.test", name: "Ben Bold", city: "", state: "" },
    ]);
    const bare = readChairList("Ann Able,ann@chairs.test,Atlanta,GA\ncal@chairs.test");
    expect(bare.chairs.map((c) => [c.name, c.email, c.city])).toEqual([
      ["Ann Able", "ann@chairs.test", "Atlanta"],
      ["", "cal@chairs.test", ""],
    ]);
  });

  it("skips lines without a valid address, and addresses that repeat, with the reason", () => {
    const read = readChairList("name,email\nAnn,ann@chairs.test\nNo Email,\nBad,not-an-address\nAnn Again,ANN@chairs.test");
    expect(read.chairs.map((c) => c.email)).toEqual(["ann@chairs.test"]);
    expect(read.skipped).toEqual([
      { line: 3, reason: "has no email address" },
      { line: 4, reason: "does not have a valid email address" },
      { line: 5, reason: "repeats an email address from an earlier line" },
    ]);
  });

  it("imports new chairs at Invited, leaves those already on the list, and keeps text as it was written", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    const csv = 'Ann Able,ann@chairs.test\n"<b>Ben</b> Bold",ben@chairs.test,Rome,GA\nnope,nope\n';
    const report = await importChairs(admin, { size: csv.length, text: csv });
    expect(report.added).toBe(1);
    expect(report.skipped).toEqual([
      { line: 1, reason: "is already on your list" },
      { line: 3, reason: "does not have a valid email address" },
    ]);
    const ben = (await loadOutreachChairs()).find((c) => c.email === "ben@chairs.test");
    expect(ben).toMatchObject({ name: "<b>Ben</b> Bold", stage: "invited", place: "Rome, GA" });
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.chairs_imported"));
    expect(audit[0].metadata).toEqual({ added: 1, skipped: 2 });
  });

  it("refuses a file over 1 MB or over 2,000 chairs", async () => {
    const admin = await superAdmin();
    await expect(importChairs(admin, { size: 1024 * 1024 + 1, text: "a@b.test" })).rejects.toThrow("larger than 1 MB");
    const many = Array.from({ length: 2001 }, (_, i) => `Chair ${i},chair${i}@chairs.test`).join("\n");
    expect(readChairList(many).tooMany).toBe(true);
    await expect(importChairs(admin, { size: many.length, text: many })).rejects.toThrow("more than 2,000 chairs");
    const exactly = Array.from({ length: 2000 }, (_, i) => `chair${i}@chairs.test`).join("\n");
    expect((await importChairs(admin, { size: exactly.length, text: exactly })).added).toBe(2000);
  });

  it("refuses a chair already on the list, and an address that is not one", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "Ann@Chairs.test", city: "", state: "" });
    await expect(addChair(admin, { name: "Ann Again", email: "ann@chairs.test", city: "", state: "" })).rejects.toThrow(OutreachError);
    await expect(addChair(admin, { name: "Nobody", email: "nobody", city: "", state: "" })).rejects.toThrow();
  });
});

describe("sending a message", () => {
  it("fills in the words in brackets for each chair", () => {
    const text = "Hi [First name], join: [Join link] or answer: [Feedback form link]";
    expect(fillPlaceholders(text, { firstName: "Ann", joinLink: "J", feedbackLink: "F" })).toBe("Hi Ann, join: J or answer: F");
    expect(fillPlaceholders("Hi [First name],", { firstName: "" })).toBe("Hi there,");
    expect(firstNameOf(" Ann  Able ")).toBe("Ann");
    expect(linksNeeded(startingMessage("invitation", "O"))).toEqual({ join: true, feedback: false });
    expect(linksNeeded(startingMessage("feedback", "O"))).toEqual({ join: false, feedback: true });
    expect(unsubscribeHeaders("https://app.example/outreach/unsubscribe/t/one-click")).toEqual({
      "List-Unsubscribe": "<https://app.example/outreach/unsubscribe/t/one-click>",
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
    expect(readInviteList("ann@chairs.test\n\nnot one; BEN@chairs.test, ann@chairs.test")).toEqual({
      emails: ["ann@chairs.test", "ben@chairs.test"],
      invalid: ["not one"],
    });
  });

  it("starts each kind from the drawn wording, and an add-on introduction from that add-on", () => {
    expect(startingMessage("invitation", "Olive Owner")).toMatchObject({ subject: "A website platform built for chairs" });
    expect(startingMessage("invitation", "Olive Owner").body).toMatch(/^Hi \[First name\],\n\nI'm a chair in Alpharetta, and I have built Chair Dashboard,/);
    expect(startingMessage("invitation", "Olive Owner").body.endsWith("\n\nOlive Owner")).toBe(true);
    expect(startingMessage("feedback", "O").subject).toBe("How is your site working for you?");
    const desk = { seedKey: "authority_desk", name: "The Authority Desk", description: "d", link: "https://authority-desk.com/" };
    expect(startingMessage("addon", "O", desk)).toMatchObject({ subject: "Turn your coaching experience into published articles" });
    expect(startingMessage("addon", "O", desk).body).toContain("See how it works: authority-desk.com");
    const leads = { seedKey: null, name: "Premium Leads", description: "Finds decision-makers.", link: "https://www.premiumleads.ai/x" };
    const intro = startingMessage("addon", "O", leads);
    expect(intro.subject).toContain("Premium Leads");
    expect(intro.body).toContain("Finds decision-makers.");
    expect(intro.body).toContain("See how it works: premiumleads.ai");
  });

  it("sends one message per chair, from the chair-invite address in the super admin's name, with their own links", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    const ann = (await loadOutreachChairs())[0];
    const report = await sendOutreach(admin, message("invitation", { invite: "ben@chairs.test\nnot an address\nann@chairs.test", picked: [ann.id] }));
    expect(report).toEqual({ sent: 2, skipped: 0, failed: 0, added: 1, invalid: ["not an address"], problems: [] });

    const sent = fakeWorld().sent;
    expect(sent.map((m) => m.to).sort()).toEqual(["ann@chairs.test", "ben@chairs.test"]);
    for (const mail of sent) {
      expect(mail).toMatchObject({ from: "chair-invite@platform.test", fromName: "Olive Owner", replyTo: "owner@platform.test" });
      expect(mail.text).not.toContain("[Join link]");
      expect(mail.text).toContain("To get no more of these emails, unsubscribe here:");
      expect(mail.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
      expect(mail.headers?.["List-Unsubscribe"]).toMatch(/^<https?:\/\/app\.platform\.test\/outreach\/unsubscribe\/[A-Za-z0-9_-]+\/one-click>$/);
    }
    const annLinks = linksTo("ann@chairs.test");
    const benLinks = linksTo("ben@chairs.test");
    expect(annLinks.mail?.text).toMatch(/^Hi Ann,/);
    expect(benLinks.mail?.text).toMatch(/^Hi there,/);
    expect(annLinks.join).not.toBe(benLinks.join);
    // Nobody sees another chair's address.
    expect(annLinks.mail?.text).not.toContain("ben@chairs.test");

    // Each message is logged against its chair, so Last message is true.
    const chairs = await loadOutreachChairs();
    expect(chairs.map((c) => [c.email, c.stage, c.lastMessage?.kind])).toEqual([
      ["ann@chairs.test", "invited", "invitation"],
      ["ben@chairs.test", "invited", "invitation"],
    ]);
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.sent"));
    expect(audit[0].metadata).toMatchObject({ kind: "invitation", sent: 2, skipped: 0, failed: 0, added: 1 });
  });

  it("never sends to an unsubscribed chair, whatever the form says", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    await addChair(admin, { name: "Ben Bold", email: "ben@chairs.test", city: "", state: "" });
    const [ann, ben] = await loadOutreachChairs();
    await unsubscribeChair(admin, ben.id);

    const report = await sendOutreach(admin, message("invitation", { picked: [ann.id, ben.id], invite: "ben@chairs.test" }));
    expect(report).toMatchObject({ sent: 1, skipped: 1, added: 0 });
    expect(fakeWorld().sent.map((m) => m.to)).toEqual(["ann@chairs.test"]);

    // Everyone chosen has unsubscribed: nothing to send.
    await expect(sendOutreach(admin, message("invitation", { picked: [ben.id] }))).rejects.toThrow("unsubscribed");
    // They stay on the list, marked.
    expect((await loadOutreachChairs()).find((c) => c.id === ben.id)).toMatchObject({ unsubscribed: true });
  });

  it("goes to the chairs each Send to names, and records an add-on against each chair it reached", async () => {
    const admin = await superAdmin();
    for (const name of ["Ann", "Ben", "Cal"]) await addChair(admin, { name, email: `${name.toLowerCase()}@chairs.test`, city: "", state: "" });
    const [ann, ben] = await loadOutreachChairs();
    const site = await makeSite();
    await makeMember(site.id, "chair", "ben@chairs.test");
    await makeMember(site.id, "co_chair", "ann@chairs.test");
    await platformDb().update(schema.outreachChairs).set({ feedbackAt: new Date(), feedback: [] }).where(eq(schema.outreachChairs.id, ann.id));

    // Feedback request to everyone at Joined: Ben only (Ann has gone on to Gave feedback).
    expect((await sendOutreach(admin, message("feedback", { to: "joined" }))).sent).toBe(1);
    expect(linksTo("ben@chairs.test").feedback).toBeTruthy();

    const [desk] = await loadAdminAddOns();
    fakeWorld().sent = [];
    const intro = message("addon", { ...startingMessage("addon", "O", desk), addOnId: desk.id, to: "joined" });
    expect((await sendOutreach(admin, intro)).sent).toBe(2);
    expect(fakeWorld().sent.map((m) => m.to).sort()).toEqual(["ann@chairs.test", "ben@chairs.test"]);
    fakeWorld().sent = [];
    expect((await sendOutreach(admin, { ...intro, to: "feedback" })).sent).toBe(1);
    expect(fakeWorld().sent.map((m) => m.to)).toEqual(["ann@chairs.test"]);

    const chairs = await loadOutreachChairs();
    expect(chairs.find((c) => c.id === ann.id)?.addOns).toEqual(["The Authority Desk"]);
    expect(chairs.find((c) => c.id === ben.id)?.addOns).toEqual(["The Authority Desk"]);
    expect(chairs.find((c) => c.email === "cal@chairs.test")?.addOns).toEqual([]);
  });

  it("caps one send at 500 chairs", async () => {
    const admin = await superAdmin();
    const many = Array.from({ length: 501 }, (_, i) => `chair${i}@chairs.test`).join("\n");
    await expect(sendOutreach(admin, message("invitation", { invite: many }))).rejects.toThrow("Send to 500 or fewer");
    expect(fakeWorld().sent).toEqual([]);
    expect(await loadOutreachChairs()).toEqual([]);
  });

  it("shows the count and one filled-in example before sending, and sends a test to the super admin alone", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    const preview = await previewSend(admin, message("invitation", { invite: "ann@chairs.test\nben@chairs.test" }));
    expect(preview.count).toBe(2);
    expect(preview.example.to).toBe("Ann Able <ann@chairs.test>");
    expect(preview.example.text).toMatch(/^Hi Ann,/);
    // Previewing sends nothing and adds nobody.
    expect(fakeWorld().sent).toEqual([]);
    expect(await loadOutreachChairs()).toHaveLength(1);

    expect((await sendTestToSelf(admin, message("feedback"))).status).not.toBe("failed");
    expect(fakeWorld().sent).toHaveLength(1);
    expect(fakeWorld().sent[0]).toMatchObject({ to: "owner@platform.test", subject: "Test: How is your site working for you?" });
    expect(fakeWorld().sent[0].text).toMatch(/^Hi Olive,/);
  });
});

describe("the links in a message", () => {
  it("keeps only a hash of each token, and a token stops working after 60 days", async () => {
    const admin = await superAdmin();
    await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    const [ann] = await loadOutreachChairs();
    const now = new Date();
    const token = await issueLink({ chairId: ann.id, purpose: "feedback", sentByUserId: admin.userId, now });
    const rows = await platformDb().select().from(schema.outreachTokens);
    expect(rows).toHaveLength(1);
    expect(rows[0].tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(rows)).not.toContain(token);

    expect(await findLink("feedback", token, new Date(now.getTime() + 59 * DAY))).not.toBeNull();
    expect(await findLink("feedback", token, new Date(now.getTime() + 61 * DAY))).toBeNull();
    // A link for one thing does not open another.
    expect(await findLink("join", token)).toBeNull();
    expect(await findLink("feedback", "made-up-token-0000000000000")).toBeNull();
  });

  it("joins: makes a site with the launch defaults and a chair invitation, once", async () => {
    const admin = await superAdmin();
    await sendOutreach(admin, message("invitation", { invite: "pat@prospect.test" }));
    const { join } = linksTo("pat@prospect.test");
    expect(await joinLinkState(join!)).toBe("open");

    // An address that is taken, or not allowed, is refused with the reason.
    const taken = await makeSite("taken");
    expect(taken.slug).toBe("taken");
    const refused = await submitJoin(join!, "203.0.113.1", joinForm({ slug: "taken" }));
    expect(refused.state.errors?.slug).toBe("Another site already uses that address. Choose another.");
    expect((await submitJoin(join!, "203.0.113.1", joinForm({ slug: "admin" }))).state.errors?.slug).toBe("That name is reserved. Choose another.");
    expect((await submitJoin(join!, "203.0.113.1", joinForm({ firstName: "" }))).state.errors?.firstName).toBe("Enter your first name.");

    const done = await submitJoin(join!, "203.0.113.1", joinForm({}));
    expect(done.state.status).toBe("done");
    // On to set their password, on our own page: never straight to Clerk.
    expect(done.handOff).toMatch(/^https:\/\/app\.platform\.test\/invite\/[A-Za-z0-9_-]{43}$/);

    const [site] = await platformDb().select().from(schema.sites).where(eq(schema.sites.slug, "patgroup"));
    expect(site).toMatchObject({ name: "Pat's CEO Group", createdByUserId: admin.userId });
    expect(await platformDb().select().from(schema.siteEmailSettings).where(eq(schema.siteEmailSettings.siteId, site.id))).toHaveLength(1);
    // A new site has no groups yet: its chair adds them, and asks for Trusted Advisor verification from there.
    expect(await platformDb().select().from(schema.groups).where(eq(schema.groups.siteId, site.id))).toHaveLength(0);
    // Launch defaults: no switch set by hand.
    expect(await platformDb().select().from(schema.siteFeatures).where(eq(schema.siteFeatures.siteId, site.id))).toEqual([]);
    const features = await getSiteFeatures(site.id);
    // A chair who joins by themselves starts with a free account: the switches wait for the day they move up.
    expect(site.accountLevel).toBe("free");
    expect([features.switched.meetings, features.switched.events]).toEqual([true, false]);
    // And their email does not say a site is live at a name: a free account has one page, once it is filled in.
    const welcome = fakeWorld().sent.filter((mail) => mail.subject === "Your chair site is ready to set up").at(-1)!;
    expect(welcome.text).toContain("Your site is ready: Pat's CEO Group.");
    expect(welcome.text).not.toMatch(/It is live at|patgroup\.platform\.test/);
    expect([features.isOn("meetings"), features.isOn("chair_page"), features.isOn("leads")]).toEqual([false, true, true]);
    const [invitation] = await platformDb().select().from(schema.invitations).where(eq(schema.invitations.siteId, site.id));
    expect(invitation).toMatchObject({ email: "pat@prospect.test", role: "chair", status: "pending", name: "Pat Prospect" });
    // Their name, and the mark that starts them on Get started when they first sign in.
    expect(invitation.meta).toEqual({ onboarding: true, profile: { firstName: "Pat", lastName: "Prospect" } });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ to: "pat@prospect.test", subject: "Your chair site is ready to set up", from: "chair-invite@platform.test" });
    const audit = await platformDb().select().from(schema.auditLog).where(and(eq(schema.auditLog.action, "site.created"), eq(schema.auditLog.siteId, site.id)));
    expect(audit[0].metadata).toMatchObject({ slug: "patgroup", through: "chair_outreach" });

    // Making a site is not joining: they are still Invited until they sign in,
    // and All chair sites shows them as invited too.
    expect((await loadOutreachChairs())[0]).toMatchObject({ stage: "invited" });
    expect((await loadAdminSites()).find((s) => s.slug === "patgroup")?.chairs).toBe("Pat Prospect (invited)");

    // The link makes one site only.
    expect(await joinLinkState(join!)).toBe("used");
    expect((await submitJoin(join!, "203.0.113.1", joinForm({ slug: "patgroup-two" }))).state.message).toBe(JOIN_USED);
    expect(await platformDb().select().from(schema.sites).where(eq(schema.sites.slug, "patgroup-two"))).toEqual([]);

    // A reminder carries a new link to set their password on the site they made,
    // not a join link that would only say the site is made. The old link stops working.
    const firstInvite = done.handOff!.split("/invite/")[1];
    await sendOutreach(admin, message("invitation", { invite: "pat@prospect.test" }));
    const reminder = linksTo("pat@prospect.test");
    expect(reminder.join).toBeNull();
    const fresh = reminder.mail?.text?.match(/\/invite\/([A-Za-z0-9_-]{43})/)?.[1];
    expect(fresh).toBeTruthy();
    expect(fresh).not.toBe(firstInvite);
    expect((await readInvite(fresh!)).state).toBe("open");
    expect((await readInvite(firstInvite)).state).toBe("gone");

    // Joined once they sign in, on both screens.
    const pat = await makeUser("pat@prospect.test");
    await claimInvitations({ userId: pat.id, email: pat.email });
    expect((await loadOutreachChairs())[0]).toMatchObject({ stage: "joined" });
    expect((await loadAdminSites()).find((s) => s.slug === "patgroup")?.chairs).not.toContain("(invited)");

    expect((await submitJoin("not-a-real-token-at-all-000000", "203.0.113.1", joinForm({}))).state.message).toBe(LINK_GONE);
  });

  it("is limited like every public form, and a robot learns nothing", async () => {
    const admin = await superAdmin();
    await sendOutreach(admin, message("invitation", { invite: "pat@prospect.test" }));
    const { join } = linksTo("pat@prospect.test");
    const robot = joinForm({ website: "https://spam.example" });
    expect((await submitJoin(join!, "198.51.100.7", robot)).state.status).toBe("done");
    expect(await platformDb().select().from(schema.sites).where(eq(schema.sites.slug, "patgroup"))).toEqual([]);

    for (let i = 0; i < 5; i += 1) expect(await allowPublicForm({ siteId: null, form: "outreach_join", address: "198.51.100.9" })).toBe(true);
    expect(await allowPublicForm({ siteId: null, form: "outreach_join", address: "198.51.100.9" })).toBe(false);
    expect((await submitJoin(join!, "198.51.100.9", joinForm({}))).state.message).toContain("Too many requests");
  });

  it("saves feedback, moves the chair to Gave feedback, and keeps only the latest answers", async () => {
    const admin = await superAdmin();
    await sendOutreach(admin, message("feedback", { invite: "", picked: [await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" })] }));
    const { feedback } = linksTo("ann@chairs.test");
    const questions = await loadQuestions();
    expect(questions).toEqual(DEFAULT_QUESTIONS);

    const answer = (answers: string[]) => {
      const form = new FormData();
      questions.forEach((question, index) => {
        form.append("question", question);
        form.append("answer", answers[index] ?? "");
      });
      return form;
    };
    expect((await submitFeedback(feedback!, "203.0.113.5", answer([]))).message).toBe("Answer at least one question before you send.");
    expect((await submitFeedback(feedback!, "203.0.113.5", answer(["x".repeat(2001)]))).message).toContain("2,000 characters");
    expect((await submitFeedback(feedback!, "203.0.113.5", answer(["A friend told me", "<script>alert(1)</script>"]))).status).toBe("done");
    let [ann] = await loadOutreachChairs();
    expect(ann.stage).toBe("feedback");
    expect(ann.feedback?.[1]).toEqual({ question: "Which part have you used most?", answer: "<script>alert(1)</script>" });

    expect((await submitFeedback(feedback!, "203.0.113.5", answer(["Changed my mind"]))).status).toBe("done");
    [ann] = await loadOutreachChairs();
    expect(ann.feedback?.map((pair) => pair.answer)).toEqual(["Changed my mind", "", "", ""]);
    expect(await submitFeedback("not-a-real-token-at-all-000000", "203.0.113.5", answer(["Hi"]))).toMatchObject({ message: LINK_GONE });
  });

  it("unsubscribes from the page or the one-click address, and further sends skip them", async () => {
    const admin = await superAdmin();
    const id = await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    await sendOutreach(admin, message("invitation", { picked: [id] }));
    const { unsubscribe } = linksTo("ann@chairs.test");
    expect(await unsubscribeByLink(unsubscribe!, { address: "203.0.113.5" })).toBe("done");
    expect(await unsubscribeByLink(unsubscribe!, { address: "203.0.113.5", oneClick: true })).toBe("done");
    expect(await unsubscribeByLink("not-a-real-token-at-all-000000", { address: "203.0.113.5" })).toBe("gone");
    expect((await loadOutreachChairs())[0].unsubscribed).toBe(true);
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.unsubscribed"));
    expect(audit).toHaveLength(1);
    await expect(sendOutreach(admin, message("invitation", { picked: [id] }))).rejects.toThrow("unsubscribed");
  });

  it("lets one address try only so many unsubscribe links in a while", async () => {
    for (let i = 0; i < 5; i += 1) expect(await unsubscribeByLink(`guess-${i}-000000000000000000000`, { address: "198.51.100.66" })).toBe("gone");
    expect(await unsubscribeByLink("guess-5-000000000000000000000", { address: "198.51.100.66" })).toBe("busy");
    // Another address is not held back, and a mail program's own button has more room.
    expect(await unsubscribeByLink("guess-6-000000000000000000000", { address: "198.51.100.67" })).toBe("gone");
    expect(await unsubscribeByLink("guess-7-000000000000000000000", { address: "198.51.100.66", oneClick: true })).toBe("gone");
  });

  it("keeps the feedback questions between 1 and 10, each up to 200 characters", async () => {
    const admin = await superAdmin();
    expect(await saveQuestions(admin, ["  One?  ", "", "Two?"])).toEqual(["One?", "Two?"]);
    expect(await loadQuestions()).toEqual(["One?", "Two?"]);
    await expect(saveQuestions(admin, ["", " "])).rejects.toThrow("Keep at least one question.");
    await expect(saveQuestions(admin, Array.from({ length: 11 }, (_, i) => `Q${i}`))).rejects.toThrow("10 questions or fewer");
    await expect(saveQuestions(admin, ["x".repeat(201)])).rejects.toThrow("200 characters");
  });

  it("live on the app's own address only", () => {
    for (const path of ["/outreach", "/outreach/join/abc", "/outreach/feedback/abc", "/outreach/unsubscribe/abc/one-click"]) expect(isAppPath(path), path).toBe(true);
    expect(hostingAddressSite("cag.replit.app", "/outreach/join/abc", "clarence", "platform.test")).toBeNull();
  });
});

describe("removing a chair", () => {
  it("takes them, their messages and links off the list, and is audited", async () => {
    const admin = await superAdmin();
    const id = await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    await sendOutreach(admin, message("invitation", { picked: [id] }));
    await removeChair(admin, id);
    expect(await loadOutreachChairs()).toEqual([]);
    expect(await platformDb().select().from(schema.outreachTokens)).toEqual([]);
    expect(await platformDb().select().from(schema.outreachMessages)).toEqual([]);
    expect(await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "outreach.chair_removed"))).toHaveLength(1);
  });
});

describe("the add-ons", () => {
  it("start as drawn, once, and seeding again never undoes an edit", async () => {
    const admin = await superAdmin();
    let addOns = await loadAdminAddOns();
    expect(addOns.map((a) => [a.name, a.host, a.promoted, a.audience])).toEqual([
      ["The Authority Desk", "authority-desk.com", true, "joined"],
      ["Premium Leads", "premiumleads.ai", true, "joined"],
      ["Insta Newsletter", "insta-newsletter.com", true, "joined"],
      ["Call Flow Tracker", "callflowtracker.com", true, "joined"],
      // For the suite on a dashboard's landing page: no chair is offered it yet.
      ["Smart Scheduler", "smart-scheduler.ai", false, "joined"],
    ]);
    expect(addOns.map((a) => a.pictureUrl)).toEqual(["/add-ons/the-authority-desk.jpg", "/add-ons/premium-leads.jpg", "/add-ons/insta-newsletter.jpg", null, null]);
    expect(addOns.every((a) => a.logoUrl === null)).toBe(true);
    expect(addOns[0].description).toBe(STARTING_ADD_ONS[0].description);

    await saveAddOn(admin, addOns[1].id, { name: "Premium Leads Pro", description: "New words.", link: "https://premiumleads.ai/pro" }, { removePicture: true });
    await setAddOnPromoted(admin, addOns[2].id, false);
    await ensureStartingAddOns();
    await ensureReferenceData();
    addOns = await loadAdminAddOns();
    expect(addOns).toHaveLength(5);
    expect(addOns[1]).toMatchObject({ name: "Premium Leads Pro", description: "New words.", pictureUrl: null });
    expect(addOns[2].promoted).toBe(false);
  });

  it("take only an https link, and a new one goes at the end, switched on", async () => {
    expect(cleanAddOnLink("https://example.com/x")).toBe("https://example.com/x");
    for (const bad of ["http://example.com", "javascript:alert(1)", "https://user:pw@example.com", "https://localhost", "example.com", ""]) expect(cleanAddOnLink(bad), bad).toBeNull();
    expect(addOnSchema.safeParse({ name: "X", description: "Y", link: "http://x.com" }).success).toBe(false);
    expect(linkHost("https://www.premiumleads.ai/")).toBe("premiumleads.ai");
    expect(pictureAlt("The Authority Desk")).toBe("The Authority Desk website");
    expect(pictureAlt("Premium Leads")).toBe("The Premium Leads website");

    const admin = await superAdmin();
    await saveAddOn(admin, null, { name: "Board Builder", description: "Helps you find board members.", link: "https://boardbuilder.example/" });
    const addOns = await loadAdminAddOns();
    expect(addOns.at(-1)).toMatchObject({ name: "Board Builder", promoted: true, audience: "joined", pictureUrl: null, logoUrl: null });
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "addon.created"));
    expect(audit).toHaveLength(1);
  });

  it("show on a site's Add-ons page by their switch and their audience", async () => {
    expect(addOnShown({ promoted: false, audience: "joined" }, true)).toBe(false);
    expect(addOnShown({ promoted: true, audience: "joined" }, false)).toBe(true);
    expect(addOnShown({ promoted: true, audience: "feedback" }, false)).toBe(false);
    expect(addOnShown({ promoted: true, audience: "feedback" }, true)).toBe(true);

    const admin = await superAdmin();
    const quiet = await makeSite("quiet");
    const talker = await makeSite("talker");
    await makeMember(quiet.id, "chair", "quiet@chairs.test");
    await makeMember(talker.id, "co_chair", "talker@chairs.test");
    const [desk, leads, newsletter] = await loadAdminAddOns();
    await setAddOnPromoted(admin, newsletter.id, false);
    await setAddOnAudience(admin, leads.id, "feedback");
    expect((await addOnsForSite(quiet.id)).map((a) => a.name)).toEqual(["The Authority Desk", "Call Flow Tracker"]);
    expect(await siteGaveFeedback(talker.id)).toBe(false);

    // The co-chair answers the feedback questions: their site sees the feedback-only add-on.
    const id = await addChair(admin, { name: "Tal Talker", email: "talker@chairs.test", city: "", state: "" });
    await platformDb().update(schema.outreachChairs).set({ feedbackAt: new Date(), feedback: [] }).where(eq(schema.outreachChairs.id, id));
    expect(await siteGaveFeedback(talker.id)).toBe(true);
    expect((await addOnsForSite(talker.id)).map((a) => a.name)).toEqual(["The Authority Desk", "Premium Leads", "Call Flow Tracker"]);
    expect((await addOnsForSite(quiet.id)).map((a) => a.name)).toEqual(["The Authority Desk", "Call Flow Tracker"]);
    // Set back to Joined by hand: the page follows.
    await setChairStage(admin, id, "joined", new Date(Date.now() + 1000));
    expect((await addOnsForSite(talker.id)).map((a) => a.name)).not.toContain("Premium Leads");
    expect(desk.name).toBe("The Authority Desk");
  });
});

describe("Ask about this", () => {
  async function siteWithTeam() {
    const site = await makeSite("asker");
    const chair = await makeMember(site.id, "chair", "chair@asker.test");
    const helper = await makeMember(site.id, "assistant", "helper@asker.test", ["addons.view"]);
    const features = await getSiteFeatures(site.id);
    const context = (who: "chair" | "assistant") => {
      const person = who === "chair" ? chair : helper;
      return makeSiteContext(
        {
          userId: person.user.id,
          email: person.user.email,
          name: who === "chair" ? "Cara Chair" : "Hank Helper",
          isSuperAdmin: false,
          memberships: [
            {
              memberId: person.member.id,
              siteId: site.id,
              siteSlug: site.slug,
              siteName: site.name,
              role: who,
              capabilities: who === "assistant" ? ["addons.view"] : null,
            },
          ],
        },
        site,
        features,
      )!;
    };
    return { site, context };
  }

  it("emails the super admin the asker, the site and the add-on, with replies to the asker, and is audited", async () => {
    const { site, context } = await siteWithTeam();
    const [desk] = await loadAdminAddOns();
    expect(await askAboutAddOn(context("chair"), desk.id)).toEqual({ ok: true, message: ASK_SENT });
    const mail = fakeWorld().sent.at(-1)!;
    expect(mail).toMatchObject({ to: "owner@platform.test", from: "noreply@platform.test", replyTo: "chair@asker.test", subject: "Cara Chair asked about The Authority Desk" });
    expect(mail.text).toContain("Email: chair@asker.test");
    expect(mail.text).toContain(`Site: ${site.name}`);
    expect(mail.text).toContain("Address: asker.platform.test");
    expect(mail.text).toContain("Add-on: The Authority Desk, https://authority-desk.com/");
    expect(mail.text).toContain("Role: Chair");
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "addon.asked"));
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ siteId: site.id, targetId: desk.id });
  });

  it("is limited to one a day per add-on per site, and says when an assistant asks", async () => {
    const { context } = await siteWithTeam();
    const [desk, leads] = await loadAdminAddOns();
    const now = new Date("2026-06-01T15:00:00Z");
    await askAboutAddOn(context("chair"), desk.id, now);
    expect(await askAboutAddOn(context("assistant"), desk.id, new Date("2026-06-01T20:00:00Z"))).toEqual({ ok: true, message: ASK_ALREADY });
    expect(fakeWorld().sent).toHaveLength(1);

    expect(await askAboutAddOn(context("assistant"), leads.id, now)).toEqual({ ok: true, message: ASK_SENT });
    expect(fakeWorld().sent.at(-1)?.text).toContain("They are an assistant on this site, not its chair.");
    // The next day in the site's time zone, they may ask again.
    expect(await askAboutAddOn(context("chair"), desk.id, new Date("2026-06-02T15:00:00Z"))).toEqual({ ok: true, message: ASK_SENT });
    expect(fakeWorld().sent).toHaveLength(3);
  });

  it("refuses an add-on the site's page does not list", async () => {
    const admin = await superAdmin();
    const { context } = await siteWithTeam();
    const [desk] = await loadAdminAddOns();
    await setAddOnPromoted(admin, desk.id, false);
    expect(await askAboutAddOn(context("chair"), desk.id)).toEqual({ ok: false, message: ASK_UNAVAILABLE });
    expect(fakeWorld().sent).toEqual([]);
  });
});

describe("only the super admin", () => {
  it("can change the list, send, or edit the add-ons", async () => {
    const admin = await superAdmin();
    const chair = await chairViewer();
    const id = await addChair(admin, { name: "Ann Able", email: "ann@chairs.test", city: "", state: "" });
    const [desk] = await loadAdminAddOns();
    const attempts = [
      () => addChair(chair, { name: "X", email: "x@chairs.test", city: "", state: "" }),
      () => importChairs(chair, { size: 10, text: "x@chairs.test" }),
      () => setChairStage(chair, id, "joined"),
      () => unsubscribeChair(chair, id),
      () => removeChair(chair, id),
      () => saveQuestions(chair, ["Q?"]),
      () => previewSend(chair, message("invitation", { picked: [id] })),
      () => sendOutreach(chair, message("invitation", { picked: [id] })),
      () => sendTestToSelf(chair, message("invitation")),
      () => saveAddOn(chair, desk.id, { name: "Hijacked", description: "x", link: "https://evil.example/" }),
      () => saveAddOn(chair, null, { name: "New", description: "x", link: "https://evil.example/" }),
      () => setAddOnPromoted(chair, desk.id, false),
      () => setAddOnAudience(chair, desk.id, "feedback"),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(NotAllowedError);
    expect(fakeWorld().sent).toEqual([]);
    expect((await loadOutreachChairs()).map((c) => c.email)).toEqual(["ann@chairs.test"]);
    expect((await loadAdminAddOns())[0]).toMatchObject({ name: "The Authority Desk", promoted: true, audience: "joined" });
  });
});

describe("the platform's own tables", () => {
  const TABLES = ["add_ons", "add_on_asks", "outreach_chairs", "outreach_messages", "outreach_tokens", "outreach_settings", "platform_form_hits"];

  /** The database's own refusal, under the query library's wrapping. */
  async function refused(work: Promise<unknown>): Promise<string> {
    try {
      await work;
    } catch (error) {
      const cause = (error as { cause?: { message?: string } }).cause;
      return cause?.message ?? (error as Error).message;
    }
    return "not refused";
  }

  it("cannot be read or written through a site's, an event's or an advisor's door", async () => {
    const site = await makeSite();
    const { sql } = await import("drizzle-orm");
    const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
    for (const table of TABLES) {
      const read = sql.raw(`select * from ${table} limit 1`);
      expect(await refused(siteDb(site.id, (tx) => tx.execute(read))), `${table} through siteDb`).toMatch(/permission denied/);
      expect(await refused(eventDb(site.id, ids[0], (tx) => tx.execute(read))), `${table} through eventDb`).toMatch(/permission denied/);
      expect(await refused(advisorDb(site.id, ids[0], ids[1], (tx) => tx.execute(read))), `${table} through advisorDb`).toMatch(/permission denied/);
    }
    expect(await refused(siteDb(site.id, (tx) => tx.insert(schema.addOns).values({ name: "x", description: "x", link: "https://x.example/" })))).toMatch(/permission denied/);
  });

  it("are granted to no role but their owner, and have no site_id", async () => {
    const { sql } = await import("drizzle-orm");
    const grants = await platformDb().execute(
      sql`select table_name, grantee from information_schema.role_table_grants where table_name in (${sql.join(TABLES.map((t) => sql`${t}`), sql`, `)}) and grantee <> current_user`,
    );
    expect(grants.rows).toEqual([]);
    const columns = await platformDb().execute(
      sql`select table_name from information_schema.columns where column_name = 'site_id' and table_name in (${sql.join(TABLES.map((t) => sql`${t}`), sql`, `)})`,
    );
    expect(columns.rows).toEqual([]);
  });
});
