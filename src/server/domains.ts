import "server-only";
import { and, asc, eq, gt, inArray } from "drizzle-orm";
import { recordAudit } from "@/server/audit";
import { platformDb, schema, siteDb, type SiteTx } from "@/server/db/client";
import { isUniqueViolation } from "@/server/db/errors";
import type { DnsRecord, DnsRecordStatus } from "@/server/db/schema";
import { appHosts, env } from "@/server/env";
import { getIntegrationSecret } from "@/server/integrations";
import { chairDns, ChairServiceError } from "@/server/services/chair-services";
import { domainProvider, DomainProviderError, type DomainStage, type ProviderHostname } from "@/server/services/domains";
import { sendEmail } from "@/server/services/email";
import { isHostingAddress, stripPort } from "@/server/tenancy/host";
import { forgetSiteCache, starterAddress } from "@/server/tenancy/sites";
import { logWarning } from "@/server/log";

/**
 * A chair's own domain.
 *
 * "yourdomain.com" becomes two addresses, as drawn: `www` and `@` (the
 * bare domain). Each gets one record the chair must add at their domain
 * host, and each starts answering as soon as its own record is connected.
 * The site switches to the domain (it becomes the site's main address)
 * once every record is connected.
 *
 * The domain is one of the account's addresses (`site_addresses`), and its
 * one or two hostnames are rows of `site_domains` that name it. An account
 * may come to hold three domains; until a screen offers that, a different
 * domain replaces the one before.
 */

export class DomainError extends Error {}

export type DomainRecordView = {
  hostname: string;
  type: string;
  name: string;
  value: string;
  status: DnsRecordStatus;
  stage: DomainStage;
  detail: string | null;
  /** Optional Cloudflare TXT ownership verification record, shown while pending. */
  ownership: { name: string; value: string } | null;
};

export type SiteDomainView = {
  starterAddress: string;
  /** The domain the chair entered, without "www". Null when the site uses its starter address. */
  domain: string | null;
  records: DomainRecordView[];
  /** Every record is connected and the site answers on the domain first. */
  switched: boolean;
  /** The platform's own main domain: set up outside this screen, and not removable here. */
  managedByPlatform: boolean;
  /** ISO timestamp of the most recent status check, or null if never checked. */
  lastCheckedAt: string | null;
};

type DomainRow = typeof schema.siteDomains.$inferSelect;

/** Country endings where the registrable name has three parts, such as example.co.uk. */
const TWO_PART_ENDINGS = new Set([
  "co.uk", "org.uk", "me.uk", "ltd.uk", "plc.uk", "com.au", "net.au", "org.au", "co.nz", "org.nz",
  "com.br", "com.mx", "co.za", "co.in", "co.jp", "com.sg", "com.hk", "co.il", "com.tr", "com.ar",
]);

export type ParsedDomain = {
  /** What the chair entered, tidied, without a leading "www". */
  base: string;
  /** The addresses to connect, in the order drawn: www first, then the bare domain. */
  hostnames: { hostname: string; name: string }[];
};

/** The label of a hostname's record at the domain host: "@" for the bare domain. Null when it is not a whole domain. */
function recordName(hostname: string): string | null {
  const labels = hostname.split(".");
  const registrableParts = TWO_PART_ENDINGS.has(labels.slice(-2).join(".")) ? 3 : 2;
  if (labels.length < registrableParts) return null;
  return labels.slice(0, labels.length - registrableParts).join(".") || "@";
}

