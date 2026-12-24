import "server-only";
import { and, asc, eq } from "drizzle-orm";
import {
  FEATURES,
  findFeature,
  integrationFeatureKey,
  isIntegrationFeatureKey,
  isMainSiteSwitch,
  INTEGRATION_PREFIX,
  MAIN_SITE_SWITCHES,
} from "@/features/access/registry";
import { levelAllowsFeature, type AccountLevel } from "@/features/access/levels";
import { recordAudit } from "@/server/audit";
import { platformDb, schema } from "@/server/db/client";
import { forgetSiteCache } from "@/server/tenancy/sites";

/**
 * The feature switch engine.
 *
 * `getSiteFeatures` answers "is this on for this site?" for every feature
 * and integration. Everything that shows a link, renders a page or accepts
 * a write asks here, so a feature that is off is off everywhere at once.
 *
 * The site's account level is a ceiling over the switches: a feature is
 * on when its switch is on and the level allows it.
 */

export type SiteFeatures = {
  /** True when the feature or integration is switched on for the site. */
  isOn(key: string): boolean;
  /** Trusted Advisor group verified by the super admin. */
  taVerified: boolean;
  all: Record<string, boolean>;
  /** The switches as the super admin set them, before the account level. For the super admin's own table. */
  switched: Record<string, boolean>;
  level: AccountLevel;
};

/** What a site with every switch at its start and nothing held back would answer. For code that builds one by hand. */
export function featuresFrom(switched: Record<string, boolean>, taVerified: boolean, level: AccountLevel = "complimentary"): SiteFeatures {
  const all = Object.fromEntries(Object.entries(switched).map(([key, on]) => [key, on && levelAllowsFeature(level, key)]));
  return { all, switched, taVerified, level, isOn: (key) => all[key] === true };
}

export type IntegrationRecord = typeof schema.integrations.$inferSelect;

export async function listIntegrations(): Promise<IntegrationRecord[]> {
  return platformDb()
    .select()
    .from(schema.integrations)
    .orderBy(asc(schema.integrations.sort), asc(schema.integrations.name));
}

function resolve(
  overrides: Map<string, boolean>,
  integrationKeys: string[],
  taVerified: boolean,
): Record<string, boolean> {
  const all: Record<string, boolean> = {};
  for (const feature of FEATURES) {
    if (feature.startsWith === "always_on") {
      all[feature.key] = true;
      continue;
    }
    let on = overrides.get(feature.key) ?? feature.startsWith === "on";
    if ("needsVerifiedTaGroup" in feature && feature.needsVerifiedTaGroup && !taVerified) on = false;
    all[feature.key] = on;
  }
  // The main site's own switches are off until switched on. They mean nothing on a chair's site.
  for (const feature of MAIN_SITE_SWITCHES) all[feature.key] = overrides.get(feature.key) ?? false;
  // Every integration is off for a new site.
  for (const key of integrationKeys) {
    const featureKey = integrationFeatureKey(key);
    all[featureKey] = overrides.get(featureKey) ?? false;
  }
  return all;
}

export async function getSiteFeatures(siteId: string): Promise<SiteFeatures> {
  const db = platformDb();
  const [rows, catalogue, account, verification] = await Promise.all([
    db.select().from(schema.siteFeatures).where(eq(schema.siteFeatures.siteId, siteId)),
    db.select({ key: schema.integrations.key }).from(schema.integrations),
    db.select({ level: schema.sites.accountLevel }).from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1),
    db
      .select({ status: schema.groupVerifications.status })
      .from(schema.groupVerifications)
      .where(and(eq(schema.groupVerifications.siteId, siteId), eq(schema.groupVerifications.status, "verified")))
      .limit(1),
  ]);
  // The Trusted Advisors page unlocks once one of the site's Trusted Advisor groups is verified.
  const taVerified = verification.length > 0;
  const overrides = new Map(rows.map((r) => [r.featureKey, r.enabled]));
  const switched = resolve(
    overrides,
    catalogue.map((c) => c.key),
    taVerified,
  );
  return featuresFrom(switched, taVerified, account[0]?.level ?? "complimentary");
}

