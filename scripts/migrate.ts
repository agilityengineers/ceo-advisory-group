/**
 * Brings the database up to date. Run on every publish, before the app
 * starts: `npm run db:migrate`.
 *
 *  1. Applies the SQL migrations in ./drizzle.
 *  2. Adds the reference data the platform needs (programs, integrations).
 *  3. Creates the first chair site if there is none yet.
 *  4. Creates the platform's own site, on the main domain, if there is none yet.
 */
import { config } from "dotenv";

// The same file the app reads on a developer machine; real settings win.
config({ path: [".env.local", ".env"], quiet: true });
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");

  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  } finally {
    await pool.end();
  }

  const { ensureFirstSite, ensureMainSite, ensureReferenceData } = await import("../src/server/bootstrap");
  const { closeDb } = await import("../src/server/db/client");
  try {
    await ensureReferenceData();
    // A setting left empty, as the example file leaves some, counts as not set.
    const setting = (name: string, otherwise: string) => process.env[name]?.trim() || otherwise;
    await ensureFirstSite({
      slug: setting("FIRST_SITE_SLUG", "clarence-williams"),
      name: setting("FIRST_SITE_NAME", "CEO Advisory Group"),
    });
    await ensureMainSite({ name: setting("MAIN_SITE_NAME", "CEO Advisory Group") });
  } finally {
    await closeDb();
  }
  console.log("Database is up to date.");
}

main().catch((error) => {
  console.error("Migration failed:", error);
  process.exit(1);
});
