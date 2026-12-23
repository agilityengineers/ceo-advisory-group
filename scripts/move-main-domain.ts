/**
 * Go-live day, the last step: shows the owner's chair site on the main
 * domain, or puts the platform's own site back.
 *
 *   npm run main-domain:move -- clarence-williams          says what would happen, and changes nothing
 *   npm run main-domain:move -- clarence-williams --go     does it
 *   npm run main-domain:move -- --back --go                undoes it
 *
 * Visitors see the change within half a minute, with no publish. See
 * docs/go-live.md for what to check before and after.
 */
import { config } from "dotenv";

config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  const words = process.argv.slice(2);
  const go = words.includes("--go");
  const back = words.includes("--back");
  const named = words.filter((word) => !word.startsWith("--"));
  const unknown = words.filter((word) => word.startsWith("--") && word !== "--go" && word !== "--back");
  if (unknown.length > 0 || (back ? named.length > 0 : named.length !== 1)) {
    throw new Error("Name one site, such as clarence-williams, or use --back. Add --go to make the change.");
  }

  const { closeDb } = await import("../src/server/db/client");
  const { mainSiteSlug, moveMainDomain, planMainDomainMove } = await import("../src/server/main-domain");
  try {
    const slug = back ? await mainSiteSlug() : named[0];
    const plan = await planMainDomainMove(slug);
    if (plan.alreadyThere) {
      console.log(`${plan.domain} already shows ${plan.to.name} (${plan.to.slug}). Nothing to do.`);
      return;
    }
    console.log(`${plan.domain} and www.${plan.domain}`);
    if (plan.from) console.log(`  now show    ${plan.from.name} (${plan.from.slug}), which will be at ${plan.from.addressAfter}`);
    console.log(`  will show   ${plan.to.name} (${plan.to.slug}), now at ${plan.to.addressBefore}, which keeps working`);
    if (plan.problems.length > 0) {
      for (const problem of plan.problems) console.log(`  Not possible yet: ${problem}`);
      process.exitCode = 1;
      return;
    }
    if (!go) {
      console.log("Nothing was changed. Add --go to do it.");
      return;
    }
    await moveMainDomain(slug);
    console.log("Done. Visitors see it within half a minute.");
  } finally {
    await closeDb();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