/** What was typed as an address, tidied. Throws when it is not one, or belongs to the platform itself. */
function readHostname(input: string, words: { empty: string; invalid: string; platform: string }, tidy = (value: string) => value): { hostname: string; name: string } {
  const value = tidy(input.trim().toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[/?#].*$/, "").replace(/\.$/, ""));
  if (!value) throw new DomainError(words.empty);
  if (value.length > 253 || !/^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(value)) {
    throw new DomainError(words.invalid);
  }

  const root = stripPort(env().PLATFORM_ROOT_DOMAIN.toLowerCase());
  const reserved = appHosts().map(stripPort);
  if (value === root || value.endsWith(`.${root}`) || reserved.includes(value) || isHostingAddress(value)) {
    throw new DomainError(words.platform);
  }
  const name = recordName(value);
  if (!name) throw new DomainError(words.invalid);
  return { hostname: value, name };
}

/**
 * Tidies what was typed into "Your domain" and works out which addresses
 * it means. Throws a DomainError with a plain message when it cannot be used.
 */
export function parseDomain(input: string): ParsedDomain {
  const { hostname, name } = readHostname(
    input,
    {
      empty: "Enter your domain, such as yourdomain.com.",
      invalid: "That does not look like a domain. Enter it like yourdomain.com.",
      platform: "That address belongs to the platform. Enter a domain you own.",
    },
    (value) => value.replace(/^www\./, ""),
  );
  // A subdomain, such as group.yourcompany.com, is one address with one record.
  if (name !== "@") return { base: hostname, hostnames: [{ hostname, name }] };
  return {
    base: hostname,
    hostnames: [
      { hostname: `www.${hostname}`, name: "www" },
      { hostname, name: "@" },
    ],
  };
}

/** One address of a dashboard, exactly as typed: its `www` form is an address of its own. */
export function parseDashboardAddress(input: string): { hostname: string; name: string } {
  return readHostname(input, {
    empty: "Enter an address, such as chair-dashboard.com.",
    invalid: "That does not look like an address. Enter it like chair-dashboard.com.",
    platform: "That address already belongs to the platform. Enter another one.",
  });
}

function isPlatformManaged(row: DomainRow): boolean {
  const root = stripPort(env().PLATFORM_ROOT_DOMAIN.toLowerCase());
  return !row.cloudflareHostnameId && (row.hostname === root || row.hostname === `www.${root}`);
}

function baseOf(rows: DomainRow[]): string | null {
  if (rows.length === 0) return null;
  const names = rows.map((r) => r.hostname);
  return names.find((n) => !n.startsWith("www.") || !names.includes(n.slice(4))) ?? names[0];
}

export function stageForRecord(record: Pick<DnsRecord, "status" | "stage">): DomainStage {
  if (record.stage) return record.stage;
  if (record.status === "connected") return "live";
  if (record.status === "problem") return "failed";
  return "pending_dns";
}

function toView(siteSlug: string, rows: DomainRow[]): SiteDomainView {
  const base = baseOf(rows);
  const managedByPlatform = rows.length > 0 && rows.every(isPlatformManaged);
  const records: DomainRecordView[] = rows.map((row) => {
    const record = row.records.find((r) => r.type === "CNAME");
    const txt = row.records.find((r) => r.type === "TXT");
    const ownership =
      txt && row.status !== "active" ? { name: txt.name, value: txt.value } : null;
    if (record) {
      return {
        hostname: row.hostname,
        type: record.type,
        name: record.name,
        value: record.value,
        status: record.status,
        stage: stageForRecord(record),
        detail: record.detail ?? null,
        ownership,
      };
    }
    // The platform's own domain has no record to add: it was set up at launch.
    const status: DnsRecordStatus = row.status === "active" ? "connected" : "waiting";
    return {
      hostname: row.hostname,
      type: "CNAME",
      name: row.hostname === base ? "@" : "www",
      value: "Set up for you",
      status,
      stage: status === "connected" ? "live" : "pending_dns",
      detail: null,
      ownership: null,
    };
  });
  // As drawn: www first, then the bare domain.
  records.sort((a, b) => Number(a.name === "@") - Number(b.name === "@"));
  const checkedTimes = rows.map((r) => r.lastCheckedAt?.getTime() ?? 0).filter((t) => t > 0);
  const lastCheckedAt = checkedTimes.length > 0 ? new Date(Math.max(...checkedTimes)).toISOString() : null;
  return {
    starterAddress: starterAddress(siteSlug),
    domain: base,
    records,
    switched: rows.some((r) => r.isPrimary && r.status === "active"),
    managedByPlatform,
    lastCheckedAt,
  };
}

async function loadRows(siteId: string): Promise<DomainRow[]> {
  return siteDb(siteId, (tx) =>
    tx.select().from(schema.siteDomains).orderBy(asc(schema.siteDomains.createdAt), asc(schema.siteDomains.hostname)),
  );
}

export async function loadSiteDomain(site: { id: string; slug: string }): Promise<SiteDomainView> {
  return toView(site.slug, await loadRows(site.id));
}

/** The records to add for one address, with where each one stands. */
export function recordsFor(name: string, state: ProviderHostname, target: string): DnsRecord[] {
  const status: DnsRecordStatus = state.connected ? "connected" : state.problem ? "problem" : "waiting";
  const records: DnsRecord[] = [
    { type: "CNAME", name, value: target, status, stage: state.stage, ...(state.problem ? { detail: state.problem } : {}) },
  ];
  // Shown as an optional TXT verification record and used by "Add the records for me".
  if (state.ownership && !state.connected) {
    records.push({ type: "TXT", name: state.ownership.name, value: state.ownership.value, status: "waiting", detail: "ownership" });
  }
  return records;
}

/** Writes what the provider said about one address, and returns whether it is connected. */
async function applyState(siteId: string, row: DomainRow, name: string, state: ProviderHostname, target: string) {
  const now = new Date();
  await siteDb(siteId, (tx) =>
    tx
      .update(schema.siteDomains)
      .set({
        cloudflareHostnameId: state.id,
        records: recordsFor(name, state, target),
        status: state.connected ? "active" : state.problem ? "failed" : "pending",
        activatedAt: state.connected ? (row.activatedAt ?? now) : null,
        lastCheckedAt: now,
      })
      .where(eq(schema.siteDomains.id, row.id)),
  );
}

async function notifyDomainLive(siteId: string, domain: string): Promise<void> {
  try {
    const chairs = await platformDb()
      .select({ email: schema.users.email })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .where(
        and(
          eq(schema.siteMembers.siteId, siteId),
          eq(schema.siteMembers.status, "active"),
          inArray(schema.siteMembers.role, ["chair", "co_chair"]),
        ),
      );
    const recipients = [...new Set(chairs.map((c) => c.email).filter(Boolean))];
    for (const to of recipients) {
      await sendEmail({
        siteId,
        kind: "domain_live",
        to,
        sender: "noreply",
        subject: `Your domain ${domain} is now live`,
        text: [
          `Your custom domain ${domain} is verified and its SSL certificate is active.`,
          "",
          `Visitors can now reach your site at https://${domain}.`,
          "",
          "You can manage or change your domain anytime under Profile & integrations in your dashboard.",
        ].join("\n"),
      });
    }
  } catch (error) {
    logWarning("Could not email chair about live domain", error);
  }
}

/** Marks one of the account's addresses as the main one: the one given, or the starter address. */
async function setMainAddress(tx: SiteTx, siteId: string, addressId: string | null): Promise<void> {
  const addresses = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, siteId));
  const main = addresses.find((a) => a.id === addressId) ?? addresses.find((a) => a.position === 0);
  if (!main || main.isMain) return;
  // One main address at a time: the old one lets go first.
  await tx.update(schema.siteAddresses).set({ isMain: false }).where(and(eq(schema.siteAddresses.siteId, siteId), eq(schema.siteAddresses.isMain, true)));
  await tx.update(schema.siteAddresses).set({ isMain: true }).where(eq(schema.siteAddresses.id, main.id));
}

