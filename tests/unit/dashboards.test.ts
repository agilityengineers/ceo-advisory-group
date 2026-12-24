import { asc, eq } from "drizzle-orm";
import { NextRequest, type NextFetchEvent } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/**
 * Dashboards and their addresses: who may touch them, how an address is
 * held by one owner only, and what the request proxy answers on each.
 */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
/** What the request proxy put on the request being answered. */
const asked = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => signedIn.viewer }));
vi.mock("next/headers", () => ({ headers: async () => asked.headers }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const actions = await import("@/features/admin/dashboards/actions");
const { dashboardKey, mainAddressProblem } = await import("@/features/admin/dashboards/rules");
const { publishLanding, switchDashboard } = await import("@/features/admin/dashboards/landing");
const store = await import("@/features/admin/dashboards/store");
const { submitInterviewRequest } = await import("@/features/interview/requests");
const { NotAllowedError } = await import("@/server/auth/guards");
const { ensureMainSite, ensureReferenceData } = await import("@/server/bootstrap");
const { findDashboardByHost, forgetDashboardCache, spareAddressTarget } = await import("@/server/dashboards");
const { platformDb, schema, siteDb } = await import("@/server/db/client");
const { checkSiteDomain, DomainError, loadSiteDomain, parseDashboardAddress, removeSiteDomain } = await import("@/server/domains");
const { fakeAddDns, fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { RESOLVED_HOST_HEADER } = await import("@/server/tenancy/host");
const { findSiteByHost, forgetSiteCache, primaryAddress } = await import("@/server/tenancy/sites");
const { GET: edgeCheck } = await import("@/app/api/edge-check/route");
const proxy = (await import("@/proxy")).default;
const { makeMember, makeSite, makeUser, resetDatabase } = await import("./helpers");

const TARGET = "customers.platform.test";
let owner: Viewer;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  forgetDashboardCache();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
});

async function chair() {
  const all = await store.loadDashboards(owner);
  return all.find((dashboard) => dashboard.key === "chair")!;
}
const addressOf = async (hostname: string) => (await store.loadDashboards(owner)).flatMap((d) => d.addresses).find((a) => a.hostname === hostname)!;

/** Connects an address the way the super admin does: ask for its record, add it, check again. */
async function connect(hostname: string) {
  const [row] = await platformDb().select().from(schema.dashboardAddresses).where(eq(schema.dashboardAddresses.hostname, hostname));
  await store.checkAddress(owner, row.dashboardId, row.id);
  fakeAddDns({ type: "CNAME", name: hostname, content: TARGET });
  return store.checkAddress(owner, row.dashboardId, row.id);
}

/** Publishes the landing page as it starts, and shows the dashboard to visitors. */
async function switchOnChair() {
  const { id } = await chair();
  await publishLanding(owner, id);
  await switchDashboard(owner, id, true);
}

async function visit(host: string, path: string) {
  const response = (await proxy(new NextRequest(`http://${host}${path}`, { headers: { host } }), {} as NextFetchEvent))!;
  return { status: response.status, location: response.headers.get("location"), rewrite: response.headers.get("x-middleware-rewrite"), cache: response.headers.get("cache-control") };
}

describe("the dashboard the platform starts with", () => {
  it("is Chair Dashboard, off, with two addresses that are not connected", async () => {
    const all = await store.loadDashboards(owner);
    expect(all).toMatchObject([
      {
        key: "chair",
        name: "Chair Dashboard",
        madeFor: "Chairs of peer groups",
        later: false,
        addresses: [
          { hostname: "chair-dashboard.com", isMain: true, status: "waiting", records: [] },
          { hostname: "chairdashboard.com", isMain: false, status: "waiting", records: [] },
        ],
      },
    ]);
    const [row] = await platformDb().select().from(schema.dashboards);
    expect(row.enabled).toBe(false);
    // A publish sets nothing up at Cloudflare.
    expect(fakeWorld().customHostnames).toEqual([]);
  });

  it("is made once: a later publish undoes nothing the super admin changed", async () => {
    const before = await chair();
    await store.saveDashboard(owner, before.id, { name: "Chairs' Desk", madeFor: "Chairs" });
    await store.removeAddress(owner, before.id, before.addresses[1].id);
    await ensureReferenceData();
    const all = await store.loadDashboards(owner);
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({ name: "Chairs' Desk", addresses: [{ hostname: "chair-dashboard.com" }] });
    expect(all[0].addresses).toHaveLength(1);
  });

  it("does without an address a chair's site already holds, and a publish still finishes", async () => {
    await platformDb().delete(schema.dashboards);
    const site = await makeSite("alpha");
    await platformDb().insert(schema.siteDomains).values({ siteId: site.id, hostname: "chair-dashboard.com" });
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await ensureReferenceData();
    expect(warned).toHaveBeenCalledOnce();
    warned.mockRestore();
    expect((await chair()).addresses).toMatchObject([{ hostname: "chairdashboard.com", isMain: true }]);
  });
});

describe("who may touch dashboards", () => {
  it("is the super admin alone, in every function and every action", async () => {
    const { id, addresses } = await chair();
    const someone: Viewer = { ...owner, isSuperAdmin: false };
    const input = { name: "Mine", madeFor: "" };
    const tries = [
      () => store.loadDashboards(someone),
      () => store.createDashboard(someone, input),
      () => store.saveDashboard(someone, id, input),
      () => store.addAddress(someone, id, "mine.test"),
      () => store.checkAddress(someone, id, addresses[0].id),
      () => store.refreshAddresses(someone),
      () => store.makeMainAddress(someone, id, addresses[1].id),
      () => store.removeAddress(someone, id, addresses[1].id),
    ];
    for (const attempt of tries) await expect(attempt()).rejects.toThrow(NotAllowedError);

    for (const viewer of [someone, null]) {
      signedIn.viewer = viewer;
      const results = [
        await actions.createDashboardAction(input),
        await actions.saveDashboardAction(id, input),
        await actions.addAddressAction(id, "mine.test"),
        await actions.checkAddressAction(id, addresses[0].id),
        await actions.makeMainAddressAction(id, addresses[1].id),
        await actions.removeAddressAction(id, addresses[1].id),
      ];
      expect(results.map((result) => result.ok)).toEqual([false, false, false, false, false, false]);
    }
    expect(await chair()).toMatchObject({ name: "Chair Dashboard", addresses: [{ isMain: true }, { isMain: false }] });
  });

  it("no site's door can read the dashboards, their addresses or the register", async () => {
    const site = await makeSite("alpha");
    for (const table of [schema.dashboards, schema.dashboardAddresses, schema.hostnameClaims]) {
      await expect(siteDb(site.id, (tx) => tx.select().from(table))).rejects.toThrow();
    }
  });
});

describe("names", () => {
  it("gives a new dashboard its place from its name, never one in use", () => {
    expect(dashboardKey("Speaker Dashboard", [])).toBe("speaker");
    expect(dashboardKey("Chair Dashboard", ["chair"])).toBe("chair-2");
    expect(dashboardKey("Éxperts & friends", [])).toBe("experts-friends");
    expect(dashboardKey("Dashboard", [])).toBe("dashboard");
    expect(dashboardKey("日本", [])).toBe("dashboard");
    expect(dashboardKey("x".repeat(60), [])).toHaveLength(50);
  });

  it("adds one held for later, with no address, that cannot be switched on", async () => {
    const key = await store.createDashboard(owner, { name: " Speaker Dashboard ", madeFor: "Professional speakers" });
    const made = (await store.loadDashboards(owner)).find((d) => d.key === key)!;
    expect(made).toMatchObject({ key: "speaker", name: "Speaker Dashboard", later: true, addresses: [] });
    await expect(platformDb().update(schema.dashboards).set({ enabled: true }).where(eq(schema.dashboards.id, made.id))).rejects.toThrow();
    expect(await actions.createDashboardAction({ name: "speaker dashboard", madeFor: "" })).toMatchObject({ ok: false, errors: { name: "There is already a dashboard with that name." } });
    expect(await actions.createDashboardAction({ name: "  ", madeFor: "" })).toMatchObject({ ok: false, errors: { name: "Enter the dashboard's name." } });
    expect(await actions.saveDashboardAction(made.id, { name: "Chair Dashboard", madeFor: "" })).toMatchObject({ ok: false, errors: { name: "There is already a dashboard with that name." } });
    expect(await actions.saveDashboardAction(made.id, { name: "Speaker Dashboard", madeFor: "Speakers" })).toMatchObject({ ok: true });
    // The first address of any dashboard is its main one.
    await store.addAddress(owner, made.id, "speaker-dashboard.com");
    expect(await addressOf("speaker-dashboard.com")).toMatchObject({ isMain: true });
  });
});

describe("addresses", () => {
  it("are kept exactly as typed, www included, and never the platform's own", () => {
    expect(parseDashboardAddress(" https://WWW.Chair-Dashboard.com/start?x=1 ")).toEqual({ hostname: "www.chair-dashboard.com", name: "www" });
    expect(parseDashboardAddress("chair-dashboard.com")).toEqual({ hostname: "chair-dashboard.com", name: "@" });
    for (const bad of ["", "nonsense", "platform.test", "jane.platform.test", "app.platform.test", "my-app.replit.app", "co.uk"]) {
      expect(() => parseDashboardAddress(bad), bad).toThrow(DomainError);
    }
  });

  it("show their record the first time they are asked for, then connect", async () => {
    const { id, addresses } = await chair();
    const first = await store.checkAddress(owner, id, addresses[0].id);
    expect(first).toMatchObject({ status: "waiting", records: [{ type: "CNAME", name: "@", value: TARGET }, { type: "TXT" }] });
    expect(fakeWorld().customHostnames.map((h) => h.hostname)).toEqual(["chair-dashboard.com"]);
    fakeAddDns({ type: "CNAME", name: "chair-dashboard.com", content: TARGET });
    expect(await store.checkAddress(owner, id, addresses[0].id)).toMatchObject({ status: "connected", stage: "live" });
    expect(await findDashboardByHost("chair-dashboard.com")).toMatchObject({ isMain: true, mainAddress: "chair-dashboard.com", dashboard: { key: "chair", enabled: false } });
    // It is no site's address.
    expect(await findSiteByHost("chair-dashboard.com")).toBeNull();
  });

  it("has one main one, and never moves it from a connected address to one that is not", async () => {
    const { id, addresses } = await chair();
    const [main, spare] = addresses;
    await store.makeMainAddress(owner, id, spare.id);
    expect((await chair()).addresses).toMatchObject([
      { hostname: "chairdashboard.com", isMain: true },
      { hostname: "chair-dashboard.com", isMain: false },
    ]);
    await store.makeMainAddress(owner, id, main.id);
    await connect("chair-dashboard.com");
    expect(await actions.makeMainAddressAction(id, spare.id)).toEqual({ ok: false, message: "Connect this address first. Visitors use chair-dashboard.com until then.", errors: undefined });
    await connect("chairdashboard.com");
    expect(await actions.makeMainAddressAction(id, spare.id)).toMatchObject({ ok: true });
    // The database holds it to one, whatever the code does.
    await expect(platformDb().update(schema.dashboardAddresses).set({ isMain: true })).rejects.toThrow();
    expect(mainAddressProblem({ status: "waiting" }, undefined)).toBeNull();
  });

  it("removes a spare one everywhere, and the main one only when it is the last", async () => {
    const { id, addresses } = await chair();
    await connect("chairdashboard.com");
    expect(await actions.removeAddressAction(id, addresses[0].id)).toMatchObject({ ok: false, message: "Make another address the main one first." });
    await store.removeAddress(owner, id, addresses[1].id);
    expect(fakeWorld().customHostnames).toEqual([]);
    expect(await findDashboardByHost("chairdashboard.com")).toBeNull();
    await store.removeAddress(owner, id, addresses[0].id);
    expect(await platformDb().select().from(schema.hostnameClaims)).toEqual([]);
  });

  it("of one dashboard cannot be changed through another", async () => {
    const { addresses } = await chair();
    const key = await store.createDashboard(owner, { name: "Speaker Dashboard", madeFor: "" });
    const other = (await store.loadDashboards(owner)).find((d) => d.key === key)!;
    await expect(store.removeAddress(owner, other.id, addresses[1].id)).rejects.toThrow("That address is no longer on this dashboard.");
    await expect(store.makeMainAddress(owner, other.id, addresses[1].id)).rejects.toThrow();
  });
});

describe("one address, one owner", () => {
  it("a dashboard cannot take a chair's domain, nor a chair a dashboard's, in either form", async () => {
    const site = await makeSite("alpha");
    const { user } = await makeMember(site.id, "chair");
    const { id } = await chair();
    await checkSiteDomain({ site, domain: "janedoe.test", actorUserId: user.id });
    expect(await actions.addAddressAction(id, "www.janedoe.test")).toMatchObject({ ok: false, errors: { address: "That address is already in use, by a dashboard or a chair's site." } });
    await expect(checkSiteDomain({ site, domain: "chair-dashboard.com", actorUserId: user.id })).rejects.toThrow("Another site already uses that domain.");
    // Refused, the chair keeps what they had, and holds no part of the one they asked for.
    const rows = await platformDb().select().from(schema.siteDomains).orderBy(asc(schema.siteDomains.hostname));
    expect(rows.map((row) => row.hostname)).toEqual(["janedoe.test", "www.janedoe.test"]);
    expect((await loadSiteDomain(site)).domain).toBe("janedoe.test");
    expect(fakeWorld().customHostnames).toHaveLength(2);
    // Let go, the address is free again.
    await removeSiteDomain({ site, actorUserId: user.id });
    expect(await actions.addAddressAction(id, "www.janedoe.test")).toMatchObject({ ok: true });
  });

  it("two people asking at once: one gets it", async () => {
    const { id } = await chair();
    const site = await makeSite("alpha");
    const { user } = await makeMember(site.id, "chair");
    const results = await Promise.allSettled([store.addAddress(owner, id, "both.test"), checkSiteDomain({ site, domain: "both.test", actorUserId: user.id })]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("a chair's account holds a starter address and up to three domains", () => {
  const list = (siteId: string) =>
    platformDb()
      .select({ position: schema.siteAddresses.position, baseDomain: schema.siteAddresses.baseDomain, isMain: schema.siteAddresses.isMain })
      .from(schema.siteAddresses)
      .where(eq(schema.siteAddresses.siteId, siteId))
      .orderBy(asc(schema.siteAddresses.position));

  it("starts with the starter address, and follows the domain as it connects, changes and goes", async () => {
    const site = await makeSite("alpha");
    const { user } = await makeMember(site.id, "chair");
    const starter = { position: 0, baseDomain: null };
    expect(await list(site.id)).toEqual([{ ...starter, isMain: true }]);

    await checkSiteDomain({ site, domain: "first.test", actorUserId: user.id });
    expect(await list(site.id)).toEqual([{ ...starter, isMain: true }, { position: 1, baseDomain: "first.test", isMain: false }]);
    for (const name of ["first.test", "www.first.test"]) fakeAddDns({ type: "CNAME", name, content: TARGET });
    await checkSiteDomain({ site, domain: "first.test", actorUserId: user.id });
    expect(await list(site.id)).toEqual([{ ...starter, isMain: false }, { position: 1, baseDomain: "first.test", isMain: true }]);
    const rows = await platformDb().select().from(schema.siteDomains);
    expect(new Set(rows.map((row) => row.siteAddressId)).size).toBe(1);
    expect(rows[0].siteAddressId).not.toBeNull();

    await checkSiteDomain({ site, domain: "second.test", actorUserId: user.id });
    expect(await list(site.id)).toEqual([{ ...starter, isMain: true }, { position: 1, baseDomain: "second.test", isMain: false }]);
    await removeSiteDomain({ site, actorUserId: user.id });
    expect(await list(site.id)).toEqual([{ ...starter, isMain: true }]);
  });

  it("the database refuses a fourth domain and a second main address", async () => {
    const site = await makeSite("alpha");
    const add = (position: number, isMain = false) => siteDb(site.id, (tx) => tx.insert(schema.siteAddresses).values({ siteId: site.id, position, baseDomain: `d${position}.test`, isMain }));
    for (const position of [1, 2, 3]) await add(position);
    await expect(add(4)).rejects.toThrow();
    await expect(add(3)).rejects.toThrow();
    await platformDb().delete(schema.siteAddresses).where(eq(schema.siteAddresses.position, 3));
    await expect(add(3, true)).rejects.toThrow();
  });

  it("the main site's address is the main domain, taken over from the site that had it", async () => {
    const first = await makeSite("clarence-williams");
    const [address] = await platformDb().update(schema.siteAddresses).set({ isMain: false }).where(eq(schema.siteAddresses.siteId, first.id)).returning();
    expect(address.position).toBe(0);
    const [old] = await platformDb().insert(schema.siteAddresses).values({ siteId: first.id, position: 1, baseDomain: "platform.test", isMain: true }).returning();
    await platformDb().insert(schema.siteDomains).values({ siteId: first.id, siteAddressId: old.id, hostname: "platform.test", status: "active", isPrimary: true });
    const main = await ensureMainSite({ name: "CEO Advisory Group" });
    expect(await list(main!.id)).toEqual([{ position: 0, baseDomain: null, isMain: false }, { position: 1, baseDomain: "platform.test", isMain: true }]);
    expect(await list(first.id)).toEqual([{ position: 0, baseDomain: null, isMain: true }]);
    expect(await primaryAddress(main!)).toBe("platform.test");
  });
});

describe("what a visitor gets on a dashboard's address", () => {
  it("nothing while the dashboard is off: no redirect, and no site", async () => {
    await connect("chair-dashboard.com");
    await connect("chairdashboard.com");
    expect((await visit("chairdashboard.com", "/")).location).toBeNull();
    // Handed on as a chair's address would be, and no site holds it: "not found".
    expect((await visit("chair-dashboard.com", "/")).rewrite).toContain("/sites/chair-dashboard.com");
    expect(await spareAddressTarget("chairdashboard.com")).toBeNull();
    expect(await findSiteByHost("chairdashboard.com")).toBeNull();
  });

  it("once on, a spare address leads to the same page on the main one, for good", async () => {
    await switchOnChair();
    await connect("chairdashboard.com");
    // The main address does not answer yet: nobody is sent to it.
    expect((await visit("chairdashboard.com", "/")).location).toBeNull();
    await connect("chair-dashboard.com");
    expect(await visit("chairdashboard.com", "/request?from=email")).toMatchObject({ status: 301, location: "http://chair-dashboard.com/request?from=email", cache: "no-cache" });
    expect((await visit("chairdashboard.com", "/robots.txt")).status).toBe(301);
    // The main address shows the landing page, and what is under it, by an address nobody can type.
    expect(await visit("chair-dashboard.com", "/")).toMatchObject({ location: null, rewrite: "http://chair-dashboard.com/dashboard-pages/chair" });
    expect((await visit("chair-dashboard.com", "/pricing?x=1")).rewrite).toBe("http://chair-dashboard.com/dashboard-pages/chair/pricing?x=1");
    for (const host of ["chair-dashboard.com", "app.platform.test", "alpha.platform.test"]) {
      for (const path of ["/dashboard-pages", "/dashboard-pages/chair"]) expect(await visit(host, path), `${host}${path}`).toMatchObject({ status: 404, rewrite: null });
    }
    // The platform's own endpoints answer where they are asked.
    expect((await visit("chairdashboard.com", "/api/edge-check")).location).toBeNull();
    // A chair's site is not touched.
    await makeSite("alpha");
    expect(await visit("alpha.platform.test", "/")).toMatchObject({ location: null, rewrite: expect.stringContaining("/sites/alpha.platform.test") });
  });

  it("follows a change of main address at once", async () => {
    await switchOnChair();
    await connect("chair-dashboard.com");
    await connect("chairdashboard.com");
    expect((await visit("chairdashboard.com", "/")).location).toBe("http://chair-dashboard.com/");
    await store.makeMainAddress(owner, (await chair()).id, (await addressOf("chairdashboard.com")).id);
    expect((await visit("chairdashboard.com", "/")).location).toBeNull();
    expect((await visit("chair-dashboard.com", "/")).location).toBe("http://chairdashboard.com/");
  });

  it("edge-check says which dashboard an address reaches", async () => {
    await connect("chair-dashboard.com");
    asked.headers = new Headers({ [RESOLVED_HOST_HEADER]: "chair-dashboard.com" });
    const answer = await (await edgeCheck()).json();
    expect(answer).toMatchObject({ kind: "dashboard", site: null, dashboard: { key: "chair", on: false, isMain: true } });
  });
});

describe("the address a person came in on", () => {
  it("is kept with their request, without its port", async () => {
    const site = await makeSite("alpha");
    await makeMember(site.id, "chair");
    const form = new FormData();
    const values = { from: "front", name: "Pat Visitor", email: "pat@prospect.test", phone: "(404) 555-0199", company: "Acme", title: "CEO", employees: "11 to 50", revenue: "$5M to $20M", message: "", consent: "yes" };
    for (const [name, value] of Object.entries(values)) form.set(name, value);
    const { state } = await submitInterviewRequest("alpha.platform.test:3000", "203.0.113.9", form);
    const leads = await platformDb().select().from(schema.leads);
    expect(state.status).toBe("sent");
    expect(leads.map((lead) => lead.arrivedOn)).toEqual(["alpha.platform.test"]);
  });
});

describe("the robots file, asked for under the Worker's own name for it", () => {
  it("is each address's own: a chair site's, a dashboard's, and the app's", async () => {
    await makeSite("alpha");
    await connect("chair-dashboard.com");
    await connect("chairdashboard.com");
    await switchOnChair();
    // The Worker asks for /robots-file, because the hosting service answers /robots.txt itself.
    expect(await visit("alpha.platform.test", "/robots-file")).toMatchObject({ status: 200, rewrite: expect.stringMatching(/\/sites\/alpha\.platform\.test\/robots\.txt$/) });
    expect(await visit("chair-dashboard.com", "/robots-file")).toMatchObject({ status: 200, rewrite: expect.stringMatching(/\/dashboard-pages\/chair\/robots\.txt$/) });
    expect(await visit("app.platform.test", "/robots-file")).toMatchObject({ status: 200, rewrite: expect.stringMatching(/\/robots\.txt$/) });
    // Asked for by its usual name, nothing changes.
    expect(await visit("alpha.platform.test", "/robots.txt")).toMatchObject({ status: 200, rewrite: expect.stringMatching(/\/sites\/alpha\.platform\.test\/robots\.txt$/) });
    // A spare address leads to the main one's file, as any of its pages does.
    expect(await visit("chairdashboard.com", "/robots-file")).toMatchObject({ status: 301, location: "http://chair-dashboard.com/robots.txt" });
  });

  it("lets the app's own address be read: its pages say for themselves that they are not to be listed", async () => {
    const { GET } = await import("@/app/(app)/robots.txt/route");
    expect(await GET().text()).toBe("User-agent: *\nAllow: /\n");
  });
});
