import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { AccountLevel } from "@/features/access/levels";
import { FEATURES, integrationFeatureKey, type FeatureDefault } from "@/features/access/registry";
import { platformDb, schema } from "@/server/db/client";
import { platformSenders } from "@/server/env";
import { getFeaturesForSites, listIntegrations } from "@/server/features";
import { publicFilePath } from "@/server/files";
import type { DomainStage } from "@/server/services/domains";
import { starterAddress } from "@/server/tenancy/sites";
import { normalizeDashboardPreferences, type DashboardPreferences } from "@/ui/dashboard-prefs";

/**
 * Everything the super admin's "All chair sites" screen shows. These
 * queries cross sites on purpose; the page that calls them has already
 * proved the viewer is the super admin.
 */

export type AdminSite = {
  id: string;
  slug: string;
  name: string;
  /** The address shown as the column heading: own domain, else starter address. */
  address: string;
  /** "Clarence Williams" or "Jane Doe & John Roe". */
  chairs: string;
  /** False while the site has no chair and nobody invited to be one. */
  hasChair: boolean;
  /** Per-site dashboard and left-hand menu preferences. */
  dashboardPrefs: DashboardPreferences;
  /** Free, Paid or Complimentary. */
  level: AccountLevel;
};

export type FeatureRow = {
  key: string;
  name: string;
  description: string;
  startsWith: FeatureDefault;
  needsVerifiedTaGroup: boolean;
  /** site id -> on/off */
  states: Record<string, boolean>;
};

/** One Trusted Advisor group to verify, or one site that has none yet. */
export type TaRow = {
  site: AdminSite;
  /** Null for a site with no Trusted Advisor group. */
  groupId: string | null;
  /** The group's Vistage name or number: the super admin checks it with Vistage. */
  groupName: string | null;
  /** The chairs who lead the group, by name. */
  groupChairs: string;
  status: "none" | "requested" | "verified";
  requestedAt: Date | null;
  verifiedAt: Date | null;
  howVerified: string | null;
  pageOn: boolean;
};

export type ProgramPdfRow = {
  programId: string;
  programName: string;
  file: { name: string; href: string; isLink: boolean } | null;
};

export type AdminDomainRow = {
  siteId: string;
  siteSlug: string;
  siteName: string;
  starterAddress: string;
  hostname: string | null;
  status: "starter" | "pending" | "active" | "failed" | "removed";
  stage: DomainStage | "starter";
  isPrimary: boolean;
  cloudflareHostnameId: string | null;
  detail: string | null;
  lastCheckedAt: string | null;
};

export type WaitingChairRow = {
  invitationId: string;
  siteName: string;
  address: string;
  /** The chair's name, or their email address. */
  who: string;
  email: string;
  role: "chair" | "co_chair";
  sentAt: Date;
  expired: boolean;
};

/**
 * Chairs and co-chairs invited to a site who have not signed in yet: the
 * sites All chair sites shows as "(invited)". Each can be sent a new link.
 */
export async function loadWaitingChairs(sites: AdminSite[], now: Date = new Date()): Promise<WaitingChairRow[]> {
  if (sites.length === 0) return [];
  const rows = await platformDb()
    .select()
    .from(schema.invitations)
    .where(
      and(
        inArray(schema.invitations.siteId, sites.map((site) => site.id)),
        inArray(schema.invitations.status, ["pending", "expired"]),
        inArray(schema.invitations.role, ["chair", "co_chair"]),
      ),
    )
    .orderBy(asc(schema.invitations.createdAt));
  return rows.map((row) => {
    const site = sites.find((candidate) => candidate.id === row.siteId)!;
    return {
      invitationId: row.id,
      siteName: site.name,
      address: site.address,
      who: row.name || row.email,
      email: row.email,
      role: row.role === "co_chair" ? "co_chair" : "chair",
      sentAt: row.createdAt,
      expired: row.status === "expired" || (row.expiresAt !== null && row.expiresAt <= now),
    };
  });
}

