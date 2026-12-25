import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/**
 * A dashboard's landing page: what is kept, what a visitor reads, and that
 * only Publish and the switch change it.
 */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => signedIn.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

const actions = await import("@/features/admin/dashboards/actions");
const landing = await import("@/features/admin/dashboards/landing");
const store = await import("@/features/admin/dashboards/store");
const { loadAdminAddOns, saveAddOn } = await import("@/features/admin/outreach/add-ons-admin");
const rules = await import("@/features/dashboard-landing/settings");
const { addOnsForSite } = await import("@/server/add-ons");
const { NotAllowedError } = await import("@/server/auth/guards");
const { ensureReferenceData } = await import("@/server/bootstrap");
const { dashboardListing, draftLanding, landingMetadata, publishedLanding } = await import("@/server/dashboard-landing");
const { forgetDashboardCache } = await import("@/server/dashboards");
const { platformDb, schema } = await import("@/server/db/client");
const robotsRoute = await import("@/app/(site)/dashboard-pages/[key]/robots.txt/route");
const sitemapRoute = await import("@/app/(site)/dashboard-pages/[key]/sitemap.xml/route");
const { makeSite, makeUser, resetDatabase } = await import("./helpers");

const { applyLandingChange, landingChangeSchema, landingView, readLandingSettings, sameLanding, USUAL_TOP, usualSearch } = rules;
const PRODUCTS = [
  { seedKey: "authority_desk", name: "The Authority Desk", description: "Articles.", link: "https://authority-desk.com/" },
  { seedKey: "call_flow_tracker", name: "Call Flow Tracker", description: "Calls.", link: "https://callflowtracker.com/" },
];
const LINKS = { signIn: "https://app.test/sign-in", terms: "https://app.test/terms", privacy: "https://app.test/privacy" };
const view = (settings = readLandingSettings({}), products = PRODUCTS) => landingView({ name: "Chair Dashboard", settings, products, form: { questions: [], thankYou: "Thank you." }, year: 2027, links: LINKS, addresses: { app: "app.test", starter: "your-name.platform.test" }, credit: "© 2027 Chair Dashboard | an Agility Engineers, LLC Platform" });
const picture = (name = "hills.png") => new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])], name, { type: "image/png" });

let owner: Viewer;
let id: string;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  forgetDashboardCache();
  const user = await makeUser("owner@platform.test", { superAdmin: true });
  owner = { userId: user.id, email: user.email, name: "Owner", isSuperAdmin: true, memberships: [] };
  signedIn.viewer = owner;
  id = (await store.loadDashboards(owner))[0].id;
});