/**
 * The site's main address follows the records: its own domain once every
 * record is connected, the starter address until then.
 */
async function settlePrimary(siteId: string, actorUserId: string | null): Promise<void> {
  const rows = await loadRows(siteId);
  if (rows.length === 0 || rows.every(isPlatformManaged)) return;
  const base = baseOf(rows);
  const allConnected = rows.every((r) => r.status === "active");
  const wasSwitched = rows.some((r) => r.isPrimary);
  await siteDb(siteId, async (tx) => {
    for (const row of rows) {
      const shouldBePrimary = allConnected && row.hostname === base;
      if (row.isPrimary !== shouldBePrimary) {
        await tx.update(schema.siteDomains).set({ isPrimary: shouldBePrimary }).where(eq(schema.siteDomains.id, row.id));
      }
    }
    await setMainAddress(tx, siteId, allConnected ? (rows[0].siteAddressId ?? null) : null);
    if (allConnected !== wasSwitched) {
      await recordAudit(
        {
          siteId,
          actorUserId,
          action: allConnected ? "domain.connected" : "domain.disconnected",
          targetType: "domain",
          targetId: base ?? undefined,
        },
        tx,
      );
    }
  });
  forgetSiteCache();
  if (allConnected && !wasSwitched && base) {
    await notifyDomainLive(siteId, base);
  }
}

function friendlyProvider(error: unknown): never {
  if (error instanceof DomainProviderError) throw new DomainError(error.message);
  throw error;
}

/**
 * True when addresses can really be connected. The stand-in never connects
 * anything real, so it must not hand out records on the live platform.
 */
export function domainsAvailable(): boolean {
  return domainProvider().live || env().NODE_ENV !== "production";
}

function ensureAvailable() {
  if (!domainsAvailable()) {
    throw new DomainError("Own domains are not set up on this platform yet. Ask your super admin.");
  }
}

/**
 * "Check my domain". The first time, registers the addresses and returns
 * the records to add. After that, asks for them to be checked again and
 * switches the site over once every record is connected.
 */