/** Features for many sites at once, for the super admin's table. */
export async function getFeaturesForSites(siteIds: string[]): Promise<Map<string, SiteFeatures>> {
  const result = new Map<string, SiteFeatures>();
  if (siteIds.length === 0) return result;
  const db = platformDb();
  const [rows, catalogue, verifications, accounts] = await Promise.all([
    db.select().from(schema.siteFeatures),
    db.select({ key: schema.integrations.key }).from(schema.integrations),
    db.select({ siteId: schema.groupVerifications.siteId, status: schema.groupVerifications.status }).from(schema.groupVerifications),
    db.select({ id: schema.sites.id, level: schema.sites.accountLevel }).from(schema.sites),
  ]);
  const keys = catalogue.map((c) => c.key);
  for (const siteId of siteIds) {
    const overrides = new Map(
      rows.filter((r) => r.siteId === siteId).map((r) => [r.featureKey, r.enabled]),
    );
    const taVerified = verifications.some((v) => v.siteId === siteId && v.status === "verified");
    result.set(siteId, featuresFrom(resolve(overrides, keys, taVerified), taVerified, accounts.find((a) => a.id === siteId)?.level ?? "complimentary"));
  }
  return result;
}

export class FeatureSwitchError extends Error {}

/**
 * Switches one feature or integration for one site. The caller must
 * already have proved the actor is the super admin.
 */
export async function setSiteFeature(input: {
  siteId: string;
  featureKey: string;
  enabled: boolean;
  actorUserId: string;
}) {
  const { siteId, featureKey, enabled, actorUserId } = input;
  const db = platformDb();

  if (isIntegrationFeatureKey(featureKey)) {
    const integrationKey = featureKey.slice(INTEGRATION_PREFIX.length);
    const found = await db
      .select({ key: schema.integrations.key })
      .from(schema.integrations)
      .where(eq(schema.integrations.key, integrationKey))
      .limit(1);
    if (!found[0]) throw new FeatureSwitchError("That integration does not exist.");
  } else {
    const feature = findFeature(featureKey);
    if (!feature) throw new FeatureSwitchError("That feature does not exist.");
    if (feature.startsWith === "always_on") {
      throw new FeatureSwitchError(`${feature.name} is always on.`);
    }
    if (isMainSiteSwitch(featureKey)) {
      const site = await db.select({ kind: schema.sites.kind }).from(schema.sites).where(eq(schema.sites.id, siteId)).limit(1);
      if (site[0]?.kind !== "main") throw new FeatureSwitchError(`${feature.name} belongs to the main site only.`);
    }
    if (feature.needsVerifiedTaGroup && enabled) {
      const verification = await db
        .select({ status: schema.groupVerifications.status })
        .from(schema.groupVerifications)
        .where(and(eq(schema.groupVerifications.siteId, siteId), eq(schema.groupVerifications.status, "verified")))
        .limit(1);
      if (verification.length === 0) {
        throw new FeatureSwitchError(
          "Mark the Trusted Advisor group verified before turning this page on.",
        );
      }
    }
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(schema.siteFeatures)
      .values({ siteId, featureKey, enabled, updatedByUserId: actorUserId })
      .onConflictDoUpdate({
        target: [schema.siteFeatures.siteId, schema.siteFeatures.featureKey],
        set: { enabled, updatedByUserId: actorUserId, updatedAt: new Date() },
      });

    // Switched off while connected: stop using the connection at once.
    // Email goes back to the platform address.
    if (!enabled && featureKey === integrationFeatureKey("sendgrid")) {
      await tx
        .update(schema.siteEmailSettings)
        .set({ mode: "platform", updatedAt: new Date() })
        .where(
          and(
            eq(schema.siteEmailSettings.siteId, siteId),
            eq(schema.siteEmailSettings.mode, "own_domain"),
          ),
        );
    }

    await recordAudit(
      {
        siteId,
        actorUserId,
        action: "feature.switched",
        targetType: "feature",
        targetId: featureKey,
        metadata: { enabled },
      },
      tx,
    );
  });
  forgetSiteCache();
}
