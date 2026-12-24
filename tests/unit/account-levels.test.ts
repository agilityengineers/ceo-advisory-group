import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountLevel } from "@/features/access/levels";
import type { Viewer } from "@/server/auth/viewer";

/** Account levels: Free, Paid and Complimentary, and what each one has. */

const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => signedIn.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const { levelAllows, levelAllowsCapability, levelAllowsFeature } = await import("@/features/access/levels");
const { FEATURES } = await import("@/features/access/registry");
const { askAboutUpgradingAction } = await import("@/features/add-ons/actions");
const { createChairSiteAction, setAccountLevelAction, switchFeatureAction } = await import("@/features/admin/actions");
const { loadAdminSites, loadFeatureAccess } = await import("@/features/admin/queries");
const { stepsFor } = await import("@/features/onboarding/rules");
const { landingPath } = await import("@/features/settings/landing");
const { askAboutUpgrading, setAccountLevel, UPGRADE_ALREADY, UPGRADE_NOT_NEEDED, UPGRADE_SENT } = await import("@/server/account-levels");
const { makeSiteContext } = await import("@/server/auth/guards");
const { CAPABILITIES } = await import("@/server/auth/permissions");
const { ensureMainSite, ensureReferenceData } = await import("@/server/bootstrap");
const { createChairSite } = await import("@/server/chair-sites");
const { platformDb, schema } = await import("@/server/db/client");
const { checkSiteDomain } = await import("@/server/domains");
const { getSiteFeatures } = await import("@/server/features");
const { fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { findSiteBySlug, forgetSiteCache } = await import("@/server/tenancy/sites");
const { shellForSite } = await import("@/ui/shell");
const { makeMember, makeSite, makeUser, resetDatabase, switchOn } = await import("./helpers");

let owner: Viewer;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
});

const setLevel = (siteId: string, level: AccountLevel) => setAccountLevel({ siteId, level, actorUserId: owner.userId, how: "by_hand" });
const reread = async (slug: string) => (await findSiteBySlug(slug))!;

/** A site with its chair signed in and named, and what they may do there. */
async function chairOf(slug: string, level: AccountLevel) {
  const made = await makeSite(slug);
  if (level !== "complimentary") await setLevel(made.id, level);
  const { user, member } = await makeMember(made.id, "chair", `chair@${slug}.test`);
  await platformDb().insert(schema.chairProfiles).values({ siteId: made.id, memberId: member.id, firstName: "Fay", lastName: "Free" });
  const viewer: Viewer = { userId: user.id, email: user.email, name: "Fay Free", isSuperAdmin: false, memberships: [{ siteId: made.id, siteSlug: slug, siteName: made.name, role: "chair", memberId: member.id, capabilities: null, fullAccess: false }] };
  const context = async () => makeSiteContext(viewer, await reread(slug), await getSiteFeatures(made.id))!;
  return { site: made, viewer, member, context };
}
const screens = (context: Awaited<ReturnType<Awaited<ReturnType<typeof chairOf>>["context"]>>) =>
  shellForSite(context)
    .nav.flatMap((group) => group.links)
    .map((link) => link.label);

describe("what a level allows", () => {
  it("is everything for Paid and Complimentary, and one page with its board for Free", () => {
    for (const level of ["paid", "complimentary"] as const) {
      expect(FEATURES.every((feature) => levelAllowsFeature(level, feature.key))).toBe(true);
      expect(CAPABILITIES.every((capability) => levelAllowsCapability(level, capability))).toBe(true);
      expect(levelAllowsFeature(level, "integration:slack")).toBe(true);
      expect([levelAllows(level, "own_address"), levelAllows(level, "own_domain")]).toEqual([true, true]);
    }
    expect(FEATURES.filter((feature) => levelAllowsFeature("free", feature.key)).map((feature) => feature.key)).toEqual(["leads", "chair_page", "onboarding"]);
    expect(CAPABILITIES.filter((capability) => levelAllowsCapability("free", capability))).toEqual(["site.settings", "chair_page.edit", "leads.work", "addons.view"]);
    expect(levelAllowsFeature("free", "integration:slack")).toBe(false);
    expect([levelAllows("free", "own_address"), levelAllows("free", "own_domain")]).toEqual([false, false]);
  });

  it("a site in the database starts Complimentary, so nothing a chair already has changes", async () => {
    const site = await makeSite("alpha");
    expect(site.accountLevel).toBe("complimentary");
    expect((await getSiteFeatures(site.id)).isOn("front_page")).toBe(true);
    await expect(platformDb().update(schema.sites).set({ accountLevel: "gold" as "paid" }).where(eq(schema.sites.id, site.id))).rejects.toThrow();
  });
});