describe("what is kept", () => {
  it("starts as drawn: five sections, solid colors, and the six steps in order", () => {
    const start = readLandingSettings({});
    expect(start.top).toEqual(USUAL_TOP);
    expect(start.sections).toEqual(["features", "how", "domain", "suite", "invite"].map((one) => ({ id: one, on: true })));
    expect(Object.values(start.backgrounds).map((one) => one.on)).toEqual([false, false, false]);
    expect(start.suite.map((step) => step.id)).toEqual(["authority_desk", "here", "call_flow_tracker", "smart_scheduler", "premium_leads", "insta_newsletter"]);
    // Whatever order the database gives the keys back in, the same page reads as the same.
    expect(sameLanding(start, readLandingSettings(JSON.parse(JSON.stringify({ suite: start.suite, sections: start.sections, backgrounds: start.backgrounds, top: start.top }))))).toBe(true);
  });

  it("is made whole when it is read: nothing twice, nothing missing, and what is always on stays on", () => {
    const odd = readLandingSettings({
      sections: [{ id: "invite", on: false }, { id: "how", on: false }, { id: "how", on: true }],
      suite: [{ id: "here", on: false }, { id: "premium_leads", on: false }],
      backgrounds: { hero: { on: true, picture: "https://elsewhere.test/x.jpg" } },
    });
    expect(odd.sections.map((one) => `${one.id} ${one.on}`)).toEqual(["invite true", "how false", "features true", "domain true", "suite true"]);
    expect(odd.suite[0]).toEqual({ id: "here", on: true });
    expect(odd.suite).toHaveLength(6);
    // Only a picture of ours or an uploaded one, never an address from elsewhere or anything that could leave the style.
    expect(odd.backgrounds.hero).toEqual({ on: true, picture: "/front-page/hero-bg.jpg" });
    expect(readLandingSettings("nonsense")).toEqual(readLandingSettings({}));
    const file = "/files/0b0e1b0a-1111-4222-8333-444455556666";
    expect(readLandingSettings({ backgrounds: { hero: { on: true, picture: `${file}/hills.png` } } }).backgrounds.hero.picture).toBe(`${file}/hills.png`);
    expect(readLandingSettings({ backgrounds: { hero: { on: true, picture: `${file}/x"), url(y` } } }).backgrounds.hero.picture).toBe("/front-page/hero-bg.jpg");
  });

  it("changes one thing at a time, and an order can lose nothing", () => {
    const start = readLandingSettings({});
    const moved = applyLandingChange(start, { kind: "sectionOrder", ids: ["suite", "features", "how", "domain", "invite"] });
    expect(moved.sections[0].id).toBe("suite");
    expect(applyLandingChange(start, { kind: "section", id: "invite", on: false })).toEqual(start);
    expect(applyLandingChange(start, { kind: "step", id: "here", on: false })).toEqual(start);
    for (const ids of [["features"], ["features", "features", "how", "domain", "suite"], ["features", "how", "domain", "suite", "pricing"]]) {
      expect(landingChangeSchema.safeParse({ kind: "sectionOrder", ids }).success).toBe(false);
    }
  });
});

describe("what a visitor reads", () => {
  it("a box left empty shows the usual wording", () => {
    const settings = { ...readLandingSettings({}), top: { label: "", heading: "Fill every seat.", intro: "" } };
    expect(view(settings).top).toEqual({ label: USUAL_TOP.label, heading: "Fill every seat.", intro: USUAL_TOP.intro });
  });

  it("the suite counts what shows, says which step this is, and leaves out what Add-ons does not have", () => {
    const steps = view().steps;
    expect(steps.map((step) => step.name)).toEqual(["The Authority Desk", "Chair Dashboard", "Call Flow Tracker"]);
    expect(steps[1]).toMatchObject({ here: true, label: "You are here", link: null });
    expect(steps[2]).toMatchObject({ label: "Hear the phone ring", text: "Calls.", link: "https://callflowtracker.com/" });
    // One step is not a flow.
    expect(view(readLandingSettings({}), []).sections).toEqual(["features", "how", "domain", "invite"]);
    expect(rules.suiteRow("smart_scheduler", "Chair Dashboard", PRODUCTS).note).toBe("Not in Add-ons yet. Visitors do not see it.");
    expect(rules.suiteRow("here", "Chair Dashboard", PRODUCTS).note).toBe('This dashboard. Marked "You are here".');
  });

  it("a picture only where its switch is on", () => {
    const settings = applyLandingChange(readLandingSettings({}), { kind: "background", id: "domain", on: true });
    expect(view(settings).backgrounds).toEqual({ hero: null, domain: "/front-page/meeting-bg.jpg", invite: null });
  });

  it("nothing on the page names Vistage, whatever is typed", async () => {
    const page = await import("node:fs").then((fs) => fs.readFileSync("src/features/dashboard-landing/LandingPage.tsx", "utf8"));
    expect(page).not.toMatch(/vistage/i);
    expect(JSON.stringify(await draftLanding("chair"))).not.toMatch(/vistage/i);
    expect(await actions.saveTopAction(id, { label: "", heading: "For Vistage chairs", intro: "" })).toMatchObject({ ok: false, errors: { heading: "This page never names Vistage. Choose other words." } });
  });
});