export async function checkSiteDomain(input: {
  site: { id: string; slug: string };
  domain: string;
  actorUserId: string;
}): Promise<SiteDomainView> {
  const { site, actorUserId } = input;
  const parsed = parseDomain(input.domain);
  ensureAvailable();
  const provider = domainProvider();
  const target = provider.cnameTarget();

  let rows = await loadRows(site.id);
  if (rows.some(isPlatformManaged)) {
    throw new DomainError("This site uses the platform's main domain. It cannot be changed here.");
  }

  const claimed = await claimDomain(site.id, parsed, actorUserId);
  await removeFromProvider(claimed.released);
  rows = claimed.rows;

  for (const { hostname, name } of parsed.hostnames) {
    const row = rows.find((r) => r.hostname === hostname)!;
    let state: ProviderHostname | null = null;
    try {
      if (row.cloudflareHostnameId) state = await provider.recheck(row.cloudflareHostnameId);
      state ??= await provider.create(hostname);
    } catch (error) {
      friendlyProvider(error);
    }
    await applyState(site.id, row, name, state, target);
  }

  await settlePrimary(site.id, actorUserId);
  return loadSiteDomain(site);
}

/**
 * Makes a domain the site's own, in place of the one before: its address,
 * and a row for each of its hostnames. All of it or none: when another
 * site or a dashboard holds any of them, the site keeps what it had.
 * Returns the site's rows now, and the ones it let go.
 */
async function claimDomain(siteId: string, parsed: ParsedDomain, actorUserId: string): Promise<{ rows: DomainRow[]; released: DomainRow[] }> {
  try {
    const result = await siteDb(siteId, async (tx) => {
      const wanted = parsed.hostnames.map((h) => h.hostname);
      const before = await tx.select().from(schema.siteDomains);
      const released = before.filter((r) => !wanted.includes(r.hostname));
      const own = (await tx.select().from(schema.siteAddresses)).filter((a) => a.position > 0);

      for (const row of released) await releaseRow(tx, siteId, row, actorUserId);
      const old = own.filter((a) => a.baseDomain !== parsed.base).map((a) => a.id);
      if (old.length > 0) {
        await tx.delete(schema.siteAddresses).where(inArray(schema.siteAddresses.id, old));
        await setMainAddress(tx, siteId, own.find((a) => a.isMain && !old.includes(a.id))?.id ?? null);
      }

      let addressId = own.find((a) => a.baseDomain === parsed.base)?.id;
      if (!addressId) {
        const [made] = await tx.insert(schema.siteAddresses).values({ siteId, position: 1, baseDomain: parsed.base }).returning({ id: schema.siteAddresses.id });
        addressId = made.id;
      }
      for (const hostname of wanted) {
        const row = before.find((r) => r.hostname === hostname);
        if (!row) {
          await tx.insert(schema.siteDomains).values({ siteId, hostname, siteAddressId: addressId });
          await recordAudit({ siteId, actorUserId, action: "domain.added", targetType: "domain", targetId: hostname }, tx);
        } else if (row.siteAddressId !== addressId) {
          await tx.update(schema.siteDomains).set({ siteAddressId: addressId }).where(eq(schema.siteDomains.id, row.id));
        }
      }
      return { rows: await tx.select().from(schema.siteDomains), released };
    });
    forgetSiteCache();
    return result;
  } catch (error) {
    if (isUniqueViolation(error)) throw new DomainError("Another site already uses that domain.");
    throw error;
  }
}

/**
 * Looks again at addresses that are still waiting, when a page is read.
 * Quiet on failure: the page still shows what was last known.
 */
export async function refreshSiteDomain(site: { id: string; slug: string }, olderThanMs = 60_000): Promise<void> {
  const rows = await loadRows(site.id);
  const due = rows.filter(
    (r) =>
      r.cloudflareHostnameId &&
      r.status !== "active" &&
      (!r.lastCheckedAt || Date.now() - r.lastCheckedAt.getTime() > olderThanMs),
  );
  if (due.length === 0) return;
  const provider = domainProvider();
  if (!provider.live && env().NODE_ENV === "production") return;
  try {
    for (const row of due) {
      const state = await provider.get(row.cloudflareHostnameId!);
      if (!state) continue;
      const name = row.records.find((r) => r.type === "CNAME")?.name ?? "@";
      await applyState(site.id, row, name, state, provider.cnameTarget());
    }
    await settlePrimary(site.id, null);
  } catch (error) {
    logWarning("Could not refresh the domain status", error);
  }
}

