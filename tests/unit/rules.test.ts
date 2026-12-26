import { createClerkRequest } from "@clerk/backend/internal";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { rebuildRequestForEdgeHost } from "@/proxy";
import {
  ASSISTANT_GRANTABLE,
  CAPABILITIES,
  capabilitiesFor,
  cleanGrants,
  memberCan,
  roleCan,
} from "@/server/auth/permissions";
import { decryptSecret, encryptSecret, lastFour } from "@/server/crypto";
import {
  classifyHost,
  directReplitAppRedirectUrl,
  EDGE_HOST_HEADER,
  EDGE_SECRET_HEADER,
  effectiveHost,
  hostingAddressSite,
  isAppPath,
  normalizeHost,
  redirectedStarterUrl,
  starterSlugFromHost,
} from "@/server/tenancy/host";
import { checkSlug, SLUG_REDIRECTS, slugify } from "@/server/tenancy/slugs";
import {
  LEGACY_STARTER_LEGAL,
  resolveLegalText,
  STANDARD_PRIVACY_POLICY,
  STANDARD_TERMS_OF_SERVICE,
} from "@/features/front-page/legal-defaults";
import { buildNav } from "@/ui/nav";

describe("roles", () => {
  it("gives a chair and a co-chair exactly the same permissions", () => {
    for (const capability of CAPABILITIES) {
      expect(roleCan("co_chair", capability), capability).toBe(roleCan("chair", capability));
    }
  });

  it("starts an assistant with group meeting pages and the Guests & leads board", () => {
    const allowed = CAPABILITIES.filter((c) => roleCan("assistant", c));
    expect(allowed).toEqual(["meetings.edit", "leads.work"]);
    // Nothing chosen yet means the same two screens.
    expect(capabilitiesFor("assistant", null)).toEqual(["meetings.edit", "leads.work"]);
    expect(capabilitiesFor("assistant", undefined)).toEqual(["meetings.edit", "leads.work"]);
  });

  it("gives an assistant exactly the screens their chair chose", () => {
    const chosen = ["meetings.edit", "leads.work", "front_page.edit", "site.team"];
    expect(memberCan("assistant", chosen, "front_page.edit")).toBe(true);
    expect(memberCan("assistant", chosen, "site.team")).toBe(true);
    expect(memberCan("assistant", chosen, "events.edit")).toBe(false);
    // A chair can also take a starting screen away.
    expect(memberCan("assistant", ["leads.work"], "meetings.edit")).toBe(false);
    expect(capabilitiesFor("assistant", [])).toEqual([]);
  });

  it("lets every dashboard screen be given to an assistant, and nothing else", () => {
    const everything = capabilitiesFor("assistant", [...CAPABILITIES, "made.up"]);
    expect([...everything].sort()).toEqual(CAPABILITIES.filter((c) => roleCan("chair", c)).sort());
    expect(ASSISTANT_GRANTABLE).toContain("site.settings");
    expect(ASSISTANT_GRANTABLE).toContain("site.team");
    // An advisor's own page is not a dashboard screen, and made-up names are dropped.
    expect(everything).not.toContain("advisor.self");
    expect(cleanGrants(["advisor.self", "made.up", "events.edit"])).toEqual(["events.edit"]);
  });

  it("ignores a stored list for every role but assistant", () => {
    expect(capabilitiesFor("advisor", ["site.settings", "site.team"])).toEqual(["advisor.self"]);
    expect(capabilitiesFor("co_chair", [])).toEqual(capabilitiesFor("chair", null));
    expect(memberCan("chair", [], "site.settings")).toBe(true);
  });

  it("limits a Trusted Advisor to their own page", () => {
    const allowed = CAPABILITIES.filter((c) => roleCan("advisor", c));
    expect(allowed).toEqual(["advisor.self"]);
  });
});