describe("draft, publish and the switch", () => {
  const heading = async () => (await publishedLanding("chair"))?.top.heading ?? null;

  it("a visitor reads only what was published, and only while the dashboard is on", async () => {
    expect(await landing.loadLanding(owner, id)).toMatchObject({ published: false, hasChanges: true });
    expect(await actions.switchDashboardAction(id, true)).toMatchObject({ ok: false, message: "Publish the landing page first." });
    // The database holds it to that, whatever the code does.
    await expect(platformDb().update(schema.dashboards).set({ enabled: true })).rejects.toThrow();

    expect(await actions.publishLandingAction(id)).toMatchObject({ ok: true, message: "Published. Visitors see it once you switch the dashboard on, under Name and addresses." });
    expect(await heading()).toBeNull();
    expect(await actions.switchDashboardAction(id, true)).toMatchObject({ ok: true });
    expect(await heading()).toBe(USUAL_TOP.heading);
    expect(await landing.loadLanding(owner, id)).toMatchObject({ published: true, hasChanges: false });

    await landing.saveTop(owner, id, { label: "", heading: "  Fill   every seat. ", intro: "" });
    await landing.changeLanding(owner, id, { kind: "section", id: "how", on: false });
    expect(await landing.loadLanding(owner, id)).toMatchObject({ hasChanges: true, draft: { top: { heading: "Fill every seat." } } });
    expect(await heading()).toBe(USUAL_TOP.heading);
    expect(await draftLanding("chair")).toMatchObject({ top: { heading: "Fill every seat." }, sections: ["features", "domain", "suite", "invite"] });

    expect(await actions.publishLandingAction(id)).toMatchObject({ message: "Published. This is now what visitors see." });
    expect(await heading()).toBe("Fill every seat.");
    await landing.switchDashboard(owner, id, false);
    expect(await heading()).toBeNull();
    const audit = await platformDb().select({ action: schema.auditLog.action }).from(schema.auditLog).where(eq(schema.auditLog.targetId, id));
    expect(audit.map((row) => row.action)).toEqual(["dashboard.page_published", "dashboard.switched", "dashboard.page_published", "dashboard.switched"]);
  });

  it("two changes at once are both kept", async () => {
    await Promise.all([
      landing.changeLanding(owner, id, { kind: "section", id: "how", on: false }),
      landing.changeLanding(owner, id, { kind: "background", id: "hero", on: true }),
      landing.changeLanding(owner, id, { kind: "step", id: "premium_leads", on: false }),
    ]);
    const { draft } = (await landing.loadLanding(owner, id))!;
    expect(draft.sections.find((one) => one.id === "how")?.on).toBe(false);
    expect(draft.backgrounds.hero.on).toBe(true);
    expect(draft.suite.find((one) => one.id === "premium_leads")?.on).toBe(false);
  });

  it("a product edited in Add-ons reads the same here at once, and Smart Scheduler is offered to no chair", async () => {
    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    expect((await publishedLanding("chair"))!.steps.map((step) => step.name)).toEqual(["The Authority Desk", "Chair Dashboard", "Call Flow Tracker", "Smart Scheduler", "Premium Leads", "Insta Newsletter"]);
    const desk = (await loadAdminAddOns()).find((one) => one.seedKey === "authority_desk")!;
    await saveAddOn(owner, desk.id, { name: "The Desk", description: "New words.", link: "https://desk.example/" });
    expect((await publishedLanding("chair"))!.steps[0]).toMatchObject({ name: "The Desk", text: "New words.", link: "https://desk.example/" });
    const site = await makeSite("alpha");
    expect((await addOnsForSite(site.id)).map((one) => one.name)).not.toContain("Smart Scheduler");
  });

  it("a picture is replaced in the draft, and the original can be brought back", async () => {
    const data = new FormData();
    data.set("file", picture());
    expect(await actions.replacePictureAction(id, "hero", data)).toMatchObject({ ok: true });
    expect((await landing.loadLanding(owner, id))!.draft.backgrounds.hero).toMatchObject({ on: false, picture: expect.stringMatching(/^\/files\/[0-9a-f-]{36}\/hills\.png$/) });
    const [file] = await platformDb().select().from(schema.files);
    expect(file).toMatchObject({ siteId: null, purpose: "dashboard_picture", visibility: "public" });
    await landing.changeLanding(owner, id, { kind: "backgroundOriginal", id: "hero" });
    expect((await landing.loadLanding(owner, id))!.draft.backgrounds.hero.picture).toBe("/front-page/hero-bg.jpg");
    data.set("file", new File(["<svg/>"], "x.svg", { type: "image/svg+xml" }));
    expect(await actions.replacePictureAction(id, "hero", data)).toMatchObject({ ok: false, message: "That file type is not accepted. Upload a JPG or PNG image." });
    expect(await actions.replacePictureAction(id, "footer", data)).toMatchObject({ ok: false });
  });

  it("a dashboard held for later has no landing page, and never starts from another's", async () => {
    await landing.publishLanding(owner, id);
    const key = await store.createDashboard(owner, { name: "Speaker Dashboard", madeFor: "" });
    const later = (await store.loadDashboards(owner)).find((one) => one.key === key)!;
    expect(later).toMatchObject({ later: true, published: false, on: false });
    expect(await landing.loadLanding(owner, later.id)).toBeNull();
    expect(await draftLanding(key)).toBeNull();
    for (const attempt of [actions.publishLandingAction(later.id), actions.switchDashboardAction(later.id, true)]) {
      expect(await attempt).toMatchObject({ ok: false, message: "This dashboard is held for later. It has no landing page yet." });
    }
  });
});