async function releaseRow(tx: SiteTx, siteId: string, row: DomainRow, actorUserId: string) {
  await tx.delete(schema.siteDomains).where(eq(schema.siteDomains.id, row.id));
  await recordAudit({ siteId, actorUserId, action: "domain.removed", targetType: "domain", targetId: row.hostname }, tx);
}

/** Tells Cloudflare to let go of addresses the platform no longer answers on. */
export async function removeFromProvider(rows: { cloudflareHostnameId: string | null }[]) {
  const provider = domainProvider();
  for (const row of rows) {
    if (!row.cloudflareHostnameId) continue;
    try {
      await provider.remove(row.cloudflareHostnameId);
    } catch (error) {
      // An address left behind at Cloudflare serves nothing without its row.
      logWarning("Could not remove a custom hostname", error);
    }
  }
}

/** "Use the address we give you": lets the chair's domain go and returns to the starter address. */
export async function removeSiteDomain(input: {
  site: { id: string; slug: string };
  actorUserId: string;
}): Promise<SiteDomainView> {
  const rows = await loadRows(input.site.id);
  if (rows.some(isPlatformManaged)) {
    throw new DomainError("This site uses the platform's main domain. It cannot be changed here.");
  }
  await siteDb(input.site.id, async (tx) => {
    for (const row of rows) await releaseRow(tx, input.site.id, row, input.actorUserId);
    await tx.delete(schema.siteAddresses).where(gt(schema.siteAddresses.position, 0));
    await setMainAddress(tx, input.site.id, null);
  });
  forgetSiteCache();
  await removeFromProvider(rows);
  return loadSiteDomain(input.site);
}

export type AddRecordsResult = {
  view: SiteDomainView;
  added: number;
  /** Names that already hold records pointing somewhere else. Nothing was changed for them. */
  conflicts: string[];
};

/**
 * "Add the records for me": creates the records in the chair's own
 * Cloudflare account with the token they connected. Existing records that
 * point somewhere else are only replaced when the chair says so.
 */
export async function addDomainRecordsForSite(input: {
  site: { id: string; slug: string };
  actorUserId: string;
  replaceExisting?: boolean;
}): Promise<AddRecordsResult> {
  const { site, actorUserId } = input;
  const token = await getIntegrationSecret(site.id, "cloudflare");
  if (!token) throw new DomainError("Connect Cloudflare under Integrations first.");

  const rows = (await loadRows(site.id)).filter((r) => !isPlatformManaged(r));
  const base = baseOf(rows);
  if (!base) throw new DomainError("Check your domain first, so we know which records to add.");

  let added = 0;
  const conflicts: string[] = [];
  try {
    const dns = chairDns(token);
    const zone = await dns.findZone(base);
    if (!zone) {
      throw new DomainError(
        `Your Cloudflare token cannot see ${base}. Check that the domain is in your Cloudflare account and that the token has Zone, Zone, Read and Zone, DNS, Edit for it.`,
      );
    }
    for (const row of rows) {
      for (const record of row.records) {
        if (record.status === "connected") continue;
        const type = record.type === "TXT" ? "TXT" : "CNAME";
        const fqdn = type === "TXT" ? record.name : row.hostname;
        const existing = await dns.listRecords(zone.id, fqdn);
        const same = existing.some(
          (e) => e.type === type && e.content.replace(/^"|"$/g, "").toLowerCase() === record.value.toLowerCase(),
        );
        if (same) continue;
        // An address cannot hold a CNAME beside other records for the same name.
        const inTheWay = type === "CNAME" ? existing.filter((e) => ["A", "AAAA", "CNAME"].includes(e.type)) : [];
        if (inTheWay.length > 0) {
          if (!input.replaceExisting) {
            conflicts.push(row.hostname);
            continue;
          }
          for (const old of inTheWay) await dns.deleteRecord(zone.id, old.id);
        }
        await dns.createRecord(zone.id, { type, name: fqdn, content: record.value });
        added += 1;
      }
    }
  } catch (error) {
    if (error instanceof ChairServiceError) throw new DomainError(error.message);
    throw error;
  }

  await recordAudit({
    siteId: site.id,
    actorUserId,
    action: "domain.records_added",
    targetType: "domain",
    targetId: base,
    metadata: { added, conflicts, replaced: Boolean(input.replaceExisting) },
  });
  // Look again straight away: with the records in place it may already be connected.
  const view = await checkSiteDomain({ site, domain: base, actorUserId });
  return { view, added, conflicts };
}