describe("sidebar", () => {
  const all = () => true;

  it("shows the four groups in the order drawn", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: true,
      taVerified: true,
      isSuperAdmin: true,
    });
    expect(nav.map((g) => g.label)).toEqual([
      "Set up your site",
      "Meetings & events",
      "Grow your group",
      "Super admin only",
    ]);
    expect(nav.flatMap((g) => g.links.map((l) => l.label))).toEqual([
      "Profile & integrations",
      "Front page",
      "Chair page",
      "Team & access",
      "Group meeting pages",
      "Events",
      "Speakers",
      "Guests & leads",
      "Landing pages",
      "Trusted Advisors",
      "Add-ons",
      "All chair sites",
      "Chair outreach",
      "Dashboards",
      "Main site",
      "Areas",
      "Plans & billing",
      "People",
      "Email",
    ]);
  });

  it("lists the four parts of Profile & integrations beneath its link", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: true,
      taVerified: true,
      isSuperAdmin: false,
    });
    const profile = nav[0].links[0];
    expect(profile.parts).toEqual([
      { href: "/dashboard/alpha/profile#profile", label: "Your profile" },
      { href: "/dashboard/alpha/profile#domain", label: "Domain" },
      { href: "/dashboard/alpha/profile#email", label: "Email" },
      { href: "/dashboard/alpha/profile#integrations", label: "Integrations" },
    ]);
    // Only screens with parts list them: Profile & integrations and Front page.
    expect(nav.flatMap((g) => g.links).filter((l) => l.parts).map((l) => l.label)).toEqual([
      "Profile & integrations",
      "Front page",
    ]);
  });

  it("lists the five parts of Front page beneath its link, as drawn", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: true,
      taVerified: true,
      isSuperAdmin: false,
    });
    expect(nav[0].links[1].parts).toEqual([
      { href: "/dashboard/alpha/front-page#templates", label: "Template" },
      { href: "/dashboard/alpha/front-page#logo", label: "Logo" },
      { href: "/dashboard/alpha/front-page#videos", label: "Videos" },
      { href: "/dashboard/alpha/front-page#feeds", label: "Articles & RSS feeds" },
      { href: "/dashboard/alpha/front-page#banner", label: "Promo banner" },
    ]);
  });

  it("shows Trusted Advisors only to someone who holds that screen", () => {
    const nav = (managesAdvisors: boolean) =>
      buildNav({
        siteSlug: "alpha",
        can: () => false,
        managesAdvisors,
        trustedAdvisorsOn: true,
        taVerified: true,
        isSuperAdmin: false,
      }).flatMap((g) => g.links.map((l) => l.label));
    expect(nav(true)).toEqual(["Trusted Advisors"]);
    expect(nav(false)).toEqual([]);
  });

  it("never shows the super admin group to anyone else", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: false,
      taVerified: false,
      isSuperAdmin: false,
    });
    expect(nav.some((g) => g.admin)).toBe(false);
  });

  it("drops a link when its feature is off, and a group when it has no links", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: (c) => c === "leads.work",
      managesAdvisors: false,
      trustedAdvisorsOn: false,
      taVerified: false,
      isSuperAdmin: false,
    });
    expect(nav).toEqual([
      { label: "Grow your group", links: [{ href: "/dashboard/alpha/leads", label: "Guests & leads" }] },
    ]);
  });
});

describe("working out the address a visitor used", () => {
  const request = (values: Record<string, string>) => ({
    get: (name: string) => values[name.toLowerCase()] ?? null,
  });

  it("trusts the Worker's host only with the right secret", () => {
    const viaWorker = request({
      host: "app-internal.replit.app",
      [EDGE_HOST_HEADER]: "Jane.Example.com",
      [EDGE_SECRET_HEADER]: "s3cret",
    });
    expect(effectiveHost(viaWorker, "s3cret")).toEqual({ host: "jane.example.com", viaEdge: true });
  });

  it("ignores a claimed host when the secret is wrong, missing or not configured", () => {
    const spoof = request({
      host: "app-internal.replit.app",
      [EDGE_HOST_HEADER]: "victim.example.com",
      [EDGE_SECRET_HEADER]: "guess",
    });
    const direct = { host: "app-internal.replit.app", viaEdge: false };
    expect(effectiveHost(spoof, "s3cret")).toEqual(direct);
    expect(effectiveHost(spoof, undefined)).toEqual(direct);
    expect(
      effectiveHost(request({ host: "app-internal.replit.app", [EDGE_HOST_HEADER]: "victim.example.com" }), "s3cret"),
    ).toEqual(direct);
  });

  it("tidies host names and refuses anything that is not one", () => {
    expect(normalizeHost("Example.COM:443")).toBe("example.com");
    expect(normalizeHost("example.com.")).toBe("example.com");
    expect(normalizeHost("localhost:3000")).toBe("localhost:3000");
    expect(normalizeHost("a.com, b.com")).toBe("a.com");
    expect(normalizeHost("evil.com/path")).toBe("");
    expect(normalizeHost("evil.com@good.com")).toBe("");
    expect(normalizeHost(null)).toBe("");
  });

  it("reads a starter address, and only a direct subdomain of the root", () => {
    expect(starterSlugFromHost("jane.platform.test", "platform.test")).toBe("jane");
    expect(starterSlugFromHost("jane.platform.test:3000", "platform.test")).toBe("jane");
    expect(starterSlugFromHost("platform.test", "platform.test")).toBeNull();
    expect(starterSlugFromHost("a.b.platform.test", "platform.test")).toBeNull();
    expect(starterSlugFromHost("jane.platform.test.evil.com", "platform.test")).toBeNull();
    expect(starterSlugFromHost("notplatform.test", "platform.test")).toBeNull();
  });

  it("treats only the listed hosts as the app", () => {
    expect(classifyHost("app.platform.test", ["app.platform.test"])).toBe("app");
    expect(classifyHost("jane.platform.test", ["app.platform.test"])).toBe("site");
    expect(classifyHost("", ["app.platform.test"])).toBe("site");
  });

  it("always treats the hosting service's own addresses as the app", () => {
    expect(classifyHost("my-app.replit.app", [])).toBe("app");
    expect(classifyHost("abc-00-xyz.worf.replit.dev", [])).toBe("app");
    expect(classifyHost("replit.app.evil.com", [])).toBe("site");
    expect(classifyHost("notreplit.app", [])).toBe("site");
    expect(classifyHost("ceo-advisory-group.vercel.app", [])).toBe("app");
    expect(classifyHost("ceo-advisory-group-git-main-ae-developers.vercel.app", [])).toBe("app");
    expect(classifyHost("vercel.app.evil.com", [])).toBe("site");
    expect(classifyHost("notvercel.app", [])).toBe("site");
  });
});