describe("search engines", () => {
  const { GET: robots } = robotsRoute;
  const { GET: sitemap } = sitemapRoute;
  const ask = (get: typeof robots) => get(new Request("http://x.test"), { params: Promise.resolve({ key: "chair" }) });
  const connectMain = () => platformDb().update(schema.dashboardAddresses).set({ status: "active" }).where(eq(schema.dashboardAddresses.isMain, true));

  it("are told not to list it until the switch is on, and it needs a published page and a connected address", async () => {
    expect(await actions.switchListingAction(id, true)).toMatchObject({ ok: false, message: "Publish the landing page first." });
    await expect(platformDb().update(schema.dashboards).set({ searchListed: true })).rejects.toThrow();
    // Off: no robots file, no page list and no title to read.
    expect((await ask(robots)).status).toBe(404);
    expect(await landingMetadata("chair")).toEqual({ title: "Not found", robots: { index: false, follow: false } });

    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    expect(await actions.switchListingAction(id, true)).toMatchObject({ ok: false, message: "Connect the main address first." });
    expect(await landingMetadata("chair")).toMatchObject({ robots: { index: false, follow: false } });
    // It may be read, or a search engine would never see that it asks not to be listed.
    expect(await (await ask(robots)).text()).toBe("User-agent: *\nAllow: /\n");
    expect((await ask(sitemap)).status).toBe(404);

    await connectMain();
    expect(await actions.switchListingAction(id, true)).toMatchObject({ ok: true });
    expect(await landingMetadata("chair")).toMatchObject({
      metadataBase: new URL("https://chair-dashboard.com"),
      title: "Chair Dashboard: build your authority and grow your group",
      alternates: { canonical: "/" },
      robots: { index: true, follow: true },
      // With no picture chosen, a shared link shows the platform's own.
      openGraph: { url: "https://chair-dashboard.com", images: [{ url: "/brand/dashboard-share.png" }] },
    });
    expect(await (await ask(robots)).text()).toContain("Sitemap: https://chair-dashboard.com/sitemap.xml");
    const list = await (await ask(sitemap)).text();
    expect(list.match(/<loc>[^<]*<\/loc>/g)).toEqual(["<loc>https://chair-dashboard.com/</loc>", "<loc>https://chair-dashboard.com/terms</loc>", "<loc>https://chair-dashboard.com/privacy</loc>"]);

    // An address that stops answering, or a dashboard switched off, is offered to nobody.
    await platformDb().update(schema.dashboardAddresses).set({ status: "failed" });
    expect(await dashboardListing("chair")).toMatchObject({ listed: false });
    expect((await ask(sitemap)).status).toBe(404);
    await landing.switchDashboard(owner, id, false);
    expect(await dashboardListing("chair")).toBeNull();
    // And the switch can always be turned off.
    expect(await actions.switchListingAction(id, false)).toMatchObject({ ok: true });
  });

  it("the words wait for Publish, follow the dashboard's name while they are the usual ones, and never name Vistage", async () => {
    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    const usual = usualSearch("Chair Dashboard");
    await landing.saveSearch(owner, id, { ...usual, description: " For   chairs. " });
    expect((await landing.loadLanding(owner, id))!.draft.search).toEqual({ title: "", description: "For chairs.", picture: null });
    expect(await landingMetadata("chair")).toMatchObject(usual);
    await landing.publishLanding(owner, id);
    await store.saveDashboard(owner, id, { name: "Chairs' Desk", madeFor: "" });
    expect(await landingMetadata("chair")).toMatchObject({ title: "Chairs' Desk: build your authority and grow your group", description: "For chairs." });
    expect(await actions.saveSearchAction(id, { title: "Vistage chairs", description: "" })).toMatchObject({ ok: false, errors: { title: "This page never names Vistage. Choose other words." } });
    expect(JSON.stringify(usual)).not.toMatch(/vistage/i);
  });

  it("a picture for shared links is added, published and removed", async () => {
    const data = new FormData();
    data.set("file", picture("share.png"));
    expect(await actions.uploadSharePictureAction(id, data)).toMatchObject({ ok: true });
    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    expect(await landingMetadata("chair")).toMatchObject({ openGraph: { images: [{ url: expect.stringMatching(/^\/files\/.*share\.png$/) }] }, twitter: { card: "summary_large_image" } });
    await landing.changeLanding(owner, id, { kind: "noSharePicture" });
    expect((await landing.loadLanding(owner, id))!.draft.search.picture).toBeNull();
  });
});

