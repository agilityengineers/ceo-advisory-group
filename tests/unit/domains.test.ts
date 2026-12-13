import { beforeEach, describe, expect, it } from "vitest";
import { integrationFeatureKey } from "@/features/access/registry";
import { loadAdminDomains, loadAdminSites } from "@/features/admin/queries";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import {
  addDomainRecordsForSite,
  checkSiteDomain,
  DomainError,
  loadSiteDomain,
  parseDomain,
  refreshSiteDomain,
  removeSiteDomain,
} from "@/server/domains";
import { connectIntegration } from "@/server/integrations";
import { zoneCandidates } from "@/server/services/chair-services";
import { CloudflareDomainProvider, describeCloudflareHostname, domainProvider } from "@/server/services/domains";
import { fakeAddDns, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { EDGE_HOST_HEADER, EDGE_SECRET_HEADER, effectiveHost } from "@/server/tenancy/host";
import { findSiteByHost, forgetSiteCache, primaryAddress } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const TARGET = "customers.platform.test";
const statuses = (view: Awaited<ReturnType<typeof loadSiteDomain>>) =>
  Object.fromEntries(view.records.map((r) => [r.name, r.status]));

describe("the domain a chair types", () => {
  it("means www and the bare domain, in the order drawn", () => {
    expect(parseDomain("YourDomain.com")).toEqual({
      base: "yourdomain.com",
      hostnames: [
        { hostname: "www.yourdomain.com", name: "www" },
        { hostname: "yourdomain.com", name: "@" },
      ],
    });
    // Pasted with the trimmings.
    expect(parseDomain(" https://www.yourdomain.com/about?x=1 ").base).toBe("yourdomain.com");
    expect(parseDomain("example.co.uk").hostnames.map((h) => h.name)).toEqual(["www", "@"]);
  });

  it("treats a subdomain as one address", () => {
    expect(parseDomain("group.yourcompany.com")).toEqual({
      base: "group.yourcompany.com",
      hostnames: [{ hostname: "group.yourcompany.com", name: "group" }],
    });
    expect(parseDomain("ceo.example.co.uk").hostnames).toEqual([{ hostname: "ceo.example.co.uk", name: "ceo" }]);
  });

  it("refuses the platform's own addresses and anything that is not a domain", () => {
    for (const bad of ["", "localhost", "no spaces.com", "-bad.com", "platform.test", "jane.platform.test", "app.platform.test", "my-app.replit.app", "com", "co.uk", "1.2.3.4"]) {
      expect(() => parseDomain(bad), bad).toThrow(DomainError);
    }
  });

  it("looks for the chair's zone from the name itself up to its two-part parent", () => {
    expect(zoneCandidates("www.shop.Example.com")).toEqual(["www.shop.example.com", "shop.example.com", "example.com"]);
  });
});

describe("connecting a chair's own domain", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  async function chairSite(slug = "alpha") {
    const site = await makeSite(slug);
    const { user } = await makeMember(site.id, "chair");
    return { site, user };
  }

  it("uses the stand-in provider when Cloudflare is not set up", () => {
    const provider = domainProvider();
    expect(provider.live).toBe(false);
    expect(provider.cnameTarget()).toBe(TARGET);
  });

  it("gives two records, both pending DNS with TXT ownership records, and does not move the site yet", async () => {
    const { site, user } = await chairSite();
    const view = await checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });

    expect(view).toMatchObject({ domain: "janedoe.test", switched: false, starterAddress: "alpha.platform.test" });
    expect(view.records).toMatchObject([
      {
        hostname: "www.janedoe.test",
        type: "CNAME",
        name: "www",
        value: TARGET,
        status: "waiting",
        stage: "pending_dns",
        detail: null,
        ownership: { name: "_cf-custom-hostname.www.janedoe.test" },
      },
      {
        hostname: "janedoe.test",
        type: "CNAME",
        name: "@",
        value: TARGET,
        status: "waiting",
        stage: "pending_dns",
        detail: null,
        ownership: { name: "_cf-custom-hostname.janedoe.test" },
      },
    ]);
    expect(await findSiteByHost("janedoe.test")).toBeNull();
    expect(await findSiteByHost("www.janedoe.test")).toBeNull();
    expect(await primaryAddress(site)).toBe("alpha.platform.test");
  });

  it("moves a record from Waiting to Connected, and switches the site once every record is connected", async () => {
    const { site, user } = await chairSite();
    const check = () => checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });
    await check();

    // The chair adds the www record at their domain host.
    fakeAddDns({ type: "CNAME", name: "www.janedoe.test", content: TARGET });
    let view = await check();
    expect(statuses(view)).toEqual({ www: "connected", "@": "waiting" });
    expect(view.switched).toBe(false);
    // A connected address answers at once; the site's main address has not moved.
    expect((await findSiteByHost("www.janedoe.test"))?.id).toBe(site.id);
    expect(await findSiteByHost("janedoe.test")).toBeNull();
    expect(await primaryAddress(site)).toBe("alpha.platform.test");

    fakeAddDns({ type: "CNAME", name: "janedoe.test", content: TARGET });
    view = await check();
    expect(statuses(view)).toEqual({ www: "connected", "@": "connected" });
    expect(view.switched).toBe(true);
    expect((await findSiteByHost("janedoe.test"))?.id).toBe(site.id);
    expect(await primaryAddress(site)).toBe("janedoe.test");

    const rows = await platformDb().select().from(schema.siteDomains);
    expect(rows.map((r) => [r.hostname, r.status, r.isPrimary]).sort()).toEqual([
      ["janedoe.test", "active", true],
      ["www.janedoe.test", "active", false],
    ]);
    const actions = (await platformDb().select().from(schema.auditLog)).map((a) => a.action);
    expect(actions.filter((a) => a === "domain.added")).toHaveLength(2);
    expect(actions).toContain("domain.connected");

    // Chair is emailed once when the domain goes live, and not emailed again on repeat checks.
    const liveEmails = fakeWorld().sent.filter((m) => m.subject === "Your domain janedoe.test is now live");
    expect(liveEmails).toHaveLength(1);
    expect(liveEmails[0].to).toBe(user.email);
    await check();
    expect(fakeWorld().sent.filter((m) => m.subject === "Your domain janedoe.test is now live")).toHaveLength(1);
  });

  it("lists all chair domains and their statuses for super admin, and trusts Worker requests via EDGE_SHARED_SECRET", async () => {
    const alpha = await chairSite("alpha");
    await chairSite("bravo");
    await checkSiteDomain({ site: alpha.site, domain: "alpha-chair.test", actorUserId: alpha.user.id });
    fakeAddDns({ type: "CNAME", name: "www.alpha-chair.test", content: TARGET });
    fakeAddDns({ type: "CNAME", name: "alpha-chair.test", content: TARGET });
    await checkSiteDomain({ site: alpha.site, domain: "alpha-chair.test", actorUserId: alpha.user.id });

    const adminSites = await loadAdminSites();
    const adminDomains = await loadAdminDomains(adminSites);
    expect(adminDomains).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ siteSlug: "alpha", hostname: "alpha-chair.test", stage: "live", status: "active" }),
        expect.objectContaining({ siteSlug: "alpha", hostname: "www.alpha-chair.test", stage: "live", status: "active" }),
        expect.objectContaining({ siteSlug: "bravo", hostname: null, stage: "starter", status: "starter" }),
      ]),
    );

    // Worker passes x-site-host + x-edge-secret; app trusts it and resolves alpha's site.
    const trusted = effectiveHost(
      new Headers({
        host: "app.replit.app",
        [EDGE_HOST_HEADER]: "alpha-chair.test",
        [EDGE_SECRET_HEADER]: "edge-secret-for-tests",
      }),
      "edge-secret-for-tests",
    );
    expect(trusted).toEqual({ host: "alpha-chair.test", viaEdge: true });
    expect((await findSiteByHost(trusted.host))?.id).toBe(alpha.site.id);

    // Forged x-site-host without the matching secret is ignored.
    const forged = effectiveHost(
      new Headers({
        host: "app.replit.app",
        [EDGE_HOST_HEADER]: "alpha-chair.test",
        [EDGE_SECRET_HEADER]: "wrong-secret",
      }),
      "edge-secret-for-tests",
    );
    expect(forged).toEqual({ host: "app.replit.app", viaEdge: false });
  });

  it("notices a waiting record has connected when the page is read again", async () => {
    const { site, user } = await chairSite();
    await checkSiteDomain({ site, domain: "group.janedoe.test", actorUserId: user.id });
    fakeAddDns({ type: "CNAME", name: "group.janedoe.test", content: TARGET });

    // Checked a moment ago: left alone.
    await refreshSiteDomain(site);
    expect((await loadSiteDomain(site)).switched).toBe(false);
    // Due for another look.
    await refreshSiteDomain(site, 0);
    const view = await loadSiteDomain(site);
    expect(view.records).toMatchObject([{ name: "group", status: "connected" }]);
    expect(view.switched).toBe(true);
    expect(await primaryAddress(site)).toBe("group.janedoe.test");
  });

  it("will not give one site a domain another site has claimed", async () => {
    const alpha = await chairSite("alpha");
    const bravo = await chairSite("bravo");
    await checkSiteDomain({ site: alpha.site, domain: "shared.test", actorUserId: alpha.user.id });
    await expect(
      checkSiteDomain({ site: bravo.site, domain: "www.shared.test", actorUserId: bravo.user.id }),
    ).rejects.toThrow("Another site already uses that domain.");
    expect((await loadSiteDomain(bravo.site)).domain).toBeNull();
    // Nothing was set up at the provider for the refused site.
    expect(fakeWorld().customHostnames).toHaveLength(2);
  });

  it("lets go of the old domain when the chair enters a different one, or goes back to the starter address", async () => {
    const { site, user } = await chairSite();
    await checkSiteDomain({ site, domain: "first.test", actorUserId: user.id });
    fakeAddDns({ type: "CNAME", name: "www.first.test", content: TARGET });
    fakeAddDns({ type: "CNAME", name: "first.test", content: TARGET });
    await checkSiteDomain({ site, domain: "first.test", actorUserId: user.id });
    expect(await primaryAddress(site)).toBe("first.test");

    const changed = await checkSiteDomain({ site, domain: "second.test", actorUserId: user.id });
    expect(changed.domain).toBe("second.test");
    expect(await findSiteByHost("first.test")).toBeNull();
    expect(fakeWorld().customHostnames.map((h) => h.hostname).sort()).toEqual(["second.test", "www.second.test"]);

    const removed = await removeSiteDomain({ site, actorUserId: user.id });
    expect(removed).toMatchObject({ domain: null, records: [], switched: false });
    expect(await platformDb().select().from(schema.siteDomains)).toEqual([]);
    expect(fakeWorld().customHostnames).toEqual([]);
    expect(await primaryAddress(site)).toBe("alpha.platform.test");
  });

  it("leaves the platform's own main domain alone", async () => {
    const { site, user } = await chairSite();
    await platformDb().insert(schema.siteDomains).values([
      { siteId: site.id, hostname: "main-domain.test", status: "active", isPrimary: true },
    ]);
    process.env.PLATFORM_ROOT_DOMAIN = "main-domain.test";
    const { resetEnvCache } = await import("@/server/env");
    resetEnvCache();
    try {
      expect(await loadSiteDomain(site)).toMatchObject({ domain: "main-domain.test", managedByPlatform: true, switched: true });
      await expect(removeSiteDomain({ site, actorUserId: user.id })).rejects.toThrow(DomainError);
      await expect(checkSiteDomain({ site, domain: "other.test", actorUserId: user.id })).rejects.toThrow(DomainError);
    } finally {
      process.env.PLATFORM_ROOT_DOMAIN = "platform.test";
      resetEnvCache();
    }
  });

  describe("Add the records for me", () => {
    const CLOUDFLARE = integrationFeatureKey("cloudflare");

    it("needs the Cloudflare integration switched on and connected", async () => {
      const { site, user } = await chairSite();
      await checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });
      await expect(addDomainRecordsForSite({ site, actorUserId: user.id })).rejects.toThrow("Connect Cloudflare under Integrations first.");
      await switchOn(site.id, CLOUDFLARE);
      await expect(addDomainRecordsForSite({ site, actorUserId: user.id })).rejects.toThrow("Connect Cloudflare under Integrations first.");
      expect(fakeWorld().dns).toEqual([]);
    });

    it("adds the records to the chair's own Cloudflare with their token, and the site switches", async () => {
      const { site, user } = await chairSite();
      await switchOn(site.id, CLOUDFLARE);
      await connectIntegration({ siteId: site.id, integrationKey: "cloudflare", secret: "cf-token-for-tests-a1B2", actorUserId: user.id });
      await checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });

      const result = await addDomainRecordsForSite({ site, actorUserId: user.id });
      // Two CNAMEs, plus the two ownership records Cloudflare offers.
      expect(result.added).toBe(4);
      expect(result.conflicts).toEqual([]);
      expect(statuses(result.view)).toEqual({ www: "connected", "@": "connected" });
      expect(result.view.switched).toBe(true);
      expect(fakeWorld().calls).toContain("cloudflare.findZone janedoe.test key:a1B2");
      expect(fakeWorld().dns.filter((r) => r.type === "CNAME").map((r) => [r.name, r.content]).sort()).toEqual([
        ["janedoe.test", TARGET],
        ["www.janedoe.test", TARGET],
      ]);
    });

    it("does not overwrite records that point somewhere else unless told to", async () => {
      const { site, user } = await chairSite();
      await switchOn(site.id, CLOUDFLARE);
      await connectIntegration({ siteId: site.id, integrationKey: "cloudflare", secret: "cf-token-for-tests-a1B2", actorUserId: user.id });
      await checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });
      // The chair's old website.
      fakeAddDns({ type: "A", name: "janedoe.test", content: "203.0.113.10" });

      const careful = await addDomainRecordsForSite({ site, actorUserId: user.id });
      expect(careful.conflicts).toEqual(["janedoe.test"]);
      expect(statuses(careful.view)).toEqual({ www: "connected", "@": "waiting" });
      expect(fakeWorld().dns.some((r) => r.type === "A")).toBe(true);

      const replaced = await addDomainRecordsForSite({ site, actorUserId: user.id, replaceExisting: true });
      expect(replaced.conflicts).toEqual([]);
      expect(replaced.view.switched).toBe(true);
      expect(fakeWorld().dns.some((r) => r.type === "A")).toBe(false);
    });

    it("says so when the token cannot see the domain", async () => {
      const { site, user } = await chairSite();
      await switchOn(site.id, CLOUDFLARE);
      await connectIntegration({ siteId: site.id, integrationKey: "cloudflare", secret: "cf-token-for-tests-a1B2", actorUserId: user.id });
      await checkSiteDomain({ site, domain: "elsewhere.test", actorUserId: user.id });
      await expect(addDomainRecordsForSite({ site, actorUserId: user.id })).rejects.toThrow("cannot see elsewhere.test");
    });
  });
});

