import { describe, expect, it } from "vitest";
import { clerkFrontendApi, contentSecurityPolicy, makeNonce, staticSecurityHeaders } from "@/server/security-headers";

/** A policy as a map of directive to sources. */
function parse(policy: string): Record<string, string[]> {
  return Object.fromEntries(
    policy.split(";").map((part) => {
      const [name, ...sources] = part.trim().split(/\s+/);
      return [name, sources];
    }),
  );
}

describe("the browser's rules for a page", () => {
  const site = parse(contentSecurityPolicy({ nonce: "abc123", appHost: false, clerkFrontendApi: null, development: false }));
  const app = parse(contentSecurityPolicy({ nonce: "abc123", appHost: true, clerkFrontendApi: "clerk.example.com", development: false }));

  it("lets a script run only with this request's nonce, and what it loads", () => {
    expect(site["script-src"]).toEqual(["'self'", "'nonce-abc123'", "'strict-dynamic'"]);
    expect(site["script-src"]).not.toContain("'unsafe-inline'");
    expect(site["script-src"]).not.toContain("'unsafe-eval'");
  });

  it("can never be framed, run a plugin, or change where its links point", () => {
    for (const policy of [site, app]) {
      expect(policy["frame-ancestors"]).toEqual(["'none'"]);
      expect(policy["object-src"]).toEqual(["'none'"]);
      expect(policy["base-uri"]).toEqual(["'self'"]);
      expect(policy["default-src"]).toEqual(["'self'"]);
      expect(policy["upgrade-insecure-requests"]).toEqual([]);
    }
  });

  it("frames only the video sites, on a chair's site", () => {
    expect(site["frame-src"]).toEqual(["https://www.youtube-nocookie.com", "https://player.vimeo.com"]);
    expect(site["connect-src"]).toEqual(["'self'"]);
  });

  it("lets a form hand over to a secure booking link, and nowhere insecure", () => {
    expect(site["form-action"]).toEqual(["'self'", "https:"]);
  });

  it("adds the sign-in service's own hosts on the app's address only", () => {
    expect(app["script-src"]).toEqual(expect.arrayContaining(["https://clerk.example.com", "https://challenges.cloudflare.com"]));
    expect(app["connect-src"]).toEqual(expect.arrayContaining(["https://clerk.example.com"]));
    expect(app["frame-src"]).toEqual(expect.arrayContaining(["https://www.youtube-nocookie.com", "https://challenges.cloudflare.com"]));
    expect(app["worker-src"]).toEqual(["'self'", "blob:"]);
    expect(site["script-src"].join(" ")).not.toContain("clerk");
  });

  it("allows eval only while developing, for React's error overlay", () => {
    const dev = parse(contentSecurityPolicy({ nonce: "n", appHost: false, clerkFrontendApi: null, development: true }));
    expect(dev["script-src"]).toContain("'unsafe-eval'");
    expect(dev["upgrade-insecure-requests"]).toBeUndefined();
  });

  it("makes a new nonce every time", () => {
    const nonces = new Set(Array.from({ length: 50 }, makeNonce));
    expect(nonces.size).toBe(50);
    for (const nonce of nonces) expect(nonce).toMatch(/^[A-Za-z0-9+/]{24}$/);
  });

  it("reads the sign-in service's address from its publishable key", () => {
    const key = `pk_test_${btoa("steady-toad-1.clerk.accounts.dev$")}`;
    expect(clerkFrontendApi(key)).toBe("steady-toad-1.clerk.accounts.dev");
    expect(clerkFrontendApi(`pk_live_${btoa("clerk.example.com$")}`)).toBe("clerk.example.com");
    expect(clerkFrontendApi(undefined)).toBeNull();
    expect(clerkFrontendApi(`pk_test_${btoa("evil.com; script-src *$")}`)).toBeNull();
  });
});

describe("what every response carries", () => {
  it("keeps HTTPS on for a year in production, and never on a developer's machine", () => {
    const production = Object.fromEntries(staticSecurityHeaders(true).map(({ key, value }) => [key, value]));
    expect(production["Strict-Transport-Security"]).toBe("max-age=31536000");
    expect(production["X-Content-Type-Options"]).toBe("nosniff");
    expect(production["X-Frame-Options"]).toBe("DENY");
    expect(production["Permissions-Policy"]).toContain("camera=()");
    const development = Object.fromEntries(staticSecurityHeaders(false).map(({ key, value }) => [key, value]));
    expect(development["Strict-Transport-Security"]).toBeUndefined();
  });
});
