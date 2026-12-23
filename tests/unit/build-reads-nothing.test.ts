import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A publish builds the app first and brings the database up to date after
 * (.replit), so the build may never read the database. Next.js tries a
 * route named like a page list or a robots file once while it builds,
 * with a made-up address, unless the file says it is worked out only when
 * asked for. No layout says it for them.
 */
const APP = path.resolve(__dirname, "../../src/app");
const TRIED_BY_THE_BUILD = /^(sitemap\.xml|robots\.txt|manifest\.webmanifest|favicon\.ico)$/;

const routes = readdirSync(APP, { recursive: true, encoding: "utf8" }).filter((file) => path.basename(file) === "route.ts" && TRIED_BY_THE_BUILD.test(path.basename(path.dirname(file))));

describe("the build reads no database", () => {
  it("finds the page lists and robots files", () => {
    expect(routes.length).toBeGreaterThanOrEqual(4);
  });

  it.each(routes)("%s is worked out only when somebody asks for it", (file) => {
    expect(readFileSync(path.join(APP, file), "utf8")).toMatch(/^export const dynamic = "force-dynamic";$/m);
  });
});
