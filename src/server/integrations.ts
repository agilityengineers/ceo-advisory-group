import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { integrationFeatureKey } from "@/features/access/registry";
import { recordAudit } from "@/server/audit";
import { decryptSecret, encryptSecret, lastFour } from "@/server/crypto";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { ChairServiceError, KEY_TESTS } from "@/server/services/chair-services";

/**
 * A site's connections to outside services.
 *
 * The super admin's switch comes first: with it off, a service cannot be
 * connected, and a key that was saved earlier is not used. Keys are tested
 * against the service before they are saved, stored encrypted, and never
 * returned: every view of a connection carries the last four characters
 * and nothing more.
 */

export type IntegrationState = "not_available" | "coming_soon" | "not_connected" | "connected";

/** What a screen may know about one integration. Holds no key. */
export type IntegrationView = {
  key: string;
  name: string;
  description: string;
  credentialLabel: string | null;
  credentialHelp: string | null;
  isAddon: boolean;
  state: IntegrationState;
  lastFour: string | null;
  connectedAt: Date | null;
};

export class IntegrationError extends Error {}

export async function loadIntegrations(siteId: string, features: SiteFeatures): Promise<IntegrationView[]> {
  const { catalogue, connections } = await siteDb(siteId, async (tx) => ({
    catalogue: await tx
      .select()
      .from(schema.integrations)
      .orderBy(asc(schema.integrations.sort), asc(schema.integrations.name)),
    connections: await tx
      .select({
        integrationKey: schema.siteIntegrations.integrationKey,
        secretLast4: schema.siteIntegrations.secretLast4,
        connectedAt: schema.siteIntegrations.connectedAt,
      })
      .from(schema.siteIntegrations),
  }));

  return catalogue.map((integration) => {
    const on = features.isOn(integrationFeatureKey(integration.key));
    const connection = connections.find((c) => c.integrationKey === integration.key);
    let state: IntegrationState;
    if (!on) state = "not_available";
    else if (integration.availability === "coming_soon") state = "coming_soon";
    else state = connection ? "connected" : "not_connected";
    const connected = state === "connected" && connection;
    return {
      key: integration.key,
      name: integration.name,
      description: integration.chairDescription,
      credentialLabel: integration.credentialLabel,
      credentialHelp: integration.credentialHelp,
      isAddon: integration.isAddon,
      state,
      lastFour: connected ? connection.secretLast4 : null,
      connectedAt: connected ? connection.connectedAt : null,
    };
  });
}

/**
 * Tests a key against its service and, if it works, stores it encrypted.
 * Refuses when the integration is not switched on for the site.
 */
export async function connectIntegration(input: {
  siteId: string;
  integrationKey: string;
  secret: string;
  actorUserId: string;
}): Promise<void> {
  const { siteId, integrationKey, actorUserId } = input;
  const secret = input.secret.trim();

  const features = await getSiteFeatures(siteId);
  if (!features.isOn(integrationFeatureKey(integrationKey))) {
    throw new IntegrationError("That service is not switched on for your site.");
  }
  const [integration] = await siteDb(siteId, (tx) =>
    tx.select().from(schema.integrations).where(eq(schema.integrations.key, integrationKey)).limit(1),
  );
  const test = KEY_TESTS[integrationKey];
  if (!integration || integration.availability !== "available" || !test) {
    throw new IntegrationError("That service cannot be connected yet.");
  }
  if (secret.length < 8 || secret.length > 500) {
    throw new IntegrationError(`Paste your ${integration.credentialLabel ?? "key"}.`);
  }

  let result;
  try {
    result = await test(secret);
  } catch (error) {
    if (error instanceof ChairServiceError) throw new IntegrationError(error.message);
    throw error;
  }
  if (!result.ok) throw new IntegrationError(result.message);

  await storeIntegrationSecret({ siteId, integrationKey, secret, actorUserId });
}

