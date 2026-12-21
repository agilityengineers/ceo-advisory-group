import "server-only";
import { eq } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import { schema, siteDb } from "@/server/db/client";
import { aiWriter } from "@/server/services/ai-writers";
import { PROVIDER_INFO, PROVIDERS, type Provider } from "./rules";

/**
 * The chair's own AI keys for landing pages.
 *
 * A key is tested against its service before it is saved, stored
 * encrypted for this site only, and never shown again: the screens are
 * told "connected" or "not connected" and nothing more, not even the last
 * four characters. Only a chair, a co-chair, the super admin or an
 * assistant with Full access may connect or remove one, whatever screens
 * another assistant has been given, and every connect and remove is recorded.
 */

export class LandingKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LandingKeyError";
  }
}

/** Who is asking, as far as keys are concerned. */
export type KeyActor = Pick<SiteContext, "site" | "viewer" | "actsAsChair" | "can">;

function mayManageKeys(context: KeyActor) {
  if (!context.can("landing_pages.edit")) throw new LandingKeyError("Landing pages are not switched on for your site.");
  if (!context.actsAsChair) throw new LandingKeyError("Only a chair can connect or remove a key.");
}

/** Which services the site has a key for. Holds no key. */
export async function loadAiConnections(siteId: string): Promise<Record<Provider, boolean>> {
  const rows = await siteDb(siteId, (tx) => tx.select({ provider: schema.landingAiKeys.provider }).from(schema.landingAiKeys));
  const connected = new Set(rows.map((row) => row.provider));
  return { anthropic: connected.has("anthropic"), openai: connected.has("openai") };
}

/** "Connect": tests the key against the service and, if it works, stores it encrypted. */
export async function connectAiKey(context: KeyActor, provider: Provider, secret: string): Promise<void> {
  mayManageKeys(context);
  if (!PROVIDERS.includes(provider)) throw new LandingKeyError("Choose Claude or ChatGPT.");
  const key = secret.trim();
  if (key.length < 20 || key.length > 500 || /\s/.test(key)) throw new LandingKeyError(`Paste your ${PROVIDER_INFO[provider].keyLabel}.`);

  const tested = await aiWriter(provider, key).test();
  if (!tested.ok) throw new LandingKeyError(tested.message);

  const siteId = context.site.id;
  const actorUserId = context.viewer.userId;
  await siteDb(siteId, async (tx) => {
    const existing = await tx
      .select({ provider: schema.landingAiKeys.provider })
      .from(schema.landingAiKeys)
      .where(eq(schema.landingAiKeys.provider, provider))
      .limit(1);
    const values = { siteId, provider, secretCiphertext: encryptSecret(key), connectedByUserId: actorUserId, connectedAt: new Date() };
    await tx
      .insert(schema.landingAiKeys)
      .values(values)
      .onConflictDoUpdate({ target: [schema.landingAiKeys.siteId, schema.landingAiKeys.provider], set: values });
    // The key itself, and any part of it, stays out of the record.
    await recordAudit(
      { siteId, actorUserId, action: existing[0] ? "landing.ai_key_replaced" : "landing.ai_key_connected", targetType: "ai_key", targetId: provider },
      tx,
    );
  });
}

/** "Remove key": forgets the key. Published pages stay up; new drafts need a key again. */
export async function removeAiKey(context: KeyActor, provider: Provider): Promise<void> {
  mayManageKeys(context);
  const siteId = context.site.id;
  await siteDb(siteId, async (tx) => {
    const removed = await tx
      .delete(schema.landingAiKeys)
      .where(eq(schema.landingAiKeys.provider, provider))
      .returning({ provider: schema.landingAiKeys.provider });
    if (!removed[0]) return;
    await recordAudit({ siteId, actorUserId: context.viewer.userId, action: "landing.ai_key_removed", targetType: "ai_key", targetId: provider }, tx);
  });
}

/**
 * The key itself, for the server code about to call the service, or null
 * when none is connected. Never pass the result to a page or a log.
 */
export async function aiKeyFor(siteId: string, provider: Provider): Promise<string | null> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ secretCiphertext: schema.landingAiKeys.secretCiphertext })
      .from(schema.landingAiKeys)
      .where(eq(schema.landingAiKeys.provider, provider))
      .limit(1),
  );
  return rows[0] ? decryptSecret(rows[0].secretCiphertext) : null;
}
