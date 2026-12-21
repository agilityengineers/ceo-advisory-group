import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { integrationFeatureKey } from "@/features/access/registry";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures, setSiteFeature } from "@/server/features";
import {
  connectIntegration,
  disconnectIntegration,
  getIntegrationSecret,
  IntegrationError,
  loadIntegrations,
} from "@/server/integrations";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

const SENDGRID_KEY = "SG.live-looking-key-for-tests-7Q4z";
const CLOUDFLARE_TOKEN = "cf-token-for-tests-a1B2";

async function view(siteId: string) {
  return loadIntegrations(siteId, await getSiteFeatures(siteId));
}

describe("integrations", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
  });

  it("shows one entry per service, all Not available for a new site", async () => {
    const site = await makeSite();
    expect(await view(site.id)).toMatchObject([
      { key: "sendgrid", name: "SendGrid", state: "not_available", lastFour: null },
      { key: "cloudflare", name: "Cloudflare", state: "not_available", lastFour: null },
      { key: "slack", name: "Slack", state: "not_available", lastFour: null },
      { key: "call_flow_tracker", name: "Call Flow Tracker", state: "not_available", isAddon: true },
    ]);
  });

  it("cannot be connected while its switch is off, and the service is never asked", async () => {
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    await expect(
      connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id }),
    ).rejects.toThrow(IntegrationError);
    expect(await platformDb().select().from(schema.siteIntegrations)).toEqual([]);
    expect(fakeWorld().calls).toEqual([]);
  });

  it("tests a key before saving it, and says plainly when the test fails", async () => {
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    await switchOn(site.id, integrationFeatureKey("sendgrid"));
    await switchOn(site.id, integrationFeatureKey("cloudflare"));
    const connect = (integrationKey: string, secret: string) =>
      connectIntegration({ siteId: site.id, integrationKey, secret, actorUserId: user.id });

    await expect(connect("sendgrid", "SG.this-key-is-invalid-0000")).rejects.toThrow("SendGrid did not accept that key");
    await expect(connect("sendgrid", "SG.this-key-is-nosend-0000")).rejects.toThrow("not allowed to send email");
    await expect(connect("cloudflare", "cf-invalid-token-0000")).rejects.toThrow("Cloudflare did not accept that token");
    await expect(connect("cloudflare", "cf-nodns-token-0000")).rejects.toThrow("cannot read your domain's records");
    await expect(connect("cloudflare", "cf-nozone-token-0000")).rejects.toThrow("cannot see any of your domains");
    await expect(connect("sendgrid", "")).rejects.toThrow(IntegrationError);
    expect(await platformDb().select().from(schema.siteIntegrations)).toEqual([]);
    expect((await view(site.id)).map((i) => i.state)).toEqual(["not_connected", "not_connected", "not_available", "not_available"]);

    await connect("sendgrid", SENDGRID_KEY);
    expect((await view(site.id))[0]).toMatchObject({ state: "connected", lastFour: "7Q4z" });
  });

  it("stores the key encrypted and never hands it back", async () => {
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    await switchOn(site.id, integrationFeatureKey("sendgrid"));
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: `  ${SENDGRID_KEY}  `, actorUserId: user.id });

    const [stored] = await platformDb().select().from(schema.siteIntegrations);
    expect(stored.secretCiphertext).toMatch(/^v1\./);
    expect(stored.secretCiphertext).not.toContain(SENDGRID_KEY);
    expect(stored.secretLast4).toBe("7Q4z");
    expect(stored.connectedByUserId).toBe(user.id);

    // Nothing a page can receive, and nothing written down, holds the key.
    const shown = JSON.stringify(await view(site.id));
    expect(shown).not.toContain(SENDGRID_KEY);
    expect(shown).not.toContain(stored.secretCiphertext);
    const log = await platformDb().select().from(schema.auditLog);
    expect(JSON.stringify(log)).not.toContain(SENDGRID_KEY);
    expect(JSON.stringify(fakeWorld().calls)).not.toContain(SENDGRID_KEY);

    // Only server code that is about to call the service can read it back.
    expect(await getIntegrationSecret(site.id, "sendgrid")).toBe(SENDGRID_KEY);
  });

  it("records who connected, replaced and disconnected a key", async () => {
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    await switchOn(site.id, integrationFeatureKey("cloudflare"));
    const base = { siteId: site.id, integrationKey: "cloudflare", actorUserId: user.id };
    await connectIntegration({ ...base, secret: CLOUDFLARE_TOKEN });
    await connectIntegration({ ...base, secret: "cf-second-token-z9Y8" });
    await disconnectIntegration(base);

    const log = await platformDb().select().from(schema.auditLog).orderBy(schema.auditLog.id);
    expect(log.map((entry) => [entry.action, entry.actorUserId, entry.targetId, entry.metadata])).toEqual([
      ["integration.connected", user.id, "cloudflare", { lastFour: "a1B2" }],
      ["integration.key_replaced", user.id, "cloudflare", { lastFour: "z9Y8" }],
      ["integration.disconnected", user.id, "cloudflare", { lastFour: "z9Y8" }],
    ]);
    expect(await platformDb().select().from(schema.siteIntegrations)).toEqual([]);
    expect(await getIntegrationSecret(site.id, "cloudflare")).toBeNull();
  });

  it("stops using a stored key the moment the switch goes off", async () => {
    const admin = await makeUser("owner@platform.test", { superAdmin: true });
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    const featureKey = integrationFeatureKey("sendgrid");
    await setSiteFeature({ siteId: site.id, featureKey, enabled: true, actorUserId: admin.id });
    await connectIntegration({ siteId: site.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });

    await setSiteFeature({ siteId: site.id, featureKey, enabled: false, actorUserId: admin.id });
    expect(await getIntegrationSecret(site.id, "sendgrid")).toBeNull();
    expect((await view(site.id))[0]).toMatchObject({ state: "not_available", lastFour: null, connectedAt: null });

    // Switched back on, the connection is there again without re-entering the key.
    await setSiteFeature({ siteId: site.id, featureKey, enabled: true, actorUserId: admin.id });
    expect((await view(site.id))[0]).toMatchObject({ state: "connected", lastFour: "7Q4z" });
  });

  it("keeps one site's connection away from another", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const { user } = await makeMember(alpha.id, "chair");
    await switchOn(alpha.id, integrationFeatureKey("sendgrid"));
    await switchOn(bravo.id, integrationFeatureKey("sendgrid"));
    await connectIntegration({ siteId: alpha.id, integrationKey: "sendgrid", secret: SENDGRID_KEY, actorUserId: user.id });
    expect((await view(bravo.id))[0].state).toBe("not_connected");
    expect(await getIntegrationSecret(bravo.id, "sendgrid")).toBeNull();
    // Disconnecting on bravo does not reach alpha's key.
    await disconnectIntegration({ siteId: bravo.id, integrationKey: "sendgrid", actorUserId: user.id });
    expect(await getIntegrationSecret(alpha.id, "sendgrid")).toBe(SENDGRID_KEY);
  });

  it("shows Call Flow Tracker as Coming soon when switched on, and never connects it", async () => {
    const site = await makeSite();
    const { user } = await makeMember(site.id, "chair");
    await switchOn(site.id, integrationFeatureKey("call_flow_tracker"));
    expect((await view(site.id))[3]).toMatchObject({ key: "call_flow_tracker", state: "coming_soon" });
    await expect(
      connectIntegration({ siteId: site.id, integrationKey: "call_flow_tracker", secret: "any-key-at-all-1234", actorUserId: user.id }),
    ).rejects.toThrow("cannot be connected yet");
    await expect(
      connectIntegration({ siteId: site.id, integrationKey: "made_up", secret: "any-key-at-all-1234", actorUserId: user.id }),
    ).rejects.toThrow(IntegrationError);
    const stored = await platformDb().select().from(schema.siteIntegrations).where(eq(schema.siteIntegrations.siteId, site.id));
    expect(stored).toEqual([]);
  });
});
