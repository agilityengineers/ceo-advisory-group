import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { integrationFeatureKey } from "@/features/access/registry";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import type { DnsRecord } from "@/server/db/schema";
import { platformContactEmail, platformSenders } from "@/server/env";
import { getSiteFeatures } from "@/server/features";
import { getIntegrationSecret } from "@/server/integrations";
import { chairDns, chairSendgrid, ChairServiceError, type SendingDomain } from "@/server/services/chair-services";
import { logWarning } from "@/server/log";

/**
 * How a site's email goes out.
 *
 * From the platform's address, with the chair's name as the sender, unless
 * all four of these hold: the SendGrid integration is switched on for the
 * site, the chair has connected their key, they chose "Send from my own
 * domain", and SendGrid has confirmed that domain. Lose any one and email
 * returns to the platform address at once.
 */

export class EmailSettingsError extends Error {
  constructor(
    message: string,
    public field?: "fromAddress" | "replyTo" | "fromName" | "mode",
  ) {
    super(message);
  }
}

export type EmailSettingsView = {
  mode: "platform" | "own_domain";
  fromName: string;
  fromAddress: string;
  replyTo: string;
  /** Where a reply goes while "Send replies to" is empty: a chair's public email address, else the platform's team, else nowhere. */
  replyFallback: string | null;
  sendingDomain: string | null;
  sendingDomainStatus: "none" | "waiting" | "verified";
  records: DnsRecord[];
  /** The super admin has switched SendGrid on for the site. */
  sendgridOn: boolean;
  sendgridConnected: boolean;
  /** What guests see today: the name and address email really goes out from. */
  sender: { name: string; address: string };
  /** The chair's own name, which shows as the sender from the platform's address. */
  chairName: string;
  /** The platform's own invitation address, shown when sending from "our address". */
  platformAddress: string;
};

type SettingsRow = typeof schema.siteEmailSettings.$inferSelect;

async function loadRow(siteId: string): Promise<SettingsRow> {
  const rows = await siteDb(siteId, async (tx) => {
    const found = await tx.select().from(schema.siteEmailSettings).limit(1);
    if (found[0]) return found;
    return tx.insert(schema.siteEmailSettings).values({ siteId }).onConflictDoNothing().returning();
  });
  if (rows[0]) return rows[0];
  return (await siteDb(siteId, (tx) => tx.select().from(schema.siteEmailSettings).limit(1)))[0];
}

/**
 * The name guests see when no From name has been set: the chair's own,
 * from their profile, falling back to their sign-in name and then the site.
 */
export async function siteChairName(siteId: string): Promise<string> {
  const rows = await siteDb(siteId, async (tx) => {
    const chairs = await tx
      .select({
        role: schema.siteMembers.role,
        profileFirst: schema.chairProfiles.firstName,
        profileLast: schema.chairProfiles.lastName,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt));
    const site = await tx.select({ name: schema.sites.name }).from(schema.sites).limit(1);
    return { chairs, siteName: site[0]?.name ?? "" };
  });
  for (const chair of rows.chairs) {
    const fromProfile = [chair.profileFirst, chair.profileLast].filter(Boolean).join(" ").trim();
    if (fromProfile) return fromProfile;
  }
  for (const chair of rows.chairs) {
    const fromUser = [chair.userFirst, chair.userLast].filter(Boolean).join(" ").trim();
    if (fromUser) return fromUser;
  }
  return rows.siteName;
}

export type SiteSender = {
  fromEmail: string;
  fromName: string;
  replyTo: string | undefined;
  /** The chair's own SendGrid key, only when their domain is to be used. */
  chairKey: string | null;
};

/**
 * Where a reply to a site's email goes when its chair has not chosen an
 * address: the public email address of the first chair who gave one, and
 * failing that the platform's own team. Never nowhere: the address a
 * message comes from is not read by anybody.
 */
export async function replyAddressFor(siteId: string, chosen: string | null | undefined): Promise<string | undefined> {
  if (chosen) return chosen;
  const chairs = await siteDb(siteId, (tx) =>
    tx
      .select({ publicEmail: schema.chairProfiles.publicEmail })
      .from(schema.siteMembers)
      .innerJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
  );
  const theirs = chairs.map((chair) => chair.publicEmail?.trim()).find(Boolean);
  return theirs || platformContactEmail() || undefined;
}

/** Who a site's email is from, right now. This is the one place that decides. */
export async function resolveSiteSender(siteId: string, sender: "invite" | "noreply"): Promise<SiteSender> {
  const settings = await loadRow(siteId);
  const chairName = await siteChairName(siteId);
  const replyTo = await replyAddressFor(siteId, settings.replyTo);

  if (settings.mode === "own_domain" && settings.sendingDomainStatus === "verified" && settings.fromAddress) {
    // Null when the switch is off or the key is gone.
    const chairKey = await getIntegrationSecret(siteId, "sendgrid");
    if (chairKey) {
      return { fromEmail: settings.fromAddress, fromName: settings.fromName || chairName, replyTo, chairKey };
    }
  }
  return { fromEmail: platformSenders()[sender], fromName: chairName, replyTo, chairKey: null };
}