describe("showing one site on the hosting service's own address", () => {
  const root = "ceo-advisory-group.com";

  it("shows the chosen site's public pages on the hosting address", () => {
    expect(hostingAddressSite("my-app.replit.app", "/", "clarence-williams", root)).toBe("clarence-williams.ceo-advisory-group.com");
    expect(hostingAddressSite("abc.worf.replit.dev", "/meetings/next", "clarence-williams", root)).toBe("clarence-williams.ceo-advisory-group.com");
    expect(hostingAddressSite("my-app.replit.app", "/interview", "Clarence-Williams ", root)).toBe("clarence-williams.ceo-advisory-group.com");
    expect(hostingAddressSite("ceo-advisory-group.vercel.app", "/", "clarence-williams", root)).toBe("clarence-williams.ceo-advisory-group.com");
  });

  it("keeps sign-in, the dashboards and the app's own paths on the app", () => {
    for (const path of ["/sign-in", "/sign-in/factor-one", "/accept-invitation", "/dashboard", "/dashboard/clarence-williams/profile", "/admin/sites", "/preview/clarence-williams", "/api/health", "/files/x/y.pdf", "/__clerk/v1/client"]) {
      expect(isAppPath(path), path).toBe(true);
      expect(hostingAddressSite("my-app.replit.app", path, "clarence-williams", root), path).toBeNull();
    }
    expect(isAppPath("/dashboards-are-not-this")).toBe(false);
  });

  it("does nothing when unset, on other addresses, or with a malformed setting", () => {
    expect(hostingAddressSite("my-app.replit.app", "/", undefined, root)).toBeNull();
    expect(hostingAddressSite("my-app.replit.app", "/", "", root)).toBeNull();
    expect(hostingAddressSite("app.ceo-advisory-group.com", "/", "clarence-williams", root)).toBeNull();
    expect(hostingAddressSite("jane.ceo-advisory-group.com", "/", "clarence-williams", root)).toBeNull();
    expect(hostingAddressSite("my-app.replit.app", "/", "evil.com/x", root)).toBeNull();
  });
});

describe("retired starter address redirects", () => {
  const root = "ceo-advisory-group.com";

  it("301-redirects clarence.<root> to clarence-williams.<root> preserving path and query string", () => {
    expect(redirectedStarterUrl("clarence.ceo-advisory-group.com", "/", "", root, "https:", SLUG_REDIRECTS)).toBe(
      "https://clarence-williams.ceo-advisory-group.com/",
    );
    expect(
      redirectedStarterUrl(
        "clarence.ceo-advisory-group.com",
        "/meetings/ceo-group",
        "?from=email",
        root,
        "https:",
        SLUG_REDIRECTS,
      ),
    ).toBe("https://clarence-williams.ceo-advisory-group.com/meetings/ceo-group?from=email");
    expect(redirectedStarterUrl("clarence.localhost:3000", "/terms", "", "localhost", "http:", SLUG_REDIRECTS)).toBe(
      "http://clarence-williams.localhost:3000/terms",
    );
  });

  it("leaves the new address, other chair addresses, and custom domains untouched", () => {
    expect(redirectedStarterUrl("clarence-williams.ceo-advisory-group.com", "/", "", root, "https:", SLUG_REDIRECTS)).toBeNull();
    expect(redirectedStarterUrl("jane.ceo-advisory-group.com", "/", "", root, "https:", SLUG_REDIRECTS)).toBeNull();
    expect(redirectedStarterUrl("ceo-advisory-group.com", "/", "", root, "https:", SLUG_REDIRECTS)).toBeNull();
    expect(redirectedStarterUrl("otherdomain.com", "/", "", root, "https:", SLUG_REDIRECTS)).toBeNull();
  });
});

