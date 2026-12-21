/**
 * Chair pages whose story repeats what "How I run my group" says: the
 * monthly meetings, one-to-ones, accountability.
 *
 *   npm run chair-pages:report
 *
 * It only reads. For each chair whose story covers one of those, it prints
 * the page, what the story repeats, whether "How I run my group" is
 * written, and a suggested shorter story with those sentences taken out.
 * Nothing is changed: the chair, or the owner with the chair's agreement,
 * pastes the suggestion into "Your story" on the Chair page screen.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const { and, asc, eq, inArray } = await import("drizzle-orm");
  const { platformDb, schema, closeDb } = await import("../src/server/db/client");
  const { storyRepeats, trimmedStory } = await import("../src/features/chair-page/rules");
  const db = platformDb();

  const rows = await db
    .select({
      site: schema.sites.name,
      siteSlug: schema.sites.slug,
      page: schema.chairPages,
      first: schema.chairProfiles.firstName,
      last: schema.chairProfiles.lastName,
      email: schema.users.email,
    })
    .from(schema.chairPages)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.chairPages.siteId))
    .innerJoin(schema.siteMembers, eq(schema.siteMembers.id, schema.chairPages.memberId))
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"]), eq(schema.chairPages.mode, "own")))
    .orderBy(asc(schema.sites.slug), asc(schema.chairPages.slug));

  const lines: string[] = [];
  let found = 0;
  for (const row of rows) {
    const story = row.page.story ?? "";
    const repeats = storyRepeats(story);
    if (repeats.length === 0) continue;
    found += 1;
    const name = [row.first, row.last].filter(Boolean).join(" ") || row.email;
    lines.push(`${name}, ${row.site}: ${row.siteSlug} /chair/${row.page.slug}`);
    lines.push(`  The story mentions ${repeats.join(", ")}.`);
    lines.push(`  How I run my group: ${(row.page.approach ?? "").trim() ? "written" : "empty, so the story may be the only place this is said"}.`);
    lines.push("  Suggested story:");
    for (const paragraph of trimmedStory(story).split("\n\n")) lines.push(`    ${paragraph}`, "");
  }
  lines.unshift(found === 0 ? "No chair's story repeats how their group runs." : `${found} chair page${found === 1 ? "" : "s"} to look at.`, "");
  process.stdout.write(`${lines.join("\n")}\n`);
  await closeDb();
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