export async function loadEmailSettings(siteId: string): Promise<EmailSettingsView> {
  const [settings, features, sender, chairName, replyFallback] = await Promise.all([
    loadRow(siteId),
    getSiteFeatures(siteId),
    resolveSiteSender(siteId, "invite"),
    siteChairName(siteId),
    replyAddressFor(siteId, null),
  ]);
  const sendgridOn = features.isOn(integrationFeatureKey("sendgrid"));
  const connected = sendgridOn
    ? (
        await siteDb(siteId, (tx) =>
          tx
            .select({ key: schema.siteIntegrations.integrationKey })
            .from(schema.siteIntegrations)
            .where(eq(schema.siteIntegrations.integrationKey, "sendgrid"))
            .limit(1),
        )
      ).length > 0
    : false;
  return {
    // With the switch off, the choice is "our address" whatever was stored.
    mode: sendgridOn ? settings.mode : "platform",
    fromName: settings.fromName ?? "",
    fromAddress: settings.fromAddress ?? "",
    replyTo: settings.replyTo ?? "",
    replyFallback: replyFallback ?? null,
    sendingDomain: settings.sendingDomain,
    sendingDomainStatus: settings.sendingDomainStatus,
    records: settings.records,
    sendgridOn,
    sendgridConnected: connected,
    sender: { name: sender.fromName, address: sender.fromEmail },
    chairName,
    platformAddress: platformSenders().invite,
  };
}

function toRecords(domain: SendingDomain): DnsRecord[] {
  return domain.records.map((r) => ({
    type: r.type,
    name: r.host,
    value: r.data,
    status: r.valid || domain.valid ? "connected" : "waiting",
  }));
}

/** Adds SendGrid's records to the chair's own Cloudflare, when that is connected. Never throws. */
async function addRecordsThroughCloudflare(siteId: string, domain: SendingDomain): Promise<number> {
  try {
    const token = await getIntegrationSecret(siteId, "cloudflare");
    if (!token) return 0;
    const dns = chairDns(token);
    const zone = await dns.findZone(domain.domain);
    if (!zone) return 0;
    let added = 0;
    for (const record of domain.records) {
      if (record.valid) continue;
      const existing = await dns.listRecords(zone.id, record.host);
      // Never replace something already at that name: SendGrid's names are its own.
      if (existing.length > 0) continue;
      await dns.createRecord(zone.id, { type: "CNAME", name: record.host, content: record.data });
      added += 1;
    }
    return added;
  } catch (error) {
    logWarning("Could not add the sending domain's records", error);
    return 0;
  }
}

function emailOrThrow(value: string, field: "fromAddress" | "replyTo", message: string): string {
  const tidy = value.trim().toLowerCase();
  if (!/^[^@\s]+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(tidy) || tidy.length > 254) {
    throw new EmailSettingsError(message, field);
  }
  return tidy;
}

/**
 * Saves the Email part of Profile & integrations. Choosing "my own domain"
 * is refused unless SendGrid is switched on for the site and connected;
 * the sending domain is then set up in the chair's SendGrid account.
 */
