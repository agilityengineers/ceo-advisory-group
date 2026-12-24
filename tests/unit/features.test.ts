import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { FEATURES, integrationFeatureKey } from "@/features/access/registry";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { FeatureSwitchError, getSiteFeatures, setSiteFeature } from "@/server/features";
import { makeSite, makeUser, resetDatabase, verifyTaGroup } from "./helpers";

describe("feature switches", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
  });

  it("gives a new site exactly the launch defaults in the brief", async () => {
    const site = await makeSite();
    const features = await getSiteFeatures(site.id);
    expect(features.all).toEqual({
      front_page: true,
      meetings: true,
      leads: true,
      chair_page: true,
      speakers: true,
      co_chairs: true,
      events: false,
      event_partners: false,
      speaker_prework: false,
      ai_landing_pages: false,
      trusted_advisors: false,
      onboarding: true,
      more_domains: false,
      domain_pages: false,
      site_names: false,
      // The main site's own switch: off, and it means nothing on a chair's site.
      send_to_chair: false,
      area_links: false,
      "integration:sendgrid": false,
      "integration:cloudflare": false,
      "integration:slack": false,
      "integration:call_flow_tracker": false,
    });
  });

  it("lists the features in the order and wording drawn on the super admin screen", () => {
    expect(FEATURES.map((f) => f.name)).toEqual([
      "Front page and templates",
      "Group meeting pages",
      "Guests & leads",
      "Chair page",
      "Speaker pages",
      "Co-chairs",
      "Events",
      "Event partners and sponsors",
      "Speaker pre-work",
      "AI landing pages",
      "Trusted Advisors page",
      // Not drawn: the owner's additions, after the drawn ones.
      "Get started",
      "More than one domain",
      "Different pages per domain",
      "Group and chair addresses",
    ]);
  });

  it("switches a feature for one site without touching another", async () => {
    const admin = await makeUser("owner@platform.test", { superAdmin: true });
    const one = await makeSite();
    const two = await makeSite();
    await setSiteFeature({ siteId: one.id, featureKey: "events", enabled: true, actorUserId: admin.id });
    expect((await getSiteFeatures(one.id)).isOn("events")).toBe(true);
    expect((await getSiteFeatures(two.id)).isOn("events")).toBe(false);
  });

  it("will not switch off the front page, or switch an unknown feature", async () => {
    const admin = await makeUser(undefined, { superAdmin: true });
    const site = await makeSite();
    await expect(
      setSiteFeature({ siteId: site.id, featureKey: "front_page", enabled: false, actorUserId: admin.id }),
    ).rejects.toThrow(FeatureSwitchError);
    await expect(
      setSiteFeature({ siteId: site.id, featureKey: "made_up", enabled: true, actorUserId: admin.id }),
    ).rejects.toThrow(FeatureSwitchError);
    await expect(
      setSiteFeature({
        siteId: site.id,
        featureKey: integrationFeatureKey("made_up"),
        enabled: true,
        actorUserId: admin.id,
      }),
    ).rejects.toThrow(FeatureSwitchError);
  });

  it("keeps the Trusted Advisors page locked until the group is verified", async () => {
    const admin = await makeUser(undefined, { superAdmin: true });
    const site = await makeSite();
    await expect(
      setSiteFeature({ siteId: site.id, featureKey: "trusted_advisors", enabled: true, actorUserId: admin.id }),
    ).rejects.toThrow(/verified/);

    const group = await verifyTaGroup(site.id, { status: "requested" });
    await expect(
      setSiteFeature({ siteId: site.id, featureKey: "trusted_advisors", enabled: true, actorUserId: admin.id }),
    ).rejects.toThrow(/verified/);
    await platformDb()
      .update(schema.groupVerifications)
      .set({ status: "verified", verifiedAt: new Date() })
      .where(eq(schema.groupVerifications.groupId, group.id));
    await setSiteFeature({ siteId: site.id, featureKey: "trusted_advisors", enabled: true, actorUserId: admin.id });
    expect((await getSiteFeatures(site.id)).isOn("trusted_advisors")).toBe(true);

    // Verification removed: the page is off again whatever the stored switch says.
    await platformDb()
      .update(schema.groupVerifications)
      .set({ status: "requested" })
      .where(eq(schema.groupVerifications.groupId, group.id));
    expect((await getSiteFeatures(site.id)).isOn("trusted_advisors")).toBe(false);
  });

  it("sends email back to the platform address when SendGrid is switched off", async () => {
    const admin = await makeUser(undefined, { superAdmin: true });
    const site = await makeSite();
    const key = integrationFeatureKey("sendgrid");
    await setSiteFeature({ siteId: site.id, featureKey: key, enabled: true, actorUserId: admin.id });
    await platformDb()
      .update(schema.siteEmailSettings)
      .set({ mode: "own_domain", fromAddress: "hello@chair.test" })
      .where(eq(schema.siteEmailSettings.siteId, site.id));

    await setSiteFeature({ siteId: site.id, featureKey: key, enabled: false, actorUserId: admin.id });
    const [settings] = await platformDb()
      .select()
      .from(schema.siteEmailSettings)
      .where(eq(schema.siteEmailSettings.siteId, site.id));
    expect(settings.mode).toBe("platform");
  });

  it("records who switched what", async () => {
    const admin = await makeUser(undefined, { superAdmin: true });
    const site = await makeSite();
    await setSiteFeature({ siteId: site.id, featureKey: "events", enabled: true, actorUserId: admin.id });
    const log = await platformDb().select().from(schema.auditLog);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      siteId: site.id,
      actorUserId: admin.id,
      action: "feature.switched",
      targetId: "events",
      metadata: { enabled: true },
    });
  });
});
