import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * An address somebody typed is fetched only through fetchOutside
 * (src/server/services/outside-fetch.ts), which refuses private addresses,
 * checks every redirect and holds its size and time limits. Anything else
 * that talks to the network talks to one fixed service's own address.
 */
const ROOT = path.resolve(__dirname, "../..");

/** Each place allowed to open a connection itself, and the only hosts it names. */
const FIXED_SERVICES: Record<string, RegExp> = {
  "src/server/services/outside-fetch.ts": /./,
  "src/server/services/chair-services.ts": /^https:\/\/api\.(sendgrid|cloudflare)\.com\//,
  "src/server/services/ai-writers.ts": /^https:\/\/api\.openai\.com\//,
  "src/server/services/slack.ts": /^https:\/\/(slack\.com\/api|hooks\.slack\.com\/services)\//,
  "src/server/services/payments.ts": /^https:\/\/api\.stripe\.com\/v1/,
};

function walk(dir: string, found: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, found);
    else if (/\.(ts|tsx)$/.test(name)) found.push(full);
  }
  return found;
}

describe("addresses from outside", () => {
  it("are fetched only through fetchOutside, or are a fixed service's own address", () => {
    const problems: string[] = [];
    for (const file of walk(path.join(ROOT, "src"))) {
      const name = path.relative(ROOT, file).split(path.sep).join("/");
      const text = readFileSync(file, "utf8");
      const calls = [...text.matchAll(/\b(?:fetch|https?\.request|https?\.get)\(\s*(`[^`]*`|"[^"]*"|'[^']*'|[^,)]*)/g)];
      for (const [, target] of calls) {
        const allowed = FIXED_SERVICES[name];
        const literal = target.replace(/^[`"']|[`"']$/g, "");
        if (!allowed || !allowed.test(literal)) problems.push(`${name}: ${target.trim().slice(0, 60)}`);
      }
    }
    expect(problems).toEqual([]);
  });
});