export async function saveEmailSettings(input: {
  siteId: string;
  mode: "platform" | "own_domain";
  fromName: string;
  fromAddress: string;
  replyTo: string;
  actorUserId: string;
}): Promise<EmailSettingsView> {
  const { siteId, actorUserId } = input;
  const current = await loadRow(siteId);
  const replyTo = input.replyTo.trim()
    ? emailOrThrow(input.replyTo, "replyTo", "Enter the email address replies should go to.")
    : null;

  if (input.mode === "platform") {
    await siteDb(siteId, (tx) =>
      tx
        .update(schema.siteEmailSettings)
        .set({ mode: "platform", replyTo, updatedAt: new Date() })
        .where(eq(schema.siteEmailSettings.siteId, siteId)),
    );
    if (current.mode !== "platform") {
      await recordAudit({ siteId, actorUserId, action: "email.mode_changed", metadata: { mode: "platform" } });
    }
    return loadEmailSettings(siteId);
  }

  const key = await getIntegrationSecret(siteId, "sendgrid");
  if (!key) {
    const features = await getSiteFeatures(siteId);
    throw new EmailSettingsError(
      features.isOn(integrationFeatureKey("sendgrid"))
        ? "Connect SendGrid under Integrations first. Until then your email keeps going out from our address."
        : "Sending from your own domain is not switched on for your site.",
      "mode",
    );
  }

  const fromName = input.fromName.trim().slice(0, 120) || null;
  // Chosen but not filled in yet: keep the choice, keep sending from our address.
  if (!input.fromAddress.trim()) {
    await siteDb(siteId, (tx) =>
      tx
        .update(schema.siteEmailSettings)
        .set({ mode: "own_domain", fromName, replyTo, updatedAt: new Date() })
        .where(eq(schema.siteEmailSettings.siteId, siteId)),
    );
    return loadEmailSettings(siteId);
  }

  const fromAddress = emailOrThrow(input.fromAddress, "fromAddress", "Enter the address your email should come from, such as hello@yourdomain.com.");
  const sendingDomain = fromAddress.slice(fromAddress.indexOf("@") + 1);

  let patch: Partial<SettingsRow> = {};
  const needsSetUp = current.sendingDomain !== sendingDomain || !current.sendgridDomainId;
  if (needsSetUp) {
    try {
      const sendgrid = chairSendgrid(key);
      let domain = (await sendgrid.findDomain(sendingDomain)) ?? (await sendgrid.createDomain(sendingDomain));
      if (!domain.valid && (await addRecordsThroughCloudflare(siteId, domain)) > 0) {
        domain = await sendgrid.validateDomain(domain.id);
      }
      patch = {
        sendingDomain,
        sendgridDomainId: domain.id,
        sendingDomainStatus: domain.valid ? "verified" : "waiting",
        records: toRecords(domain),
        lastCheckedAt: new Date(),
      };
    } catch (error) {
      if (error instanceof ChairServiceError) throw new EmailSettingsError(error.message, "fromAddress");
      throw error;
    }
  }

  await siteDb(siteId, (tx) =>
    tx
      .update(schema.siteEmailSettings)
      .set({ ...patch, mode: "own_domain", fromName, fromAddress, replyTo, updatedAt: new Date() })
      .where(eq(schema.siteEmailSettings.siteId, siteId)),
  );
  if (current.mode !== "own_domain" || needsSetUp) {
    await recordAudit({
      siteId,
      actorUserId,
      action: "email.mode_changed",
      metadata: { mode: "own_domain", sendingDomain },
    });
  }
  return loadEmailSettings(siteId);
}

/** "Check again": asks SendGrid whether the sending domain's records are in place. */
export async function checkSendingDomain(input: { siteId: string; actorUserId: string | null }): Promise<EmailSettingsView> {
  const { siteId } = input;
  const current = await loadRow(siteId);
  const key = await getIntegrationSecret(siteId, "sendgrid");
  if (!key) throw new EmailSettingsError("Connect SendGrid under Integrations first.", "mode");
  if (!current.sendingDomain) throw new EmailSettingsError("Save a From address first.", "fromAddress");

  try {
    const sendgrid = chairSendgrid(key);
    let domain: SendingDomain;
    if (current.sendgridDomainId) {
      domain = await sendgrid.validateDomain(current.sendgridDomainId);
    } else {
      // The key was replaced: find the domain in this account, or set it up there.
      domain = (await sendgrid.findDomain(current.sendingDomain)) ?? (await sendgrid.createDomain(current.sendingDomain));
    }
    if (!domain.valid && (await addRecordsThroughCloudflare(siteId, domain)) > 0) {
      domain = await sendgrid.validateDomain(domain.id);
    }
    const status = domain.valid ? "verified" : "waiting";
    await siteDb(siteId, (tx) =>
      tx
        .update(schema.siteEmailSettings)
        .set({
          sendgridDomainId: domain.id,
          sendingDomainStatus: status,
          records: toRecords(domain),
          lastCheckedAt: new Date(),
        })
        .where(eq(schema.siteEmailSettings.siteId, siteId)),
    );
    if (status !== current.sendingDomainStatus) {
      await recordAudit({
        siteId,
        actorUserId: input.actorUserId,
        action: status === "verified" ? "email.domain_verified" : "email.domain_unverified",
        metadata: { sendingDomain: current.sendingDomain },
      });
    }
  } catch (error) {
    if (error instanceof ChairServiceError) throw new EmailSettingsError(error.message, "fromAddress");
    throw error;
  }
  return loadEmailSettings(siteId);
}

/** Looks again at a waiting sending domain when a page is read. Quiet on failure. */
export async function refreshSendingDomain(siteId: string, olderThanMs = 60_000): Promise<void> {
  const current = await loadRow(siteId);
  if (current.mode !== "own_domain" || current.sendingDomainStatus !== "waiting") return;
  if (current.lastCheckedAt && Date.now() - current.lastCheckedAt.getTime() < olderThanMs) return;
  try {
    await checkSendingDomain({ siteId, actorUserId: null });
  } catch (error) {
    logWarning("Could not refresh the sending domain", error);
  }
}
