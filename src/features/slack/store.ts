import "server-only";
import { eq } from "drizzle-orm";
import { integrationFeatureKey } from "@/features/access/registry";
import { siteOrigin } from "@/features/front-page/metadata";
import type { Kind } from "@/features/leads/rules";
import { loadPerson } from "@/features/leads/store";
import { formatDay } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import { decryptSecret, encryptSecret } from "@/server/crypto";
import { schema, siteDb } from "@/server/db/client";
import { appHosts } from "@/server/env";
import { getSiteFeatures, type SiteFeatures } from "@/server/features";
import { disconnectIntegration, getIntegrationSecret, storeIntegrationSecret } from "@/server/integrations";
import { logError, logWarning } from "@/server/log";
import { slack, slackOauthError, slackReason, slackWebhookAddress, type SlackInstall, type SlackPostResult } from "@/server/services/slack";
import { cleanKinds, SLACK_OUTCOME, slackArrivalMessage, slackHelloMessage, slackTestMessage, type SlackMessage } from "./rules";

/**
 * Slack alerts for one site.
 *
 * The connection is an integration like the others: switched on per site
 * by the super admin (`integration:slack`), tested before it is kept,
 * stored encrypted in `site_integrations`, shown by its last four
 * characters, with who connected or disconnected it in the audit log.
 * With the switch off nothing here posts, and the screens show no Slack.
 *
 * A Slack post comes after the email, never instead of it or before it:
 * see notifyNewLead. Nothing here throws at a caller that is telling the
 * team about somebody new.
 */

export const SLACK_KEY = "slack";
export const SLACK_SWITCH = integrationFeatureKey(SLACK_KEY);

export class SlackAlertsError extends Error {}

type SlackMeta = {
  how?: "oauth" | "webhook";
  team?: string;
  channel?: string;
  channelId?: string;
  /** The Slack app's token for the workspace, encrypted, kept only to revoke it on disconnect. */
  tokenCiphertext?: string;
};

/** What a screen may know about the site's Slack. Holds no key and no part of the webhook address but its last four characters. */
export type SlackView = {
  connected: boolean;
  how: "oauth" | "webhook" | null;
  team: string;
  channel: string;
  lastFour: string | null;
  connectedAt: Date | null;
  postKinds: Kind[];
  lastPost: { at: Date; ok: boolean; reason: string | null } | null;
  /** Connect Slack can go through Slack's own screen. Otherwise a webhook address is pasted. */
  oauthReady: boolean;
};

/** Null when Slack is switched off for the site: then there is nothing of it to show. */
export async function loadSlack(siteId: string, features: SiteFeatures): Promise<SlackView | null> {
  if (!features.isOn(SLACK_SWITCH)) return null;
  const { connection, settings } = await siteDb(siteId, async (tx) => ({
    connection: (
      await tx
        .select({ last4: schema.siteIntegrations.secretLast4, meta: schema.siteIntegrations.meta, connectedAt: schema.siteIntegrations.connectedAt })
        .from(schema.siteIntegrations)
        .where(eq(schema.siteIntegrations.integrationKey, SLACK_KEY))
        .limit(1)
    )[0],
    settings: (await tx.select().from(schema.siteSlack).limit(1))[0],
  }));
  const meta = (connection?.meta ?? {}) as SlackMeta;
  return {
    connected: Boolean(connection),
    how: connection ? (meta.how ?? "webhook") : null,
    team: connection ? (meta.team ?? "") : "",
    channel: connection ? (meta.channel ?? "") : "",
    lastFour: connection?.last4 ?? null,
    connectedAt: connection?.connectedAt ?? null,
    postKinds: settings ? cleanKinds(settings.postKinds) : cleanKinds(["guest", "lead", "event", "introduction"]),
    lastPost:
      connection && settings?.lastPostAt
        ? { at: settings.lastPostAt, ok: settings.lastPostOk === true, reason: settings.lastPostOk ? null : settings.lastPostError }
        : null,
    oauthReady: slack().oauthReady(),
  };
}

async function assertSwitchedOn(siteId: string) {
  if (!(await getSiteFeatures(siteId)).isOn(SLACK_SWITCH)) throw new SlackAlertsError("Slack is not switched on for your site.");
}

/** Where Slack sends a chair back to after Connect Slack: the app's own first address. */
export function slackRedirectUri(): string {
  return `${siteOrigin(appHosts()[0] ?? "")}/integrations/slack/callback`;
}