describe("a free account", () => {
  it("has a short dashboard: Profile, the chair's page, the board and Add-ons", async () => {
    const free = await chairOf("free", "free");
    const context = await free.context();
    expect(screens(context)).toEqual(["Profile & integrations", "Chair page", "Guests & leads", "Add-ons"]);
    for (const capability of ["front_page.edit", "site.team", "meetings.edit", "events.edit", "speakers.edit", "landing_pages.edit", "advisors.manage"] as const) {
      expect(context.can(capability), capability).toBe(false);
      expect(context.holds(capability), capability).toBe(false);
    }
    expect(await landingPath(context)).toBe("/dashboard/free/chair-page");
    // A full account, with the same switches, has the rest.
    const full = await (await chairOf("full", "paid")).context();
    expect(screens(full)).toEqual(expect.arrayContaining(["Front page", "Team & access", "Group meeting pages", "Speakers"]));
    expect(await landingPath(full)).toBe("/dashboard/full/front-page");
  });

  it("is a ceiling over the switches for everyone, the super admin included", async () => {
    const free = await chairOf("free", "free");
    await switchOn(free.site.id, "events");
    await switchOn(free.site.id, "integration:slack");
    const features = await getSiteFeatures(free.site.id);
    expect(features.level).toBe("free");
    expect([features.isOn("events"), features.isOn("integration:slack"), features.isOn("front_page"), features.isOn("meetings")]).toEqual([false, false, false, false]);
    expect([features.isOn("leads"), features.isOn("chair_page"), features.isOn("onboarding")]).toEqual([true, true, true]);
    // The switches are kept as they were set.
    expect([features.switched.events, features.switched["integration:slack"], features.switched.front_page]).toEqual([true, true, true]);
    const visiting = makeSiteContext(owner, await reread("free"), features)!;
    expect([visiting.can("events.edit"), visiting.can("front_page.edit"), visiting.can("leads.work")]).toEqual([false, false, true]);
  });

  it("loses nothing on the way down, and has it all back on the way up", async () => {
    const site = (await chairOf("alpha", "paid")).site;
    await switchOn(site.id, "events");
    await switchOn(site.id, "meetings", false);
    expect(await setLevel(site.id, "free")).toEqual({ from: "paid", to: "free" });
    expect((await getSiteFeatures(site.id)).isOn("events")).toBe(false);
    await setLevel(site.id, "complimentary");
    const back = await getSiteFeatures(site.id);
    expect([back.isOn("events"), back.isOn("meetings"), back.isOn("front_page")]).toEqual([true, false, true]);
    const lines = (await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "site.level_changed"))).map((line) => line.metadata);
    expect(lines).toEqual([
      { from: "complimentary", to: "paid", how: "by_hand" },
      { from: "paid", to: "free", how: "by_hand" },
      { from: "free", to: "complimentary", how: "by_hand" },
    ]);
  });

  it("brings no domain of its own, whatever the screen sent", async () => {
    const free = await chairOf("free", "free");
    await expect(checkSiteDomain({ site: free.site, domain: "fay.test", actorUserId: free.viewer.userId })).rejects.toThrow("Your own domain comes with a full account.");
    expect(await platformDb().select().from(schema.siteDomains)).toEqual([]);
    expect(fakeWorld().calls).toEqual([]);
    await setLevel(free.site.id, "paid");
    expect((await checkSiteDomain({ site: free.site, domain: "fay.test", actorUserId: free.viewer.userId })).domain).toBe("fay.test");
  });

  it("is asked fewer things in Get started: no meeting pages and no website", () => {
    expect(stepsFor({ chairPage: true, meetings: false, frontPage: false })).toEqual(["about", "groups", "review"]);
  });
});