describe("Clerk proxy host reconstruction and direct .replit.app redirects", () => {
  const secret = "edge-secret-for-tests";

  it("restores forwarded headers for Clerk while keeping request.url on Next.js's own origin (no external rewrite loop)", () => {
    // Simulates Replit's ingress overwriting Host and X-Forwarded-Host to .replit.app
    // while the Cloudflare Worker's x-site-host and x-edge-secret remain intact.
    const incoming = new NextRequest("https://ceo-advisory-group-platform.replit.app/admin?next=/dashboard", {
      headers: {
        host: "ceo-advisory-group-platform.replit.app",
        "x-forwarded-host": "ceo-advisory-group-platform.replit.app",
        "x-forwarded-proto": "https",
        [EDGE_HOST_HEADER]: "app.ceo-advisory-group.com",
        [EDGE_SECRET_HEADER]: secret,
      },
    });

    const rebuilt = rebuildRequestForEdgeHost(incoming, secret);
    // Keeping request.url on Next.js's origin prevents Next.js from treating
    // x-middleware-rewrite as an external HTTP proxy back out to Cloudflare.
    expect(rebuilt.url).toBe("https://ceo-advisory-group-platform.replit.app/admin?next=/dashboard");
    const clerkReq = createClerkRequest(rebuilt);
    expect(clerkReq.clerkUrl.toString()).toBe("https://app.ceo-advisory-group.com/admin?next=/dashboard");
    expect(rebuilt.headers.get("host")).toBe("app.ceo-advisory-group.com");
    expect(rebuilt.headers.get("x-forwarded-host")).toBe("app.ceo-advisory-group.com");
    expect(rebuilt.headers.get("x-forwarded-proto")).toBe("https");
  });

  it("resolves a valid Worker request with Host=*.replit.app to x-site-host and never redirects it", () => {
    const headers = new Headers({
      host: "ceo-advisory-group-platform.replit.app",
      [EDGE_HOST_HEADER]: "clarence-williams.ceo-advisory-group.com",
      [EDGE_SECRET_HEADER]: secret,
    });
    const resolved = effectiveHost(headers, secret);
    expect(resolved).toEqual({ host: "clarence-williams.ceo-advisory-group.com", viaEdge: true });
    expect(
      directReplitAppRedirectUrl(
        resolved.host,
        "/",
        "",
        resolved.viaEdge,
        ["app.ceo-advisory-group.com"],
        "production",
      ),
    ).toBeNull();
  });

  it("never trusts x-site-host when x-edge-secret is missing or wrong", () => {
    const forged = new NextRequest("https://ceo-advisory-group-platform.replit.app/admin", {
      headers: {
        host: "ceo-advisory-group-platform.replit.app",
        "x-forwarded-host": "ceo-advisory-group-platform.replit.app",
        [EDGE_HOST_HEADER]: "app.ceo-advisory-group.com",
        [EDGE_SECRET_HEADER]: "wrong-secret",
      },
    });

    const unchanged = rebuildRequestForEdgeHost(forged, secret);
    expect(unchanged).toBe(forged);
    expect(createClerkRequest(unchanged).clerkUrl.host).toBe("ceo-advisory-group-platform.replit.app");
  });

  it("redirects direct production requests on *.replit.app to the canonical app host, except /api/health", () => {
    const hosts = ["app.ceo-advisory-group.com"];
    expect(
      directReplitAppRedirectUrl("ceo-advisory-group-platform.replit.app", "/admin", "?tab=1", false, hosts, "production"),
    ).toBe("https://app.ceo-advisory-group.com/admin?tab=1");
    expect(
      directReplitAppRedirectUrl("ceo-advisory-group-platform.replit.app", "/sign-in", "", false, hosts, "production"),
    ).toBe("https://app.ceo-advisory-group.com/sign-in");
    // Health check stays local for Replit probes.
    expect(
      directReplitAppRedirectUrl("ceo-advisory-group-platform.replit.app", "/api/health", "", false, hosts, "production"),
    ).toBeNull();
    // Requests that came through the Worker are never redirected.
    expect(
      directReplitAppRedirectUrl("ceo-advisory-group-platform.replit.app", "/admin", "", true, hosts, "production"),
    ).toBeNull();
    // Dev preview (.replit.dev) and non-production environments are untouched.
    expect(
      directReplitAppRedirectUrl("abc.replit.dev", "/admin", "", false, hosts, "development"),
    ).toBeNull();
    expect(
      directReplitAppRedirectUrl("ceo-advisory-group-platform.replit.app", "/admin", "", false, hosts, "development"),
    ).toBeNull();
  });
});