/** Every chair site, oldest first. The platform's own site is not one, so it is left out. */
export async function loadAdminSites(): Promise<AdminSite[]> {
  const db = platformDb();
  const sites = await db.select().from(schema.sites).where(eq(schema.sites.kind, "chair")).orderBy(asc(schema.sites.createdAt));
  if (sites.length === 0) return [];
  const ids = sites.map((s) => s.id);

  const [domains, members, pending] = await Promise.all([
    db
      .select()
      .from(schema.siteDomains)
      .where(
        and(
          inArray(schema.siteDomains.siteId, ids),
          eq(schema.siteDomains.status, "active"),
          eq(schema.siteDomains.isPrimary, true),
        ),
      ),
    db
      .select({
        siteId: schema.siteMembers.siteId,
        role: schema.siteMembers.role,
        email: schema.users.email,
        firstName: schema.users.firstName,
        lastName: schema.users.lastName,
        profileFirst: schema.chairProfiles.firstName,
        profileLast: schema.chairProfiles.lastName,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(
        and(
          inArray(schema.siteMembers.siteId, ids),
          eq(schema.siteMembers.status, "active"),
          inArray(schema.siteMembers.role, ["chair", "co_chair"]),
        ),
      )
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
    db
      .select({
        siteId: schema.invitations.siteId,
        name: schema.invitations.name,
        email: schema.invitations.email,
      })
      .from(schema.invitations)
      .where(
        and(
          inArray(schema.invitations.siteId, ids),
          // Waiting until they sign in, expired or not: the same rule Chair outreach uses for Invited.
          inArray(schema.invitations.status, ["pending", "expired"]),
          inArray(schema.invitations.role, ["chair", "co_chair"]),
        ),
      ),
  ]);

  return sites.map((site) => {
    const names = members
      .filter((m) => m.siteId === site.id)
      .map((m) => {
        const fromProfile = [m.profileFirst, m.profileLast].filter(Boolean).join(" ").trim();
        const fromUser = [m.firstName, m.lastName].filter(Boolean).join(" ").trim();
        return fromProfile || fromUser || m.email;
      });
    const invited = pending
      .filter((p) => p.siteId === site.id)
      .map((p) => `${p.name || p.email} (invited)`);
    return {
      id: site.id,
      slug: site.slug,
      name: site.name,
      address: domains.find((d) => d.siteId === site.id)?.hostname ?? starterAddress(site.slug),
      chairs: [...names, ...invited].join(" & ") || "No chair yet",
      hasChair: names.length + invited.length > 0,
      dashboardPrefs: normalizeDashboardPreferences(site.dashboardPrefs),
      level: site.accountLevel,
    };
  });
}

export async function loadFeatureAccess(sites: AdminSite[]): Promise<FeatureRow[]> {
  const [bySite, catalogue] = await Promise.all([
    getFeaturesForSites(sites.map((s) => s.id)),
    listIntegrations(),
  ]);
  const states = (key: string) =>
    // The switch as it was set: the table says separately when a site's account level holds it back.
    Object.fromEntries(sites.map((s) => [s.id, bySite.get(s.id)?.switched[key] === true]));

  const rows: FeatureRow[] = FEATURES.map((feature) => ({
    key: feature.key,
    name: feature.name,
    description: feature.description,
    startsWith: feature.startsWith,
    needsVerifiedTaGroup: "needsVerifiedTaGroup" in feature && feature.needsVerifiedTaGroup === true,
    states: states(feature.key),
  }));
  for (const integration of catalogue) {
    const key = integrationFeatureKey(integration.key);
    rows.push({
      key,
      name: integration.switchName,
      description: integration.switchDescription,
      startsWith: "off",
      needsVerifiedTaGroup: false,
      states: states(key),
    });
  }
  return rows;
}

export async function loadTaRows(sites: AdminSite[]): Promise<TaRow[]> {
  if (sites.length === 0) return [];
  const db = platformDb();
  const siteIds = sites.map((s) => s.id);
  const [groups, leaders, bySite] = await Promise.all([
    db
      .select({ group: schema.groups, verification: schema.groupVerifications })
      .from(schema.groups)
      .leftJoin(schema.groupVerifications, eq(schema.groupVerifications.groupId, schema.groups.id))
      .where(and(inArray(schema.groups.siteId, siteIds), eq(schema.groups.programId, "ta")))
      .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt)),
    db
      .select({
        groupId: schema.groupChairs.groupId,
        first: schema.chairProfiles.firstName,
        last: schema.chairProfiles.lastName,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
        email: schema.users.email,
      })
      .from(schema.groupChairs)
      .innerJoin(schema.siteMembers, and(eq(schema.siteMembers.id, schema.groupChairs.memberId), eq(schema.siteMembers.status, "active")))
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(inArray(schema.groupChairs.siteId, siteIds))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
    getFeaturesForSites(siteIds),
  ]);
  const nameOf = (row: (typeof leaders)[number]) =>
    [row.first, row.last].filter(Boolean).join(" ").trim() || [row.userFirst, row.userLast].filter(Boolean).join(" ").trim() || row.email;
  return sites.flatMap((site): TaRow[] => {
    const pageOn = bySite.get(site.id)?.all.trusted_advisors === true;
    const mine = groups.filter((row) => row.group.siteId === site.id);
    if (mine.length === 0) {
      return [{ site, groupId: null, groupName: null, groupChairs: "", status: "none", requestedAt: null, verifiedAt: null, howVerified: null, pageOn }];
    }
    return mine.map(({ group, verification }) => ({
      site,
      groupId: group.id,
      groupName: group.internalName || group.publicName || "Trusted Advisor group",
      groupChairs: leaders
        .filter((row) => row.groupId === group.id)
        .map(nameOf)
        .join(" & "),
      status: verification?.status ?? "none",
      requestedAt: verification?.requestedAt ?? null,
      verifiedAt: verification?.verifiedAt ?? null,
      howVerified: verification?.howVerified ?? null,
      pageOn,
    }));
  });
}