/**
 * Stores a key that has already been tested, encrypted, with who connected
 * it and when. `meta` holds what the service said about the connection that
 * is not secret, such as a channel's name. For server code only, after its
 * own checks: the switch, the caller's access and the test.
 */
export async function storeIntegrationSecret(input: {
  siteId: string;
  integrationKey: string;
  secret: string;
  meta?: Record<string, unknown>;
  actorUserId: string;
}): Promise<void> {
  const { siteId, integrationKey, secret, actorUserId } = input;
  await siteDb(siteId, async (tx) => {
    const existing = await tx
      .select({ integrationKey: schema.siteIntegrations.integrationKey })
      .from(schema.siteIntegrations)
      .where(eq(schema.siteIntegrations.integrationKey, integrationKey))
      .limit(1);
    const values = {
      siteId,
      integrationKey,
      secretCiphertext: encryptSecret(secret),
      secretLast4: lastFour(secret),
      ...(input.meta ? { meta: input.meta } : {}),
      connectedByUserId: actorUserId,
      connectedAt: new Date(),
    };
    await tx
      .insert(schema.siteIntegrations)
      .values(values)
      .onConflictDoUpdate({
        target: [schema.siteIntegrations.siteId, schema.siteIntegrations.integrationKey],
        set: values,
      });

    // A different SendGrid key may be a different account: the sending
    // domain must prove itself again before it is used.
    if (integrationKey === "sendgrid" && existing[0]) {
      await tx
        .update(schema.siteEmailSettings)
        .set({ sendgridDomainId: null, sendingDomainStatus: "none", records: [], updatedAt: new Date() })
        .where(eq(schema.siteEmailSettings.siteId, siteId));
    }
    await recordAudit(
      {
        siteId,
        actorUserId,
        action: existing[0] ? "integration.key_replaced" : "integration.connected",
        targetType: "integration",
        targetId: integrationKey,
        metadata: { lastFour: lastFour(secret) },
      },
      tx,
    );
  });
}

/** Forgets a site's key for one service. Allowed whether or not the switch is on. */
export async function disconnectIntegration(input: {
  siteId: string;
  integrationKey: string;
  actorUserId: string;
}): Promise<void> {
  const { siteId, integrationKey, actorUserId } = input;
  await siteDb(siteId, async (tx) => {
    const removed = await tx
      .delete(schema.siteIntegrations)
      .where(eq(schema.siteIntegrations.integrationKey, integrationKey))
      .returning({ secretLast4: schema.siteIntegrations.secretLast4 });
    if (!removed[0]) return;

    // Without the key, email goes back to the platform address at once.
    if (integrationKey === "sendgrid") {
      await tx
        .update(schema.siteEmailSettings)
        .set({ mode: "platform", sendgridDomainId: null, sendingDomainStatus: "none", records: [], updatedAt: new Date() })
        .where(eq(schema.siteEmailSettings.siteId, siteId));
    }
    await recordAudit(
      {
        siteId,
        actorUserId,
        action: "integration.disconnected",
        targetType: "integration",
        targetId: integrationKey,
        metadata: { lastFour: removed[0].secretLast4 },
      },
      tx,
    );
  });
}

/**
 * The key itself, for server code that is about to call the service.
 * Null when the integration is switched off for the site or not connected:
 * a switched-off key is never used. Never pass the result to a page.
 */
export async function getIntegrationSecret(siteId: string, integrationKey: string): Promise<string | null> {
  const features = await getSiteFeatures(siteId);
  if (!features.isOn(integrationFeatureKey(integrationKey))) return null;
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ secretCiphertext: schema.siteIntegrations.secretCiphertext })
      .from(schema.siteIntegrations)
      .where(
        and(
          eq(schema.siteIntegrations.siteId, siteId),
          eq(schema.siteIntegrations.integrationKey, integrationKey),
        ),
      )
      .limit(1),
  );
  return rows[0] ? decryptSecret(rows[0].secretCiphertext) : null;
}
