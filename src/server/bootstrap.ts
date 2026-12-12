import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { LAUNCH_INTEGRATIONS } from "@/features/access/registry";
import { FIRST_SITE_CHAIR, firstSiteSettings } from "@/features/front-page/settings";
import { PROGRAMS } from "@/features/programs/programs.data";
import { ensureStartingAddOns } from "@/server/add-ons";
import { platformDb, schema } from "@/server/db/client";
import { env, superAdminEmails } from "@/server/env";

/**
 * Data the platform cannot run without. Safe to run on every publish:
 * each step only adds what is missing and never overwrites an edit.
 */

/** The programs, the three launch integrations and the add-ons the platform starts with. */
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
}

/**
 * The first site: the super admin's own, which answers on the platform's
 * main domain. The super admin email addresses are invited to it as
 * chairs, so the first sign-in lands in a working dashboard.
 *
 * Its front page starts as the owner's current site, as drawn in
 * Main.dc.html: the Classic template with its videos, newsletter feed and
 * footer, and the chair's profile carried on the first invitation until
 * they sign in.
 */
export async function ensureFirstSite(input: { slug: string; name: string }) {
  const db = platformDb();
  const root = env().PLATFORM_ROOT_DOMAIN;

  const existing = await db.select().from(schema.sites).orderBy(asc(schema.sites.createdAt)).limit(1);
  if (existing[0]) {
    await ensureFirstSiteContent(existing[0].id);
    return existing[0];
  }

  const site = await db.transaction(async (tx) => {
    const created = await tx.insert(schema.sites).values({ slug: input.slug, name: input.name }).returning();
    const site = created[0];
    await tx.insert(schema.siteEmailSettings).values({ siteId: site.id });
    await tx.insert(schema.taVerifications).values({ siteId: site.id });
    // The main domain and its www form both show this site.
    const now = new Date();
    await tx.insert(schema.siteDomains).values([
      { siteId: site.id, hostname: root, status: "active", isPrimary: true, activatedAt: now },
      { siteId: site.id, hostname: `www.${root}`, status: "active", isPrimary: false, activatedAt: now },
    ]);
    for (const email of superAdminEmails()) {
      await tx.insert(schema.invitations).values({ siteId: site.id, email, role: "chair" });
    }
    return site;
  });
  await ensureFirstSiteContent(site.id);
  return site;
}

/**
 * Gives the first site its starting front page and its chair's starting
 * profile. Only fills what is missing: a front page that exists, or a
 * profile that has been written, is left alone.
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
