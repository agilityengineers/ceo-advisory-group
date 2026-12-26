import { desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { integrationFeatureKey } from "@/features/access/registry";
import { profileSchema, saveProfile } from "@/features/settings/profile";
import { PLATFORM, platformCredit } from "@/features/platform/identity";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import {
  checkSendingDomain,
  EmailSettingsError,
  loadEmailSettings,
  resolveSiteSender,
  saveEmailSettings,
} from "@/server/email-settings";
import { resetEnvCache } from "@/server/env";
import { setSiteFeature } from "@/server/features";
import { connectIntegration, disconnectIntegration } from "@/server/integrations";
import { sendEmail, sendSiteEmail } from "@/server/services/email";
import { fakeAddDns, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

const SENDGRID_KEY = "SG.chair-own-key-for-tests-K3y9";
const SENDGRID = integrationFeatureKey("sendgrid");
const CLOUDFLARE = integrationFeatureKey("cloudflare");

async function chairSite(name = { firstName: "Jane", lastName: "Doe" }) {
  const site = await makeSite();
  const { user, member } = await makeMember(site.id, "chair", "jane@platform.test");
  await saveProfile({
    siteId: site.id,
    memberId: member.id,
    values: profileSchema.parse({
      title: "", company: "", phone: "", publicEmail: "", cityState: "", linkedinUrl: "", bookingUrl: "", shortBio: "",
      ...name,
    }),
    actorUserId: user.id,
  });
  return { site, user };
}

const guestMail = (siteId: string) =>
  sendSiteEmail({ siteId, kind: "guest_confirmation", to: "guest@example.com", sender: "invite", subject: "You are on the list", text: "See you there." });

async function lastLogged() {
  const [row] = await platformDb().select().from(schema.emailLog).orderBy(desc(schema.emailLog.id)).limit(1);
  return row;
}

/** Puts the three records SendGrid asked for into the pretend public DNS. */
async function addSendgridRecords(siteId: string) {
  const [settings] = await platformDb().select().from(schema.siteEmailSettings).where(eq(schema.siteEmailSettings.siteId, siteId));
  for (const record of settings.records) fakeAddDns({ type: record.type, name: record.name, content: record.value });
}

describe("a site's email", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
  });

  it("goes out from the platform address in the chair's name, with replies to where the chair chose", async () => {
    const { site, user } = await chairSite();
    await saveEmailSettings({ siteId: site.id, mode: "platform", fromName: "", fromAddress: "", replyTo: "Jane@Her-Mail.com", actorUserId: user.id });

    expect(await resolveSiteSender(site.id, "invite")).toEqual({
      fromEmail: "invitation@platform.test",
      fromName: "Jane Doe",
      replyTo: "jane@her-mail.com",
      chairKey: null,
    });
    await guestMail(site.id);
    expect(await lastLogged()).toMatchObject({
      siteId: site.id,
      fromEmail: "invitation@platform.test",
      fromName: "Jane Doe",
      replyTo: "jane@her-mail.com",
      toEmail: "guest@example.com",
    });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ via: "platform", keyLast4: null });

    // The preview on the screen is the same truth.
    expect(await loadEmailSettings(site.id)).toMatchObject({
      mode: "platform",
      sender: { name: "Jane Doe", address: "invitation@platform.test" },
      chairName: "Jane Doe",
      sendgridOn: false,
    });
  });

  it("falls back to the site's name until the chair has filled in theirs", async () => {
    const site = await makeSite();
    await makeMember(site.id, "chair");
    expect((await resolveSiteSender(site.id, "noreply")).fromName).toBe(site.name);
    expect((await resolveSiteSender(site.id, "noreply")).fromEmail).toBe("noreply@platform.test");
  });

  it("refuses 'my own domain' unless SendGrid is switched on and connected", async () => {
    const { site, user } = await chairSite();
    const own = () =>
      saveEmailSettings({ siteId: site.id, mode: "own_domain", fromName: "", fromAddress: "hello@janedoe.test", replyTo: "", actorUserId: user.id });

    await expect(own()).rejects.toThrow("not switched on for your site");
    await switchOn(site.id, SENDGRID);
    await expect(own()).rejects.toThrow("Connect SendGrid under Integrations first");
    const [settings] = await platformDb().select().from(schema.siteEmailSettings);
    expect(settings.mode).toBe("platform");
    expect(fakeWorld().calls).toEqual([]);
  });

  it("keeps sending from the platform address until SendGrid has confirmed the chair's domain", async () => {
    const { site, user } = await chairSite();
    await switchOn(site.id, SENDGRID);
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });

    const saved = await saveEmailSettings({
      siteId: site.id,
      mode: "own_domain",
      fromName: "Jane at Northside",
      fromAddress: "Hello@JaneDoe.test",
      replyTo: "",
      actorUserId: user.id,
    });
    expect(saved).toMatchObject({
      mode: "own_domain",
      fromAddress: "hello@janedoe.test",
      sendingDomain: "janedoe.test",
      sendingDomainStatus: "waiting",
      sender: { name: "Jane Doe", address: "invitation@platform.test" },
    });
    expect(saved.records).toHaveLength(3);
    expect(saved.records.every((r) => r.type === "CNAME" && r.status === "waiting")).toBe(true);

    // Chosen, connected, but not confirmed: still the platform address and the platform's key.
    await guestMail(site.id);
    expect(await lastLogged()).toMatchObject({ fromEmail: "invitation@platform.test", fromName: "Jane Doe" });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ via: "platform" });

    // Checking again without the records changes nothing.
    expect((await checkSendingDomain({ siteId: site.id, actorUserId: user.id })).sendingDomainStatus).toBe("waiting");

    await addSendgridRecords(site.id);
    const checked = await checkSendingDomain({ siteId: site.id, actorUserId: user.id });
    expect(checked).toMatchObject({
      sendingDomainStatus: "verified",
      sender: { name: "Jane at Northside", address: "hello@janedoe.test" },
    });

    await guestMail(site.id);
    expect(await lastLogged()).toMatchObject({ fromEmail: "hello@janedoe.test", fromName: "Jane at Northside", status: "sent" });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ via: "chair", keyLast4: "K3y9", from: "hello@janedoe.test" });
  });

  it("returns to the platform address, and stops using the stored key, when SendGrid is switched off", async () => {
    const admin = await makeUser("owner@platform.test", { superAdmin: true });
    const { site, user } = await chairSite();
    await setSiteFeature({ siteId: site.id, featureKey: SENDGRID, enabled: true, actorUserId: admin.id });
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });
    await saveEmailSettings({ siteId: site.id, mode: "own_domain", fromName: "", fromAddress: "hello@janedoe.test", replyTo: "", actorUserId: user.id });
    await addSendgridRecords(site.id);
    await checkSendingDomain({ siteId: site.id, actorUserId: user.id });
    await guestMail(site.id);
    expect(fakeWorld().sent.at(-1)).toMatchObject({ via: "chair" });

    await setSiteFeature({ siteId: site.id, featureKey: SENDGRID, enabled: false, actorUserId: admin.id });
    const callsBefore = fakeWorld().calls.length;
    await guestMail(site.id);
    expect(await lastLogged()).toMatchObject({ fromEmail: "invitation@platform.test", fromName: "Jane Doe" });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ via: "platform", keyLast4: null });
    // The chair's SendGrid account was not touched at all.
    expect(fakeWorld().calls.slice(callsBefore)).toEqual([]);
    expect(await loadEmailSettings(site.id)).toMatchObject({ mode: "platform", sendgridOn: false, sendgridConnected: false });

    // Even with the stored choice forced back, a switched-off key stays unused.
    await platformDb().update(schema.siteEmailSettings).set({ mode: "own_domain" }).where(eq(schema.siteEmailSettings.siteId, site.id));
    expect((await resolveSiteSender(site.id, "invite")).chairKey).toBeNull();
    await expect(checkSendingDomain({ siteId: site.id, actorUserId: user.id })).rejects.toThrow(EmailSettingsError);
  });

  it("returns to the platform address when the chair disconnects SendGrid", async () => {
    const { site, user } = await chairSite();
    await switchOn(site.id, SENDGRID);
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });
    await saveEmailSettings({ siteId: site.id, mode: "own_domain", fromName: "", fromAddress: "hello@janedoe.test", replyTo: "", actorUserId: user.id });
    await addSendgridRecords(site.id);
    await checkSendingDomain({ siteId: site.id, actorUserId: user.id });

    await disconnectIntegration({ siteId: site.id, integrationKey: "sendgrid", actorUserId: user.id });
    expect(await resolveSiteSender(site.id, "invite")).toMatchObject({ fromEmail: "invitation@platform.test", chairKey: null });
    expect(await loadEmailSettings(site.id)).toMatchObject({ mode: "platform", sendingDomainStatus: "none", sendgridConnected: false });
  });

  it("adds SendGrid's records through the chair's Cloudflare when that is connected", async () => {
    const { site, user } = await chairSite();
    await switchOn(site.id, SENDGRID);
    await switchOn(site.id, CLOUDFLARE);
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });
    await connectIntegration({ siteId: site.id, integrationKey: "cloudflare", secret: "cf-token-for-tests-a1B2", actorUserId: user.id });

    const saved = await saveEmailSettings({ siteId: site.id, mode: "own_domain", fromName: "", fromAddress: "hello@janedoe.test", replyTo: "", actorUserId: user.id });
    expect(saved.sendingDomainStatus).toBe("verified");
    expect(fakeWorld().dns.map((r) => r.name).sort()).toEqual(
      expect.arrayContaining(["s1._domainkey.janedoe.test", "s2._domainkey.janedoe.test"]),
    );
    expect(fakeWorld().dns).toHaveLength(3);
  });

  it("checks the addresses it is given", async () => {
    const { site, user } = await chairSite();
    const base = { siteId: site.id, mode: "platform" as const, fromName: "", fromAddress: "", actorUserId: user.id };
    await expect(saveEmailSettings({ ...base, replyTo: "not an address" })).rejects.toMatchObject({ field: "replyTo" });
    await switchOn(site.id, SENDGRID);
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });
    await expect(
      saveEmailSettings({ ...base, mode: "own_domain", fromAddress: "hello@", replyTo: "" }),
    ).rejects.toMatchObject({ field: "fromAddress" });
  });

  it("sends a reply to the chair's public address when no reply address was chosen, and to the platform's team when there is none", async () => {
    const site = await makeSite();
    const { user, member } = await makeMember(site.id, "chair", "jane@platform.test");
    const profile = { title: "", company: "", phone: "", cityState: "", linkedinUrl: "", bookingUrl: "", shortBio: "", firstName: "Jane", lastName: "Doe" };

    // Nobody to answer, and no team address: the header is left out rather than made up.
    await saveProfile({ siteId: site.id, memberId: member.id, values: profileSchema.parse({ ...profile, publicEmail: "" }), actorUserId: user.id });
    expect((await resolveSiteSender(site.id, "noreply")).replyTo).toBeUndefined();

    process.env.PLATFORM_CONTACT_EMAIL = "support@platform.test";
    resetEnvCache();
    try {
      expect((await resolveSiteSender(site.id, "noreply")).replyTo).toBe("support@platform.test");

      await saveProfile({ siteId: site.id, memberId: member.id, values: profileSchema.parse({ ...profile, publicEmail: "jane@her-firm.com" }), actorUserId: user.id });
      expect((await resolveSiteSender(site.id, "invite")).replyTo).toBe("jane@her-firm.com");
      await guestMail(site.id);
      expect(await lastLogged()).toMatchObject({ fromEmail: "invitation@platform.test", replyTo: "jane@her-firm.com" });

      // What the chair chose always comes first.
      await saveEmailSettings({ siteId: site.id, mode: "platform", fromName: "", fromAddress: "", replyTo: "office@her-firm.com", actorUserId: user.id });
      expect((await resolveSiteSender(site.id, "invite")).replyTo).toBe("office@her-firm.com");
    } finally {
      delete process.env.PLATFORM_CONTACT_EMAIL;
      resetEnvCache();
    }
  });

  it("gives a site's email the site's name and address, and never the platform's", async () => {
    const { site } = await chairSite();
    await sendSiteEmail({
      siteId: site.id,
      kind: "team_invitation",
      to: "guest@example.com",
      sender: "invite",
      subject: "You are invited",
      text: ["Hello <b>Ann</b>,", "", "Use this link to set your own password and sign in:", "https://app.platform.test/invite/abc", "", "The link works for 30 days."].join("\n"),
      button: "Set your password",
    });
    const html = fakeWorld().sent.at(-1)?.html ?? "";
    expect(html).toContain(site.name);
    expect(html).toContain(`${site.slug}.platform.test`);
    expect(html).not.toContain(PLATFORM.name);
    // What somebody typed is printed, never read as HTML.
    expect(html).toContain("Hello &lt;b&gt;Ann&lt;/b&gt;,");
    expect(html).toContain('<a href="https://app.platform.test/invite/abc" style="display:inline-block');
    expect(html).toContain(">Set your password</a>");
  });

  it("gives platform email the platform's name, mark and credit, and a plain note no HTML part at all", async () => {
    await sendEmail({ kind: "domain_live", to: "chair@example.com", sender: "noreply", subject: "Your domain is live", text: "Your domain is live.\n\nhttps://example.com" });
    const html = fakeWorld().sent.at(-1)?.html ?? "";
    expect(html).toContain(PLATFORM.name);
    expect(html).toContain(`https://app.platform.test${PLATFORM.logo}`);
    expect(html).toContain(platformCredit(new Date().getFullYear()));
    // With no button named, an address is a plain link.
    expect(html).toContain('<a href="https://example.com" style="color:');
    expect(html).not.toContain("display:inline-block");

    await sendEmail({ kind: "outreach_invitation", to: "chair@example.com", sender: "chairInvite", fromName: "Olive Owner", subject: "A note", text: "Hi Cal", plain: true });
    expect(fakeWorld().sent.at(-1)).toMatchObject({ text: "Hi Cal", html: undefined });
  });

  it("leaves platform email, such as a chair's invitation, on the platform's own address", async () => {
    const { site } = await chairSite();
    await sendEmail({ siteId: site.id, kind: "chair_invitation", to: "new@example.com", sender: "chairInvite", fromName: "Owner", subject: "Hello", text: "Hi" });
    expect(await lastLogged()).toMatchObject({ fromEmail: "invitation@platform.test", fromName: "Owner" });
  });
});
