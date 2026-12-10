import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { LAUNCH_INTEGRATIONS } from "@/features/access/registry";
import { PROGRAMS } from "@/features/programs/programs.data";
import { platformDb, schema } from "@/server/db/client";
import { env, superAdminEmails } from "@/server/env";

/**
 * Data the platform cannot run without. Safe to run on every publish:
 * each step only adds what is missing and never overwrites an edit.
 */

/** The programs and the three launch integrations. */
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
}

/**
 * The first site: the super admin's own, which answers on the platform's
 * main domain. The super admin email addresses are invited to it as
 * chairs, so the first sign-in lands in a working dashboard.
 */
export async function ensureFirstSite(input: { slug: string; name: string }) {
  const db = platformDb();
  const root = env().PLATFORM_ROOT_DOMAIN;

  const existing = await db.select().from(schema.sites).limit(1);
  if (existing[0]) return existing[0];

  return db.transaction(async (tx) => {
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