describe("who may touch it", () => {
  it("is the super admin alone, in every function and every action", async () => {
    const someone: Viewer = { ...owner, isSuperAdmin: false };
    const top = { label: "", heading: "Mine", intro: "" };
    const change = { kind: "section", id: "how", on: false } as const;
    const data = new FormData();
    data.set("file", picture());
    for (const attempt of [
      () => landing.loadLanding(someone, id),
      () => landing.changeLanding(someone, id, change),
      () => landing.saveTop(someone, id, top),
      () => landing.replacePicture(someone, id, "hero", picture()),
      () => landing.saveSearch(someone, id, { title: "Mine", description: "" }),
      () => landing.uploadSharePicture(someone, id, picture()),
      () => landing.switchListing(someone, id, true),
      () => landing.publishLanding(someone, id),
      () => landing.switchDashboard(someone, id, true),
    ]) {
      await expect(attempt()).rejects.toThrow(NotAllowedError);
    }
    for (const viewer of [someone, null]) {
      signedIn.viewer = viewer;
      const results = [
        await actions.changeLandingAction(id, change),
        await actions.saveTopAction(id, top),
        await actions.replacePictureAction(id, "hero", data),
        await actions.saveSearchAction(id, { title: "Mine", description: "" }),
        await actions.uploadSharePictureAction(id, data),
        await actions.switchListingAction(id, true),
        await actions.publishLandingAction(id),
        await actions.switchDashboardAction(id, true),
      ];
      expect(results.filter((result) => result.ok)).toEqual([]);
    }
    expect(await landing.loadLanding(owner, id)).toMatchObject({ published: false, draft: readLandingSettings({}) });
    expect(await platformDb().select().from(schema.files)).toEqual([]);
  });
});