describe("standardized Privacy Policy and Terms of Service", () => {
  it("upgrades empty or legacy 3-sentence starter legal text to the standardized policies", () => {
    expect(resolveLegalText("privacy", "")).toBe(STANDARD_PRIVACY_POLICY);
    expect(resolveLegalText("privacy", LEGACY_STARTER_LEGAL.privacy)).toBe(STANDARD_PRIVACY_POLICY);
    expect(resolveLegalText("terms", "")).toBe(STANDARD_TERMS_OF_SERVICE);
    expect(resolveLegalText("terms", LEGACY_STARTER_LEGAL.terms)).toBe(STANDARD_TERMS_OF_SERVICE);
  });

  it("preserves custom legal text written by a chair", () => {
    expect(resolveLegalText("privacy", "Custom privacy notice for our group.")).toBe("Custom privacy notice for our group.");
    expect(resolveLegalText("terms", "Custom terms for our group.")).toBe("Custom terms for our group.");
  });

  it("covers Clerk authentication, Google API Limited Use, and platform subprocessors", () => {
    expect(STANDARD_PRIVACY_POLICY).toContain("Clerk");
    expect(STANDARD_PRIVACY_POLICY).toContain("Google API Services User Data Policy");
    expect(STANDARD_PRIVACY_POLICY).toContain("Limited Use");
    expect(STANDARD_PRIVACY_POLICY).toContain("Cloudflare");
    expect(STANDARD_PRIVACY_POLICY).toContain("SendGrid");
    expect(STANDARD_TERMS_OF_SERVICE).toContain("Clerk");
    expect(STANDARD_TERMS_OF_SERVICE).toContain("Google Sign-In");
  });
});

describe("starter address names", () => {
  it("refuses names the platform or the main domain already uses, including retired slugs", () => {
    for (const name of ["www", "app", "admin", "api", "mail", "email", "agreements", "ga", "va-training", "em3508", "url8786", "s1", "22907245", "vistage", "clarence"]) {
      expect(checkSlug(name), name).toBe("reserved");
    }
    expect(checkSlug("clarence-williams")).toBeNull();
  });

  it("accepts an ordinary name and refuses a malformed one", () => {
    expect(checkSlug("jane-doe")).toBeNull();
    expect(checkSlug("northside2")).toBeNull();
    expect(checkSlug("")).toBe("empty");
    expect(checkSlug("-jane")).toBe("bad_characters");
    expect(checkSlug("jane.doe")).toBe("bad_characters");
    expect(checkSlug("Jane")).toBe("bad_characters");
    expect(checkSlug("a".repeat(41))).toBe("too_long");
  });

  it("suggests a name from the site name", () => {
    expect(slugify("Northside CEO Group")).toBe("northside-ceo-group");
    expect(slugify("  Café & Co.  ")).toBe("cafe-co");
  });
});

describe("stored keys", () => {
  it("come back unchanged, and never look the same twice", () => {
    const key = "SG.exampleexampleexample-1234";
    const first = encryptSecret(key);
    const second = encryptSecret(key);
    expect(first).not.toBe(second);
    expect(first).not.toContain("example");
    expect(decryptSecret(first)).toBe(key);
    expect(decryptSecret(second)).toBe(key);
    expect(lastFour(key)).toBe("1234");
  });

  it("refuse to open if the stored value was altered", () => {
    const stored = encryptSecret("token-abcdef");
    const parts = stored.split(".");
    const body = Buffer.from(parts[2], "base64url");
    body[0] ^= 1;
    parts[2] = body.toString("base64url");
    expect(() => decryptSecret(parts.join("."))).toThrow();
    expect(() => decryptSecret("not-a-stored-secret")).toThrow();
  });
});
