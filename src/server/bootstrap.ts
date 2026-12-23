import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { FEATURES, LAUNCH_INTEGRATIONS, MAIN_SITE_FEATURES } from "@/features/access/registry";
import { FIRST_SITE_CHAIR, firstSiteSettings, mainSiteSettings } from "@/features/front-page/settings";
import { PROGRAMS } from "@/features/programs/programs.data";
import { ensureStartingAddOns } from "@/server/add-ons";
import { ensureStartingDashboards } from "@/server/dashboards";
import { platformDb, schema } from "@/server/db/client";
import { env, superAdminEmails } from "@/server/env";
import { forgetSiteCache, type SiteRecord } from "@/server/tenancy/sites";
import { MAIN_SITE_SLUGS } from "@/server/tenancy/slugs";

/**
 * Data the platform cannot run without. Safe to run on every publish:
 * each step only adds what is missing and never overwrites an edit.
 */

/** The programs, the launch integrations, the add-ons and the dashboards the platform starts with. */
export async function ensureReferenceData() {
  const db = platformDb();
  for (const [index, program] of PROGRAMS.entries()) {
    await db
      .insert(schema.programs)
      .values({
        id: program.id,
        name: program.name,
        short: program.short,
        label: program.label,
        headline: program.headline,
        lead: program.lead,
        who: program.who,
        format: program.format,
        blurb: program.blurb,
        exploreUrl: program.url,
        hasProgram: program.hasProgram,
        askRevenue: program.askRevenue,
        guestForm: program.guestForm,
        sort: index,
      })
      .onConflictDoNothing();
  }
  for (const integration of LAUNCH_INTEGRATIONS) {
    await db
      .insert(schema.integrations)
      .values({ ...integration })
      .onConflictDoNothing();
  }
  await ensureStartingAddOns();
  await ensureStartingDashboards();
}

/**
 * The first chair site: the super admin's own, as a Vistage chair. It
 * answers on its starter address, `<slug>.<main domain>`; the main domain
 * itself belongs to the platform's own site (see ensureMainSite). The
 * super admin email addresses are invited to it as chairs, so the first
 * sign-in lands in a working dashboard.
 *
 * Its front page starts as the owner's current site, as drawn in
 * Main.dc.html: the Classic template with its videos, newsletter feed and
 * footer, and the chair's profile carried on the first invitation until
 * they sign in.
 */
export async function ensureFirstSite(input: { slug: string; name: string }) {
  const db = platformDb();

  const existing = await db
    .select()
    .from(schema.sites)
    .where(eq(schema.sites.kind, "chair"))
    .orderBy(asc(schema.sites.createdAt))
    .limit(1);
  if (existing[0]) {
    await ensureFirstSiteContent(existing[0].id);
    return existing[0];
  }

  const site = await db.transaction(async (tx) => {
    const created = await tx.insert(schema.sites).values({ slug: input.slug, name: input.name }).returning();
    const site = created[0];
    // Replies to the email this site sends in its chair's name go to his Vistage address.
    await tx.insert(schema.siteEmailSettings).values({ siteId: site.id, replyTo: FIRST_SITE_CHAIR.publicEmail });
    for (const email of superAdminEmails()) {
      await tx.insert(schema.invitations).values({ siteId: site.id, email, role: "chair" });
    }
    return site;
  });
  await ensureFirstSiteContent(site.id);
  return site;
}

/**
 * The platform's own site: what a visitor to the main domain sees. It
 * names no chair. Somebody who asks for a CEO interview there lands on
 * its Guests & leads board, and the super admin chooses the chair they go
 * to (src/features/admin/main-site).
 *
 * It is made once. An earlier version showed the first chair site on the
 * main domain, so the main domain and its www form are moved here from
 * whichever site held them; that site keeps its starter address. Nothing
 * here runs again once the site exists, so a later edit is never undone.
 */