export async function loadAdminDomains(sites: AdminSite[]): Promise<AdminDomainRow[]> {
  if (sites.length === 0) return [];
  const domainRows = await platformDb()
    .select()
    .from(schema.siteDomains)
    .where(inArray(schema.siteDomains.siteId, sites.map((s) => s.id)))
    .orderBy(asc(schema.siteDomains.createdAt), asc(schema.siteDomains.hostname));

  const out: AdminDomainRow[] = [];
  for (const site of sites) {
    const mine = domainRows.filter((d) => d.siteId === site.id);
    if (mine.length === 0) {
      out.push({
        siteId: site.id,
        siteSlug: site.slug,
        siteName: site.name,
        starterAddress: starterAddress(site.slug),
        hostname: null,
        status: "starter",
        stage: "starter",
        isPrimary: false,
        cloudflareHostnameId: null,
        detail: null,
        lastCheckedAt: null,
      });
      continue;
    }
    for (const row of mine) {
      const cname = row.records.find((r) => r.type === "CNAME");
      const stage: DomainStage =
        cname?.stage ??
        (row.status === "active" ? "live" : row.status === "failed" ? "failed" : "pending_dns");
      out.push({
        siteId: site.id,
        siteSlug: site.slug,
        siteName: site.name,
        starterAddress: starterAddress(site.slug),
        hostname: row.hostname,
        status: row.status,
        stage,
        isPrimary: row.isPrimary,
        cloudflareHostnameId: row.cloudflareHostnameId,
        detail: cname?.detail ?? null,
        lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
      });
    }
  }
  return out;
}

export async function loadProgramPdfs(): Promise<ProgramPdfRow[]> {
  const rows = await platformDb()
    .select({ program: schema.programs, file: schema.files })
    .from(schema.programs)
    .leftJoin(schema.files, eq(schema.files.id, schema.programs.defaultPdfFileId))
    .where(eq(schema.programs.hasProgram, true))
    .orderBy(asc(schema.programs.sort));
  return rows.map(({ program, file }) => ({
    programId: program.id,
    programName: program.name,
    file: file
      ? { name: file.filename, href: publicFilePath(file), isLink: Boolean(file.sourceUrl) }
      : null,
  }));
}

export function loadPlatformEmail() {
  const senders = platformSenders();
  return [
    { address: senders.chairInvite, use: "Invitations to chairs, sent from Chair outreach." },
    {
      address: senders.invite,
      use: "Every other invitation: co-chairs, assistants, Trusted Advisors and speakers.",
    },
    {
      address: senders.noreply,
      use: "Anything that needs no reply, such as a notice that a new guest or lead has arrived.",
    },
  ];
}