describe("the platform's own pages beside the landing page", () => {
  const connectMain = () => platformDb().update(schema.dashboardAddresses).set({ status: "active" }).where(eq(schema.dashboardAddresses.isMain, true));

  it("name the dashboard's address as the real one once it is listed, and are not listed before", async () => {
    const { legalMetadata } = await import("@/server/platform-pages");
    // Nothing published: neither copy is listed, and each names the address it is read on.
    expect(await legalMetadata("terms", "app")).toMatchObject({ title: "Terms of Service", robots: { index: false, follow: true }, alternates: { canonical: "/terms" } });
    expect(String((await legalMetadata("terms", "app")).metadataBase)).toBe("https://app.platform.test/");

    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    await connectMain();
    expect((await legalMetadata("privacy", "dashboard")).robots).toEqual({ index: false, follow: true });
    expect(await actions.switchListingAction(id, true)).toMatchObject({ ok: true });
    for (const at of ["app", "dashboard"] as const) {
      const told = await legalMetadata("privacy", at);
      // One real address for both copies, so a search engine counts them as one page.
      expect([String(told.metadataBase), told.alternates, told.robots], at).toEqual(["https://chair-dashboard.com/", { canonical: "/privacy" }, { index: true, follow: true }]);
    }
    expect((await legalMetadata("terms", "dashboard")).title).toBe("Terms of Service · Chair Dashboard");
  });

  it("say where to write: the platform's own address when one is set, otherwise the general site's Contact Us page", async () => {
    const { platformContact } = await import("@/server/platform-pages");
    const { resetEnvCache } = await import("@/server/env");
    const { ensureMainSite } = await import("@/server/bootstrap");
    expect(await platformContact()).toBeNull();
    await ensureMainSite({ name: "CEO Advisory Group" });
    expect(await platformContact()).toEqual({ href: "https://platform.test/contact", label: "platform.test/contact" });
    process.env.PLATFORM_CONTACT_EMAIL = "support@chair-dashboard.test";
    resetEnvCache();
    try {
      expect(await platformContact()).toEqual({ href: "mailto:support@chair-dashboard.test", label: "support@chair-dashboard.test" });
    } finally {
      delete process.env.PLATFORM_CONTACT_EMAIL;
      resetEnvCache();
    }
  });

  it("describe the page to search engines in words the page itself shows", async () => {
    const { landingStructuredData } = await import("@/server/dashboard-landing");
    expect(await landingStructuredData("chair")).toBeNull();
    await landing.publishLanding(owner, id);
    await landing.switchDashboard(owner, id, true);
    const data = (await landingStructuredData("chair"))!;
    const graph = data["@graph"] as Record<string, unknown>[];
    expect(graph.map((one) => one["@type"])).toEqual(["Organization", "WebSite", "WebPage", "SoftwareApplication"]);
    expect(graph[0]).toMatchObject({ name: "Chair Dashboard", url: "https://chair-dashboard.com", logo: "https://chair-dashboard.com/brand/dashboard-logo.png" });
    expect(graph[2]).toMatchObject({ name: "Chair Dashboard: build your authority and grow your group" });
    // Nothing about any chair, and never the word the page itself never uses.
    expect(JSON.stringify(data)).not.toMatch(/Vistage|ceo-advisory-group/i);
  });
});

describe("the platform's emails", () => {
  it("carry the platform's name when nobody is named as the sender, so no inbox shows a bare address", async () => {
    const { sendEmail } = await import("@/server/services/email");
    const { fakeWorld } = await import("@/server/services/fake-world");
    await sendEmail({ kind: "test_bare", to: "cal@chairs.test", sender: "noreply", subject: "One", text: "x" });
    await sendEmail({ kind: "test_named", to: "cal@chairs.test", sender: "chairInvite", fromName: "Olive Owner", subject: "Two", text: "x" });
    expect(fakeWorld().sent.slice(-2).map((mail) => [mail.from, mail.fromName])).toEqual([
      ["noreply@platform.test", "Chair Dashboard"],
      ["chair-invite@platform.test", "Olive Owner"],
    ]);
  });
});