/** What Profile & integrations says about how Connect Slack ended. Null for anything it does not know. */
export function slackOutcomeMessage(outcome: string | undefined, channel: string): { ok: boolean; message: string } | null {
  if (!outcome || !SLACK_OUTCOME.test(outcome)) return null;
  if (outcome === "connected") {
    return { ok: true, message: `Slack is connected. A first message was posted${channel ? ` in ${channel}` : ""}.` };
  }
  if (outcome === "expired") return { ok: false, message: "Slack was not connected. That took too long or started somewhere else. Try Connect Slack again." };
  const [where, code] = outcome.split(".");
  return where === "post"
    ? { ok: false, message: `Slack was not connected. The first message could not be posted. ${slackReason(code)}` }
    : { ok: false, message: slackOauthError(code) };
}

async function keep(input: { siteId: string; webhookUrl: string; meta: SlackMeta; actorUserId: string }) {
  await storeIntegrationSecret({ siteId: input.siteId, integrationKey: SLACK_KEY, secret: input.webhookUrl, meta: input.meta, actorUserId: input.actorUserId });
  // A new connection starts with a clean record: the hello it just posted.
  await siteDb(input.siteId, (tx) =>
    tx
      .insert(schema.siteSlack)
      .values({ siteId: input.siteId, lastPostAt: new Date(), lastPostOk: true, lastPostError: null })
      .onConflictDoUpdate({ target: schema.siteSlack.siteId, set: { lastPostAt: new Date(), lastPostOk: true, lastPostError: null, updatedAt: new Date() } }),
  );
}

/** The first message, which must go through before a connection is kept. */
async function hello(siteId: string, webhookUrl: string): Promise<SlackPostResult> {
  const [site] = await siteDb(siteId, (tx) => tx.select({ name: schema.sites.name }).from(schema.sites).limit(1));
  return slack().post(webhookUrl, slackHelloMessage(site?.name ?? "your site"));
}

/**
 * The pasted way: a webhook address the chair made in Slack. It is tested
 * by posting the first message before it is kept.
 */
export async function connectSlackWebhook(input: { siteId: string; webhookAddress: string; actorUserId: string }): Promise<void> {
  await assertSwitchedOn(input.siteId);
  const webhookUrl = slackWebhookAddress(input.webhookAddress);
  if (!webhookUrl) throw new SlackAlertsError("That is not a Slack webhook address. It starts with https://hooks.slack.com/services/.");
  const posted = await hello(input.siteId, webhookUrl);
  if (!posted.ok) throw new SlackAlertsError(`Nothing was saved. ${posted.reason}`);
  // Who knows which channel: the chair chose it when they made the webhook.
  await keep({ siteId: input.siteId, webhookUrl, meta: { how: "webhook" }, actorUserId: input.actorUserId });
}

/**
 * The OAuth way, once Slack has sent the chair back with the channel they
 * chose. Returns how it ended, for Profile & integrations to say.
 */
export async function connectSlackInstall(input: { siteId: string; install: SlackInstall; actorUserId: string }): Promise<string> {
  await assertSwitchedOn(input.siteId);
  const { install } = input;
  const posted = await hello(input.siteId, install.webhookUrl);
  if (!posted.ok) {
    if (install.token) await slack().revoke(install.token);
    return `post.${posted.code}`;
  }
  await keep({
    siteId: input.siteId,
    webhookUrl: install.webhookUrl,
    meta: {
      how: "oauth",
      team: install.team.slice(0, 120),
      channel: install.channel.slice(0, 120),
      channelId: install.channelId.slice(0, 40),
      ...(install.token ? { tokenCiphertext: encryptSecret(install.token) } : {}),
    },
    actorUserId: input.actorUserId,
  });
  return "connected";
}

/** Forgets the connection, and asks Slack to remove the app's access when it was connected through Slack's own screen. */
export async function disconnectSlack(input: { siteId: string; actorUserId: string }): Promise<void> {
  const [row] = await siteDb(input.siteId, (tx) =>
    tx.select({ meta: schema.siteIntegrations.meta }).from(schema.siteIntegrations).where(eq(schema.siteIntegrations.integrationKey, SLACK_KEY)).limit(1),
  );
  const meta = (row?.meta ?? {}) as SlackMeta;
  if (meta.tokenCiphertext) {
    try {
      await slack().revoke(decryptSecret(meta.tokenCiphertext));
    } catch (error) {
      logWarning("The Slack token could not be revoked", error);
    }
  }
  await disconnectIntegration({ siteId: input.siteId, integrationKey: SLACK_KEY, actorUserId: input.actorUserId });
  await siteDb(input.siteId, (tx) =>
    tx.update(schema.siteSlack).set({ lastPostAt: null, lastPostOk: null, lastPostError: null, updatedAt: new Date() }).where(eq(schema.siteSlack.siteId, input.siteId)),
  );
}

