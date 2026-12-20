/**
 * After the step 18 migration: what each chair site's groups look like
 * now, and anything the chair should fix by hand.
 *
 *   npm run groups:report
 *
 * It only reads. For each chair site it lists:
 *   - each group, with its Vistage name or number, the name visitors see
 *     (or that it uses the generic wording), and who leads it;
 *   - groups the migration merged, because two chairs listed the same type;
 *   - published wording and page addresses that still name a group by its
 *     Vistage name or number. Nothing rewrites them: a live address that
 *     changes would break links already shared.
 *
 * The report names internal names: it is for the owner, not for visitors.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const { and, asc, eq } = await import("drizzle-orm");
  const { platformDb, schema, closeDb } = await import("../src/server/db/client");
  const { genericGroupName, mentionedInternalName } = await import("../src/features/groups/rules");
  const db = platformDb();

  const sites = await db.select().from(schema.sites).where(eq(schema.sites.kind, "chair")).orderBy(asc(schema.sites.slug));
  const lines: string[] = [];
  let toFix = 0;

  for (const site of sites) {
    lines.push(`${site.name} (${site.slug})`);
    const groups = await db
      .select({ group: schema.groups, short: schema.programs.short })
      .from(schema.groups)
      .leftJoin(schema.programs, eq(schema.programs.id, schema.groups.programId))
      .where(eq(schema.groups.siteId, site.id))
      .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt));
    const leaders = await db
      .select({ groupId: schema.groupChairs.groupId, first: schema.chairProfiles.firstName, last: schema.chairProfiles.lastName, email: schema.users.email })
      .from(schema.groupChairs)
      .innerJoin(schema.siteMembers, eq(schema.siteMembers.id, schema.groupChairs.memberId))
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(eq(schema.groupChairs.siteId, site.id));
    if (groups.length === 0) lines.push("  No groups.");
    for (const { group, short } of groups) {
      const type = short ?? group.customType ?? "";
      const led = leaders
        .filter((row) => row.groupId === group.id)
        .map((row) => [row.first, row.last].filter(Boolean).join(" ") || row.email)
        .join(" and ");
      lines.push(
        `  ${type || "Group"}: ${group.internalName || "no Vistage name or number"}. Visitors see: ${group.publicName || `${genericGroupName(type)} (no public name yet)`}. Led by ${led || "nobody"}.`,
      );
    }

    const merged = await db
      .select({ metadata: schema.auditLog.metadata })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.siteId, site.id), eq(schema.auditLog.action, "group.merged_by_migration")));
    for (const row of merged) {
      const names = Array.isArray(row.metadata.names) ? (row.metadata.names as string[]) : [];
      lines.push(`  Merged: several lists named the ${String(row.metadata.program)} type (${names.join(", ") || "no names"}). Split it by hand if these were different groups.`);
    }

    const names = groups.map(({ group }) => group.internalName).filter(Boolean);
    const check = (where: string, text: string) => {
      const found = mentionedInternalName(text, names);
      if (found) {
        toFix += 1;
        lines.push(`  To fix: ${where} names ${found}.`);
      }
    };
    const pages = [
      ...(await db.select({ slug: schema.meetingPages.slug, published: schema.meetingPages.published }).from(schema.meetingPages).where(eq(schema.meetingPages.siteId, site.id))).map(
        (row) => ({ where: `meeting page /meetings/${row.slug}`, slug: row.slug, published: row.published }),
      ),
      ...(await db.select({ slug: schema.landingPages.slug, published: schema.landingPages.published }).from(schema.landingPages).where(eq(schema.landingPages.siteId, site.id))).map(
        (row) => ({ where: `landing page /for/${row.slug}`, slug: row.slug, published: row.published }),
      ),
      ...(await db.select({ slug: schema.events.slug, published: schema.events.published }).from(schema.events).where(eq(schema.events.siteId, site.id))).map((row) => ({
        where: `event /events/${row.slug}`,
        slug: row.slug,
        published: row.published,
      })),
      ...(await db.select({ published: schema.advisorPages.published }).from(schema.advisorPages).where(eq(schema.advisorPages.siteId, site.id))).map((row) => ({
        where: "the Trusted Advisors page",
        slug: "",
        published: row.published,
      })),
      ...(await db.select({ published: schema.siteFrontPages.published }).from(schema.siteFrontPages).where(eq(schema.siteFrontPages.siteId, site.id))).map((row) => ({
        where: "the front page",
        slug: "",
        published: row.published as unknown,
      })),
    ];
    for (const page of pages) {
      if (page.slug) check(`the address of ${page.where}`, page.slug);
      if (page.published) check(`the published wording of ${page.where}`, JSON.stringify(page.published));
    }
    lines.push("");
  }

  lines.push(toFix === 0 ? "Nothing published names a group by its Vistage name or number." : `${toFix} place${toFix === 1 ? "" : "s"} to fix by hand.`);
  await closeDb();
  process.stdout.write(`${lines.join("\n")}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