export async function ensureMainSite(input: { name: string }): Promise<SiteRecord> {
  const db = platformDb();
  const root = env().PLATFORM_ROOT_DOMAIN;

  const existing = await db.select().from(schema.sites).where(eq(schema.sites.kind, "main")).limit(1);
  if (existing[0]) return existing[0];

  const site = await db.transaction(async (tx) => {
    const taken = await tx
      .select({ slug: schema.sites.slug })
      .from(schema.sites)
      .where(inArray(schema.sites.slug, [...MAIN_SITE_SLUGS]));
    const slug = MAIN_SITE_SLUGS.find((candidate) => !taken.some((row) => row.slug === candidate));
    if (!slug) throw new Error("Every name kept for the main site is in use by another site.");

    // Never a blank name, whatever the settings held.
    const created = await tx.insert(schema.sites).values({ slug, name: input.name.trim() || "CEO Advisory Group", kind: "main" }).returning();
    const site = created[0];
    await tx.insert(schema.siteEmailSettings).values({ siteId: site.id });

    // Only what a site with no chair can use: its front page and its board.
    const off = FEATURES.filter((feature) => feature.startsWith !== "always_on" && !MAIN_SITE_FEATURES.includes(feature.key));
    await tx.insert(schema.siteFeatures).values(off.map((feature) => ({ siteId: site.id, featureKey: feature.key, enabled: false })));

    const settings = mainSiteSettings();
    await tx.insert(schema.siteFrontPages).values({ siteId: site.id, draft: settings, published: settings, publishedAt: new Date() });

    // The main domain and its www form show this site from now on. A site
    // that held them goes back to its starter address.
    const now = new Date();
    const hostnames = [root, `www.${root}`];
    const held = await tx
      .select({ addressId: schema.siteDomains.siteAddressId, siteId: schema.siteDomains.siteId })
      .from(schema.siteDomains)
      .where(inArray(schema.siteDomains.hostname, hostnames));
    await tx.update(schema.siteAddresses).set({ isMain: false }).where(eq(schema.siteAddresses.siteId, site.id));
    const [address] = await tx
      .insert(schema.siteAddresses)
      .values({ siteId: site.id, position: 1, baseDomain: root, isMain: true })
      .returning({ id: schema.siteAddresses.id });
    for (const [hostname, isPrimary] of [
      [root, true],
      [`www.${root}`, false],
    ] as const) {
      await tx
        .insert(schema.siteDomains)
        .values({ siteId: site.id, siteAddressId: address.id, hostname, status: "active", isPrimary, activatedAt: now })
        .onConflictDoUpdate({
          target: schema.siteDomains.hostname,
          set: { siteId: site.id, siteAddressId: address.id, status: "active", isPrimary },
        });
    }
    const left = held.flatMap((row) => (row.addressId ? [row.addressId] : []));
    if (left.length > 0) {
      await tx.delete(schema.siteAddresses).where(inArray(schema.siteAddresses.id, left));
      await tx
        .update(schema.siteAddresses)
        .set({ isMain: true, shows: "site", memberId: null })
        .where(and(inArray(schema.siteAddresses.siteId, held.map((row) => row.siteId)), eq(schema.siteAddresses.position, 0)));
    }
    return site;
  });
  // The addresses that moved must stop showing the site they left.
  forgetSiteCache();
  return site;
}

/**
 * Gives the first chair site its starting front page and its chair's
 * starting profile. Only fills what is missing: a front page that exists,
 * or a profile that has been written, is left alone.
 */
export async function ensureFirstSiteContent(siteId: string) {
  const db = platformDb();
  const settings = firstSiteSettings();
  await db
    .insert(schema.siteFrontPages)
    .values({ siteId, draft: settings, published: settings, publishedAt: new Date() })
    .onConflictDoNothing();

  const owner = superAdminEmails()[0];
  if (!owner) return;

  // Not signed in yet: the profile waits on their invitation.
  const invited = await db
    .select()
    .from(schema.invitations)
    .where(
      and(
        eq(schema.invitations.siteId, siteId),
        eq(schema.invitations.email, owner),
        eq(schema.invitations.status, "pending"),
        eq(schema.invitations.role, "chair"),
      ),
    )
    .limit(1);
  if (invited[0] && !invited[0].meta.profile) {
    await db
      .update(schema.invitations)
      .set({ meta: { ...invited[0].meta, profile: FIRST_SITE_CHAIR } })
      .where(eq(schema.invitations.id, invited[0].id));
  }

  // Already signed in, on a site made before the front page existed: fill an empty profile.
  const member = await db
    .select({ id: schema.siteMembers.id })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .where(
      and(
        eq(schema.siteMembers.siteId, siteId),
        eq(schema.users.email, owner),
        eq(schema.siteMembers.status, "active"),
        inArray(schema.siteMembers.role, ["chair", "co_chair"]),
      ),
    )
    .limit(1);
  if (member[0]) {
    await db
      .insert(schema.chairProfiles)
      .values({ siteId, memberId: member[0].id, ...FIRST_SITE_CHAIR })
      .onConflictDoNothing();
  }
}

/** True when a site has at least one active chair or co-chair. */
export async function siteHasChair(siteId: string): Promise<boolean> {
  const rows = await platformDb()
    .select({ id: schema.siteMembers.id })
    .from(schema.siteMembers)
    .where(
      and(
        eq(schema.siteMembers.siteId, siteId),
        eq(schema.siteMembers.status, "active"),
        inArray(schema.siteMembers.role, ["chair", "co_chair"]),
      ),
    )
    .limit(1);
  return rows.length > 0;
}