/** One box under "Also post to Slack". */
export async function setSlackKind(input: { siteId: string; kind: Kind; on: boolean; actorUserId: string }): Promise<Kind[]> {
  await assertSwitchedOn(input.siteId);
  return siteDb(input.siteId, async (tx) => {
    await tx.insert(schema.siteSlack).values({ siteId: input.siteId }).onConflictDoNothing();
    const [settings] = await tx.select({ postKinds: schema.siteSlack.postKinds }).from(schema.siteSlack).limit(1);
    const current = new Set(settings?.postKinds ?? []);
    if (input.on) current.add(input.kind);
    else current.delete(input.kind);
    const kinds = cleanKinds([...current]);
    await tx.update(schema.siteSlack).set({ postKinds: kinds, updatedAt: new Date() }).where(eq(schema.siteSlack.siteId, input.siteId));
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "slack.post_kind_changed", targetType: "slack", targetId: input.kind, metadata: { on: input.on } },
      tx,
    );
    return kinds;
  });
}

/** Posts one message with the site's connection and writes down how it went. Never throws. */
async function postWithRecord(siteId: string, message: SlackMessage): Promise<SlackPostResult | null> {
  const webhookUrl = await getIntegrationSecret(siteId, SLACK_KEY);
  if (!webhookUrl) return null;
  const result = await slack().post(webhookUrl, message);
  if (!result.ok) logWarning(`A Slack post failed: ${result.code}`);
  try {
    await siteDb(siteId, (tx) =>
      tx
        .insert(schema.siteSlack)
        .values({ siteId, lastPostAt: new Date(), lastPostOk: result.ok, lastPostError: result.ok ? null : result.reason })
        .onConflictDoUpdate({
          target: schema.siteSlack.siteId,
          set: { lastPostAt: new Date(), lastPostOk: result.ok, lastPostError: result.ok ? null : result.reason, updatedAt: new Date() },
        }),
    );
  } catch (error) {
    logError("How a Slack post went could not be written down", error);
  }
  return result;
}

/** "Send a test message". */
export async function sendSlackTest(siteId: string): Promise<SlackPostResult> {
  await assertSwitchedOn(siteId);
  const [site] = await siteDb(siteId, (tx) => tx.select({ name: schema.sites.name }).from(schema.sites).limit(1));
  const result = await postWithRecord(siteId, slackTestMessage(site?.name ?? "your site"));
  if (!result) throw new SlackAlertsError("Slack is not connected yet.");
  return result;
}

/**
 * Posts a new person to the site's Slack channel, when Slack is switched on
 * and connected and the board asks for this kind of arrival. What it says
 * is read from the board itself, so it says what the board says. Never
 * throws: the person is on the board and the email has gone.
 */
export async function postNewLeadToSlack(input: { site: { id: string; slug: string; name: string }; leadId: string; kind: Kind }): Promise<SlackPostResult | null> {
  try {
    const { site } = input;
    const features = await getSiteFeatures(site.id);
    if (!features.isOn(SLACK_SWITCH)) return null;
    const [settings] = await siteDb(site.id, (tx) => tx.select({ postKinds: schema.siteSlack.postKinds }).from(schema.siteSlack).limit(1));
    // No row yet: every kind, as the boxes start.
    if (settings && !settings.postKinds.includes(input.kind)) return null;
    const person = await loadPerson(site.id, input.leadId);
    if (!person) return null;
    const cameFrom =
      person.source === "meeting" && person.meeting?.headline
        ? `Group meeting page · ${[person.meeting.headline, formatDay(person.meeting.date)].filter(Boolean).join(", ")}`
        : person.sourceLabel;
    return await postWithRecord(
      site.id,
      slackArrivalMessage({
        kind: person.kind,
        name: person.name,
        company: person.company,
        firm: person.firm,
        cameFrom,
        group: person.group,
        link: `${siteOrigin(appHosts()[0] ?? "")}/dashboard/${site.slug}/leads?person=${person.id}`,
        siteName: site.name,
      }),
    );
  } catch (error) {
    logError("A new person could not be posted to Slack", error);
    return null;
  }
}
