import "server-only";
import { levelAllows } from "@/features/access/levels";
import { and, asc, eq, gt, inArray, isNotNull, lte, sql } from "drizzle-orm";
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
import { forgetSiteCache, primaryAddress, starterAddress } from "@/server/tenancy/sites";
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
 * may hold three domains. The functions here work on one of them: the
 * first, which is the one the Domain card shows, unless told which. Typing
 * a different domain there replaces it. Adding a second and third, choosing
 * the main one and what each one shows are in `more-domains.ts`.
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
  /** The site's other domains, when it has more than this one. */
  otherDomains: string[];
  /** The address the site answers on first now. */
  mainAddress: string;
};

type DomainRow = typeof schema.siteDomains.$inferSelect;
type AddressRow = typeof schema.siteAddresses.$inferSelect;
/** One domain of the account, with its one or two hostnames. */
export type OwnDomain = { address: AddressRow | null; rows: DomainRow[]; base: string };

/** The starter address, and three domains beside it. The database holds to it. */
export const MOST_DOMAINS = 3;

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

export function isPlatformManaged(row: DomainRow): boolean {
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

/** Every record of a domain is connected. */
export function isConnected(domain: OwnDomain): boolean {
  return domain.rows.every((row) => row.status === "active");
}

/** The records to add for one domain, as a screen shows them. */
export function recordViews(rows: DomainRow[]): DomainRecordView[] {
  const base = baseOf(rows);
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
  return records;
}

function toView(siteSlug: string, domains: OwnDomain[], shown: OwnDomain | null): SiteDomainView {
  const rows = shown?.rows ?? [];
  const base = baseOf(rows);
  const managedByPlatform = rows.length > 0 && rows.every(isPlatformManaged);
  const records = recordViews(rows);
  const checkedTimes = rows.map((r) => r.lastCheckedAt?.getTime() ?? 0).filter((t) => t > 0);
  const lastCheckedAt = checkedTimes.length > 0 ? new Date(Math.max(...checkedTimes)).toISOString() : null;
  return {
    starterAddress: starterAddress(siteSlug),
    domain: base,
    records,
    switched: rows.some((r) => r.isPrimary && r.status === "active"),
    managedByPlatform,
    lastCheckedAt,
    otherDomains: domains.filter((domain) => domain !== shown).map((domain) => domain.base),
    mainAddress: domains.flatMap((domain) => domain.rows).find((r) => r.isPrimary && r.status === "active")?.hostname ?? starterAddress(siteSlug),
  };
}

/** The account's domains, in their order. The first is the one the Domain card shows. */
export async function loadDomains(siteId: string): Promise<OwnDomain[]> {
  return siteDb(siteId, async (tx) => {
    const addresses = await tx
      .select()
      .from(schema.siteAddresses)
      .where(and(gt(schema.siteAddresses.position, 0), lte(schema.siteAddresses.position, MOST_DOMAINS)))
      .orderBy(asc(schema.siteAddresses.position));
    const rows = await tx.select().from(schema.siteDomains).orderBy(asc(schema.siteDomains.createdAt), asc(schema.siteDomains.hostname));
    const domains: OwnDomain[] = [];
    for (const address of [...addresses, null]) {
      const mine = rows.filter((row) => row.siteAddressId === (address?.id ?? null));
      if (mine.length > 0) domains.push({ address, rows: mine, base: address?.baseDomain ?? baseOf(mine)! });
    }
    return domains;
  });
}

export async function loadSiteDomain(site: { id: string; slug: string }, addressId?: string): Promise<SiteDomainView> {
  const domains = await loadDomains(site.id);
  const view = toView(site.slug, domains, (addressId ? domains.find((d) => d.address?.id === addressId) : domains[0]) ?? null);
  // The main address may be a name under the root domain, which no domain's row knows about.
  return { ...view, mainAddress: await primaryAddress(site) };
}

/** The domain somebody means: the one named, or the first. Null when the site has none. */
function pickDomain(domains: OwnDomain[], addressId: string | undefined): OwnDomain | null {
  if (!addressId) return domains[0] ?? null;
  const found = domains.find((domain) => domain.address?.id === addressId);
  if (!found) throw new DomainError("That domain is no longer on your site.");
  return found;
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

/**
 * Marks one of the account's addresses as the main one: the one given, or
 * the starter address. The main address always shows the whole site.
 */
export async function setMainAddress(tx: SiteTx, siteId: string, addressId: string | null): Promise<void> {
  const addresses = await tx.select().from(schema.siteAddresses).where(eq(schema.siteAddresses.siteId, siteId));
  // With no address given: a name the chair made the main one stays; otherwise the starter address.
  const main = addresses.find((a) => a.id === addressId) ?? addresses.find((a) => a.isMain && a.label) ?? addresses.find((a) => a.position === 0);
  if (!main || main.isMain) return;
  // One main address at a time: the old one lets go first.
  await tx.update(schema.siteAddresses).set({ isMain: false }).where(and(eq(schema.siteAddresses.siteId, siteId), eq(schema.siteAddresses.isMain, true)));
  await tx.update(schema.siteAddresses).set({ isMain: true, shows: "site", memberId: null }).where(eq(schema.siteAddresses.id, main.id));
}

/** Marks the hostname the site answers on first: the bare form of its main domain, or none for the starter address. */
export async function setPrimaryHostname(tx: SiteTx, domains: OwnDomain[], main: OwnDomain | null): Promise<void> {
  const rows = domains.flatMap((domain) => domain.rows);
  const first = main ? main.rows.find((row) => row.hostname === baseOf(main.rows)) : undefined;
  for (const row of rows.filter((r) => r.isPrimary && r.id !== first?.id)) {
    await tx.update(schema.siteDomains).set({ isPrimary: false }).where(eq(schema.siteDomains.id, row.id));
  }
  if (first && !first.isPrimary) await tx.update(schema.siteDomains).set({ isPrimary: true }).where(eq(schema.siteDomains.id, first.id));
}

const connectedNow = (domains: OwnDomain[]) => new Set(domains.filter(isConnected).map((domain) => domain.base));

/**
 * The site's main address follows the records. A domain is ready once
 * every one of its records is connected. The main one stays the main one
 * while it is ready; otherwise the first ready domain that shows the whole
 * site takes over, and the starter address when there is none.
 *
 * `before` is what was connected before this look, so a domain that has
 * just connected is announced once.
 */
async function settlePrimary(siteId: string, actorUserId: string | null, before: Set<string>): Promise<void> {
  const domains = await loadDomains(siteId);
  if (domains.every((domain) => domain.rows.every(isPlatformManaged))) return;
  const ready = domains.filter(isConnected);
  // A name the chair chose as the main address stays the main one: only they change it.
  const named = await siteDb(siteId, (tx) => tx.select({ id: schema.siteAddresses.id }).from(schema.siteAddresses).where(and(eq(schema.siteAddresses.isMain, true), isNotNull(schema.siteAddresses.label))).limit(1));
  const main = ready.find((domain) => domain.address?.isMain) ?? (named[0] ? null : (ready.find((domain) => domain.address?.shows !== "chair_page") ?? null));
  const arrived = ready.filter((domain) => !before.has(domain.base));
  const lost = domains.filter((domain) => !isConnected(domain) && before.has(domain.base));
  await siteDb(siteId, async (tx) => {
    await setPrimaryHostname(tx, domains, main);
    if (main || !named[0]) await setMainAddress(tx, siteId, main?.address?.id ?? null);
    for (const domain of [...arrived, ...lost]) {
      await recordAudit(
        {
          siteId,
          actorUserId,
          action: arrived.includes(domain) ? "domain.connected" : "domain.disconnected",
          targetType: "domain",
          targetId: domain.base,
        },
        tx,
      );
    }
  });
  forgetSiteCache();
  for (const domain of arrived) await notifyDomainLive(siteId, domain.base);
}

/** The same, after a change that is not about records. */
export async function settleMain(siteId: string, actorUserId: string): Promise<void> {
  await settlePrimary(siteId, actorUserId, connectedNow(await loadDomains(siteId)));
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
 * switches the site over once every record is connected. `addressId` names
 * one of several domains; without it, it is the first.
 */
export async function checkSiteDomain(input: {
  site: { id: string; slug: string };
  domain: string;
  actorUserId: string;
  addressId?: string;
}): Promise<SiteDomainView> {
  const parsed = parseDomain(input.domain);
  ensureAvailable();
  const current = pickDomain(await loadDomains(input.site.id), input.addressId);
  if (current?.rows.some(isPlatformManaged)) {
    throw new DomainError("This site uses the platform's main domain. It cannot be changed here.");
  }
  return registerDomain(input.site, parsed, input.actorUserId, { inPlaceOf: current });
}

/** Makes a domain the site's own and asks for each of its hostnames to be checked. */
const NO_OWN_DOMAIN = "Your own domain comes with a full account. Ask about upgrading on Add-ons.";

export async function registerDomain(
  site: { id: string; slug: string },
  parsed: ParsedDomain,
  actorUserId: string,
  how: { inPlaceOf: OwnDomain | null } | { beside: true },
): Promise<SiteDomainView> {
  ensureAvailable();
  // Asked here, whatever the screen showed: a free account brings no domain.
  const [account] = await platformDb().select({ level: schema.sites.accountLevel }).from(schema.sites).where(eq(schema.sites.id, site.id)).limit(1);
  if (!account || !levelAllows(account.level, "own_domain")) throw new DomainError(NO_OWN_DOMAIN);
  const provider = domainProvider();
  const target = provider.cnameTarget();
  const before = connectedNow(await loadDomains(site.id));

  const claimed = await claimDomain(site.id, parsed, actorUserId, how);
  await removeFromProvider(claimed.released);

  for (const { hostname, name } of parsed.hostnames) {
    const row = claimed.rows.find((r) => r.hostname === hostname)!;
    let state: ProviderHostname | null = null;
    try {
      if (row.cloudflareHostnameId) state = await provider.recheck(row.cloudflareHostnameId);
      state ??= await provider.create(hostname);
    } catch (error) {
      friendlyProvider(error);
    }
    await applyState(site.id, row, name, state, target);
  }

  await settlePrimary(site.id, actorUserId, before);
  return loadSiteDomain(site, claimed.addressId);
}

/**
 * Makes a domain the site's own, in place of the one before or beside it:
 * its address, and a row for each of its hostnames. All of it or none:
 * when another site or a dashboard holds any of them, the site keeps what
 * it had. Returns the domain's rows now, and the ones the site let go.
 */
async function claimDomain(
  siteId: string,
  parsed: ParsedDomain,
  actorUserId: string,
  how: { inPlaceOf: OwnDomain | null } | { beside: true },
): Promise<{ addressId: string; rows: DomainRow[]; released: DomainRow[] }> {
  try {
    const result = await siteDb(siteId, async (tx) => {
      // Two people adding a domain at once take turns, so the count below stays true.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${siteId}, 0))`);
      const wanted = parsed.hostnames.map((h) => h.hostname);
      const every = await tx.select().from(schema.siteDomains);
      const own = (await tx.select().from(schema.siteAddresses)).filter((a) => a.position > 0 && a.position <= MOST_DOMAINS);
      const replaced = "beside" in how ? null : how.inPlaceOf;
      const same = own.find((a) => a.baseDomain === parsed.base);
      if (same && ("beside" in how || (replaced && replaced.address?.id !== same.id)) && every.some((r) => r.siteAddressId === same.id)) {
        throw new DomainError(`${parsed.base} is already one of your domains.`);
      }
      if ("beside" in how && own.length >= MOST_DOMAINS) throw new DomainError("Your site has three domains, which is the most it can have. Remove one first.");

      const released = every.filter((r) => replaced?.rows.some((old) => old.id === r.id) && !wanted.includes(r.hostname));
      for (const row of released) await releaseRow(tx, siteId, row, actorUserId);
      const old = replaced?.address && replaced.address.id !== same?.id ? replaced.address : null;
      if (old) {
        await tx.delete(schema.siteAddresses).where(eq(schema.siteAddresses.id, old.id));
        await setMainAddress(tx, siteId, own.find((a) => a.isMain && a.id !== old.id)?.id ?? null);
      }

      let addressId = same?.id;
      if (!addressId) {
        const taken = own.filter((a) => a.id !== old?.id).map((a) => a.position);
        const position = old?.position ?? [1, 2, 3].find((place) => !taken.includes(place))!;
        const [made] = await tx.insert(schema.siteAddresses).values({ siteId, position, baseDomain: parsed.base }).returning({ id: schema.siteAddresses.id });
        addressId = made.id;
      }
      for (const hostname of wanted) {
        const row = every.find((r) => r.hostname === hostname);
        if (!row) {
          await tx.insert(schema.siteDomains).values({ siteId, hostname, siteAddressId: addressId });
          await recordAudit({ siteId, actorUserId, action: "domain.added", targetType: "domain", targetId: hostname }, tx);
        } else if (row.siteAddressId !== addressId) {
          await tx.update(schema.siteDomains).set({ siteAddressId: addressId }).where(eq(schema.siteDomains.id, row.id));
        }
      }
      return { addressId, rows: await tx.select().from(schema.siteDomains).where(eq(schema.siteDomains.siteAddressId, addressId)), released };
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
  const domains = await loadDomains(site.id);
  const before = connectedNow(domains);
  const due = domains.flatMap((domain) => domain.rows).filter(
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
    await settlePrimary(site.id, null, before);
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

/**
 * Lets one of the chair's domains go: the first, or the one named. The
 * site returns to its starter address, or to another domain it still has.
 */
export async function removeSiteDomain(input: {
  site: { id: string; slug: string };
  actorUserId: string;
  addressId?: string;
}): Promise<SiteDomainView> {
  const { site, actorUserId } = input;
  const domains = await loadDomains(site.id);
  const gone = pickDomain(domains, input.addressId);
  if (gone?.rows.some(isPlatformManaged)) {
    throw new DomainError("This site uses the platform's main domain. It cannot be changed here.");
  }
  await siteDb(site.id, async (tx) => {
    for (const row of gone?.rows ?? []) await releaseRow(tx, site.id, row, actorUserId);
    if (gone?.address) await tx.delete(schema.siteAddresses).where(eq(schema.siteAddresses.id, gone.address.id));
    if (!gone || gone.address?.isMain) await setMainAddress(tx, site.id, null);
  });
  forgetSiteCache();
  if (gone) await removeFromProvider(gone.rows);
  // Another domain that is ready takes over as the main one.
  if (domains.length > 1) await settlePrimary(site.id, actorUserId, connectedNow(domains));
  return loadSiteDomain(site);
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
  addressId?: string;
}): Promise<AddRecordsResult> {
  const { site, actorUserId } = input;
  const token = await getIntegrationSecret(site.id, "cloudflare");
  if (!token) throw new DomainError("Connect Cloudflare under Integrations first.");

  const domain = pickDomain(await loadDomains(site.id), input.addressId);
  const rows = (domain?.rows ?? []).filter((r) => !isPlatformManaged(r));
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
  const view = await checkSiteDomain({ site, domain: base, actorUserId, addressId: input.addressId });
  return { view, added, conflicts };
}