describe("Cloudflare for SaaS", () => {
  const hostname = (status: string, sslStatus: string, extra: object = {}) =>
    describeCloudflareHostname({ id: "abc", hostname: "www.janedoe.test", status, ssl: { status: sslStatus }, ...extra });

  it("counts an address as connected only when both it and its certificate are active, and reports each stage", () => {
    expect(hostname("active", "active")).toMatchObject({ connected: true, stage: "live", problem: null });
    expect(hostname("pending", "initializing")).toMatchObject({ connected: false, stage: "pending_dns", problem: null });
    expect(hostname("pending", "pending_validation")).toMatchObject({ connected: false, stage: "verifying", problem: null });
    expect(hostname("active", "pending_validation")).toMatchObject({ connected: false, stage: "ssl_issuing", problem: null });
    expect(hostname("active", "pending_issuance")).toMatchObject({ connected: false, stage: "ssl_issuing", problem: null });
    expect(hostname("pending", "active")).toMatchObject({ connected: false, stage: "pending_dns", problem: null });
    expect(hostname("blocked", "initializing")).toMatchObject({ connected: false, stage: "failed" });
  });

  it("explains in plain words when Cloudflare has refused or given up", () => {
    expect(hostname("blocked", "initializing").problem).toMatch(/will not accept/);
    expect(hostname("moved", "pending_validation").problem).toMatch(/not found in time/);
    expect(hostname("active", "validation_timed_out").problem).toMatch(/certificate was not issued in time/);
    expect(hostname("pending", "pending_validation", { ownership_verification: { type: "txt", name: "_cf-custom-hostname.www.janedoe.test", value: "uuid" } }).ownership).toEqual({
      name: "_cf-custom-hostname.www.janedoe.test",
      value: "uuid",
    });
  });

  it("calls the documented endpoints, and never a real one from a test", async () => {
    const calls: { method: string; url: string; body: unknown; auth: string | null }[] = [];
    const answer = (result: unknown, status = 200) =>
      new Response(JSON.stringify({ success: status < 400, errors: status < 400 ? [] : [{ code: 1436, message: "not found" }], result }), { status });
    const raw = { id: "h1", hostname: "www.janedoe.test", status: "pending", ssl: { status: "pending_validation" } };
    const fetcher = (async (url: string | URL | Request, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({
        method,
        url: String(url),
        body: init?.body ? JSON.parse(String(init.body)) : null,
        auth: new Headers(init?.headers).get("authorization"),
      });
      if (String(url).endsWith("/gone")) return answer(null, 404);
      if (method === "PATCH") return answer({ ...raw, status: "active", ssl: { status: "active" } });
      return answer(method === "DELETE" ? { id: "h1" } : raw);
    }) as typeof fetch;
    const provider = new CloudflareDomainProvider({ token: "platform-token", zoneId: "zone123", cnameTarget: "customers.example.com" }, fetcher);
    const base = "https://api.cloudflare.com/client/v4/zones/zone123/custom_hostnames";

    expect(await provider.create("www.janedoe.test")).toMatchObject({ id: "h1", connected: false });
    expect(await provider.get("h1")).toMatchObject({ id: "h1", connected: false });
    expect(await provider.recheck("h1")).toMatchObject({ connected: true });
    expect(await provider.get("gone")).toBeNull();
    expect(await provider.recheck("gone")).toBeNull();
    await provider.remove("h1");
    await provider.remove("gone");

    expect(calls.map((c) => `${c.method} ${c.url.replace(base, "")}`)).toEqual([
      "POST ", "GET /h1", "PATCH /h1", "GET /gone", "PATCH /gone", "DELETE /h1", "DELETE /gone",
    ]);
    // "http" validation needs nothing from the chair beyond the CNAME; the same body asks for a re-check.
    expect(calls[0].body).toEqual({ hostname: "www.janedoe.test", ssl: { method: "http", type: "dv" } });
    expect(calls[2].body).toEqual({ ssl: { method: "http", type: "dv" } });
    expect(calls.every((c) => c.auth === "Bearer platform-token")).toBe(true);
    expect(provider.cnameTarget()).toBe("customers.example.com");
    expect(provider.live).toBe(true);
  });
});
