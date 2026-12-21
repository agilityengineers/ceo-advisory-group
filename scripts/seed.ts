/**
 * Sample data for a developer machine: two extra chair sites in different
 * states, so every state of the super admin screen can be seen.
 * Never run against production: `npm run db:seed`.
 */
import { config } from "dotenv";

// The same file the app reads on a developer machine; real settings win.
config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  if (process.env.NODE_ENV === "production") throw new Error("The sample data is not for production.");
  const { eq } = await import("drizzle-orm");
  const { platformDb, schema, closeDb } = await import("../src/server/db/client");
  const db = platformDb();

  const add = async (slug: string, name: string, chair: { name: string; email: string }) => {
    const found = await db.select().from(schema.sites).where(eq(schema.sites.slug, slug)).limit(1);
    if (found[0]) return found[0];
    const [site] = await db.insert(schema.sites).values({ slug, name }).returning();
    await db.insert(schema.siteEmailSettings).values({ siteId: site.id });
    await db
      .insert(schema.invitations)
      .values({ siteId: site.id, email: chair.email, name: chair.name, role: "chair" });
    return site;
  };

  const second = await add("northside", "Northside CEO Group", {
    name: "Sample Chair",
    email: "chair-two@example.com",
  });
  await add("lakeshore", "Lakeshore Leaders", { name: "Sample Chair Three", email: "chair-three@example.com" });

  // The second site has asked to have its Trusted Advisor group verified.
  const asked = await db.select({ id: schema.groups.id }).from(schema.groups).where(eq(schema.groups.siteId, second.id)).limit(1);
  if (!asked[0]) {
    const [group] = await db
      .insert(schema.groups)
      .values({ siteId: second.id, internalName: "TA 09999", publicName: "Northside Trusted Advisors", programId: "ta", linksTo: "advisors" })
      .returning();
    await db.insert(schema.groupVerifications).values({ groupId: group.id, siteId: second.id, status: "requested", requestedAt: new Date() });
  }

  await closeDb();
  console.log("Sample sites added: northside, lakeshore.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