describe("who chooses the level", () => {
  it("only the super admin, and never for the platform's own site", async () => {
    const free = await chairOf("free", "free");
    signedIn.viewer = free.viewer;
    expect(await setAccountLevelAction(free.site.id, "paid")).toMatchObject({ ok: false });
    signedIn.viewer = null;
    expect(await setAccountLevelAction(free.site.id, "paid")).toMatchObject({ ok: false });
    expect((await reread("free")).accountLevel).toBe("free");

    signedIn.viewer = owner;
    expect(await setAccountLevelAction(free.site.id, "paid")).toEqual({ ok: true, message: "Saved: Paid." });
    expect(await setAccountLevelAction(free.site.id, "gold")).toMatchObject({ ok: false });
    const main = await ensureMainSite({ name: "CEO Advisory Group" });
    expect(await setAccountLevelAction(main.id, "free")).toEqual({ ok: false, message: "The platform's own site has no account level." });
    expect((await reread("free")).accountLevel).toBe("paid");
  });

  it("a payment could set Paid or Free, and never touches what the super admin gave", async () => {
    const site = await makeSite("alpha");
    await expect(setAccountLevel({ siteId: site.id, level: "complimentary", actorUserId: null, how: "payment" })).rejects.toThrow("Only the super admin");
    // Complimentary stays, whatever a payment says.
    expect(await setAccountLevel({ siteId: site.id, level: "free", actorUserId: null, how: "payment" })).toEqual({ from: "complimentary", to: "complimentary" });
    await setLevel(site.id, "free");
    expect(await setAccountLevel({ siteId: site.id, level: "paid", actorUserId: null, how: "payment" })).toEqual({ from: "free", to: "paid" });
  });

  it("a new site starts Free unless the super admin chose another level", async () => {
    const joined = await createChairSite({ siteName: "Joined", slug: "joined", chairName: "Jo In", chairEmail: "jo@joined.test", createdByUserId: null });
    expect(joined.site.accountLevel).toBe("free");

    const form = (level?: string) => {
      const data = new FormData();
      const slug = level ?? "none";
      for (const [name, value] of Object.entries({ siteName: `Site ${slug}`, slug: `site-${slug}`, chairName: "Cal Chair", chairEmail: `cal@${slug}.test`, ...(level ? { level } : {}) })) data.set(name, value);
      return data;
    };
    expect(await createChairSiteAction({ ok: false }, form())).toMatchObject({ ok: true });
    expect(await createChairSiteAction({ ok: false }, form("complimentary"))).toMatchObject({ ok: true });
    expect(await createChairSiteAction({ ok: false }, form("gold"))).toMatchObject({ ok: false, errors: { level: "Choose an account level." } });
    expect((await reread("site-none")).accountLevel).toBe("free");
    expect((await reread("site-complimentary")).accountLevel).toBe("complimentary");
    // Only a full account is told its site is live at an address.
    const mail = (to: string) => fakeWorld().sent.find((message) => message.to === to)!.text;
    expect(mail("cal@none.test")).not.toContain("It is live at");
    expect(mail("cal@complimentary.test")).toContain("It is live at site-complimentary.platform.test");
  });

  it("the super admin's table keeps each switch as it was set, and says who is on which level", async () => {
    const free = await chairOf("free", "free");
    expect(await switchFeatureAction(free.site.id, "events", true)).toEqual({ ok: true });
    const sites = await loadAdminSites();
    expect(sites.map((site) => [site.slug, site.level])).toEqual([["free", "free"]]);
    const rows = await loadFeatureAccess(sites);
    expect(rows.find((row) => row.key === "events")!.states[free.site.id]).toBe(true);
  });
});

describe("Ask about upgrading", () => {
  it("emails the super admin once a day, with replies going to the chair, and is in the record", async () => {
    const free = await chairOf("free", "free");
    signedIn.viewer = free.viewer;
    expect(await askAboutUpgradingAction("free")).toEqual({ ok: true, message: UPGRADE_SENT });
    expect(await askAboutUpgradingAction("free")).toEqual({ ok: true, message: UPGRADE_ALREADY });
    const sent = fakeWorld().sent.filter((message) => message.subject === "Fay Free asked about upgrading");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "owner@platform.test", replyTo: "chair@free.test" });
    expect(sent[0].text).toContain("Site: Site");
    // No price is named anywhere.
    expect(sent[0].text).not.toMatch(/\$|price|per month/i);
    const asked = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "account.upgrade_asked"));
    expect(asked).toMatchObject([{ siteId: free.site.id, actorUserId: free.viewer.userId }]);
    // The next day they may ask again.
    expect(await askAboutUpgrading(await free.context(), new Date(Date.now() + 25 * 60 * 60 * 1000))).toEqual({ ok: true, message: UPGRADE_SENT });
  });

  it("is for a free account, and for the people of that site", async () => {
    const full = await chairOf("full", "paid");
    signedIn.viewer = full.viewer;
    expect(await askAboutUpgradingAction("full")).toEqual({ ok: false, message: UPGRADE_NOT_NEEDED });
    await chairOf("free", "free");
    expect(await askAboutUpgradingAction("free")).toMatchObject({ ok: false });
    signedIn.viewer = null;
    expect(await askAboutUpgradingAction("free")).toMatchObject({ ok: false });
    expect(fakeWorld().sent).toEqual([]);
  });
});
