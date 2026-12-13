import { describe, expect, it } from "vitest";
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
  EDGE_HOST_HEADER,
  EDGE_SECRET_HEADER,
  effectiveHost,
  hostingAddressSite,
  isAppPath,
  normalizeHost,
  starterSlugFromHost,
} from "@/server/tenancy/host";
import { checkSlug, slugify } from "@/server/tenancy/slugs";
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

  it("shows the five groups in intuitive order", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: true,
      taVerified: true,
      isSuperAdmin: true,
    });
    expect(nav.map((g) => g.label)).toEqual([
      "Website & pages",
      "Meetings & events",
      "Guests & add-ons",
      "Settings",
      "Super admin",
    ]);
    expect(nav.flatMap((g) => g.links.map((l) => l.label))).toEqual([
      "Front page",
      "Chair page",
      "Landing pages",
      "Trusted Advisors",
      "Group meeting pages",
      "Events",
      "Speakers",
      "Guests & leads",
      "Add-ons",
      "Profile & integrations",
      "Team & access",
      "All chair sites",
      "Chair outreach",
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
    const profile = nav.flatMap((g) => g.links).find((l) => l.label === "Profile & integrations");
    expect(profile?.parts).toEqual([
      { href: "/dashboard/alpha/profile#profile", label: "Your profile" },
      { href: "/dashboard/alpha/profile#domain", label: "Domain" },
      { href: "/dashboard/alpha/profile#email", label: "Email" },
      { href: "/dashboard/alpha/profile#integrations", label: "Integrations" },
    ]);
    // Only screens with parts list them: Front page and Profile & integrations.
    expect(nav.flatMap((g) => g.links).filter((l) => l.parts).map((l) => l.label)).toEqual([
      "Front page",
      "Profile & integrations",
    ]);
  });

  it("lists the parts of Front page beneath its link", () => {
    const nav = buildNav({
      siteSlug: "alpha",
      can: all,
      managesAdvisors: true,
      trustedAdvisorsOn: true,
      taVerified: true,
      isSuperAdmin: false,
    });
    const frontPage = nav.flatMap((g) => g.links).find((l) => l.label === "Front page");
    expect(frontPage?.parts).toEqual([
      { href: "/dashboard/alpha/front-page#templates", label: "Template" },
      { href: "/dashboard/alpha/front-page#logo", label: "Logo" },
      { href: "/dashboard/alpha/front-page#videos", label: "Videos" },
      { href: "/dashboard/alpha/front-page#feeds", label: "Articles & RSS feeds" },
      { href: "/dashboard/alpha/front-page#banner", label: "Promo banner" },
      { href: "/dashboard/alpha/front-page#footer", label: "Footer & legal" },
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
      { label: "Guests & add-ons", links: [{ href: "/dashboard/alpha/leads", label: "Guests & leads" }] },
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
    expect(hostingAddressSite("my-app.replit.app", "/", "clarence", root)).toBe("clarence.ceo-advisory-group.com");
    expect(hostingAddressSite("abc.worf.replit.dev", "/meetings/next", "clarence", root)).toBe("clarence.ceo-advisory-group.com");
    expect(hostingAddressSite("my-app.replit.app", "/interview", "Clarence ", root)).toBe("clarence.ceo-advisory-group.com");
    expect(hostingAddressSite("ceo-advisory-group.vercel.app", "/", "clarence", root)).toBe("clarence.ceo-advisory-group.com");
  });

  it("keeps sign-in, the dashboards and the app's own paths on the app", () => {
    for (const path of ["/sign-in", "/sign-in/factor-one", "/accept-invitation", "/dashboard", "/dashboard/clarence/profile", "/admin/sites", "/preview/clarence", "/api/health", "/files/x/y.pdf", "/__clerk/v1/client"]) {
      expect(isAppPath(path), path).toBe(true);
      expect(hostingAddressSite("my-app.replit.app", path, "clarence", root), path).toBeNull();
    }
    expect(isAppPath("/dashboards-are-not-this")).toBe(false);
  });

  it("does nothing when unset, on other addresses, or with a malformed setting", () => {
    expect(hostingAddressSite("my-app.replit.app", "/", undefined, root)).toBeNull();
    expect(hostingAddressSite("my-app.replit.app", "/", "", root)).toBeNull();
    expect(hostingAddressSite("app.ceo-advisory-group.com", "/", "clarence", root)).toBeNull();
    expect(hostingAddressSite("jane.ceo-advisory-group.com", "/", "clarence", root)).toBeNull();
    expect(hostingAddressSite("my-app.replit.app", "/", "evil.com/x", root)).toBeNull();
  });
});

describe("starter address names", () => {
  it("refuses names the platform or the main domain already uses", () => {
    for (const name of ["www", "app", "admin", "api", "mail", "email", "agreements", "ga", "va-training", "em3508", "url8786", "s1", "22907245", "vistage"]) {
      expect(checkSlug(name), name).toBe("reserved");
    }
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
