import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/**
 * The platform's own site, on the main domain.
 *
 * It names no chair and links to none: there is no list of chairs
 * anywhere. Somebody who asks for a CEO interview there says which city
 * and state they are in and lands on its Guests & leads board; the super
 * admin is told and follows them up personally. Nothing is sent to a
 * chair by the website. Passing a person on to a chair's board exists but
 * is switched off. The first chair site keeps everything it had, on its
 * own starter address.
 */
const signedIn = vi.hoisted(() => ({ viewer: null as Viewer | null }));
/** What the request proxy put on the request being answered: the path asked for, and the address used. */
const asked = vi.hoisted(() => ({ headers: new Headers() }));
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => signedIn.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => asked.headers }));

const { FEATURES, MAIN_SITE_SWITCHES } = await import("@/features/access/registry");
const { sendToChairAction } = await import("@/features/admin/main-site/actions");
const { loadChairChoices, sendToChair, SendToChairError, SWITCHED_OFF } = await import("@/features/admin/main-site/store");
const { loadAdminSites } = await import("@/features/admin/queries");
const { loadPublicChairs } = await import("@/features/front-page/chairs");
const { frontPageMetadata } = await import("@/features/front-page/metadata");
const { FIRST_SITE_CHAIR, MAIN_SITE_CONTACT, mainSiteSettings } = await import("@/features/front-page/settings");
const { loadFrontPage } = await import("@/features/front-page/store");
const { CO_CHAIRS_BIO, facilitators } = await import("@/features/front-page/templates/wording");
const { buildView, loadFrontPageView, previewLinks, PUBLIC_LINKS } = await import("@/features/front-page/view");
const { submitInterviewRequest } = await import("@/features/interview/requests");
const { INTERVIEW_MAIN, interviewSchema, mainInterviewSchema } = await import("@/features/interview/rules");
const { newLeadRecipients } = await import("@/features/leads/notify");
const { MAIN_SITE_STAGES, placeLine, readSentTo, stateName, US_STATES } = await import("@/features/leads/rules");
const { addNote, createLead, loadBoard, loadPerson } = await import("@/features/leads/store");
const { claimInvitations } = await import("@/server/auth/viewer");
const { NotAllowedError } = await import("@/server/auth/guards");
const { ensureFirstSite, ensureMainSite, ensureReferenceData } = await import("@/server/bootstrap");
const { platformDb, schema, siteDb } = await import("@/server/db/client");
const { FeatureSwitchError, getSiteFeatures, setSiteFeature } = await import("@/server/features");
const { fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { isChairSitePath } = await import("@/server/tenancy/host");
const { movedChairSiteLink } = await import("@/server/tenancy/moved-links");
const { findFirstChairSite, findMainSite, findSiteByHost, forgetSiteCache, primaryAddress } = await import("@/server/tenancy/sites");
const { checkSlug, MAIN_SITE_SLUGS } = await import("@/server/tenancy/slugs");
const { makeMember, makeSite, makeUser, resetDatabase, switchOn, teamMail } = await import("./helpers");

const ROOT = "platform.test";
const OWNER = "owner@platform.test";

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  signedIn.viewer = null;
  asked.headers = new Headers();
});

/** The platform as a first publish leaves it: the owner's chair site, and the main site. */
async function platform() {
  const first = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
  const main = await ensureMainSite({ name: "CEO Advisory Group" });
  return { first, main };
}

/** The owner, signed in for the first time: the super admin, and the chair of the first site. */
async function ownerSignsIn(): Promise<Viewer> {
  const owner = await makeUser(OWNER, { superAdmin: true });
  await platformDb().update(schema.users).set({ firstName: "Clarence", lastName: "Williams" }).where(eq(schema.users.id, owner.id));
  await claimInvitations({ userId: owner.id, email: OWNER });
  return { userId: owner.id, email: OWNER, name: "Clarence Williams", isSuperAdmin: true, memberships: [] };
}

/** A second chair site, with its chair signed in and named. */
async function chairSite(slug: string, first: string, last: string, extra: Partial<typeof schema.chairProfiles.$inferInsert> = {}) {
  const site = await makeSite(slug);
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId: chair.member.id, firstName: first, lastName: last, ...extra });
  return { site, chair };
}

function interviewForm(changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    from: "front",
    name: "Pat Prospect",
    email: "pat@prospect.test",
    phone: "(404) 555-0199",
    company: "Prospect Works",
    title: "CEO",
    city: "Atlanta",
    state: "GA",
    employees: "11 to 50",
    revenue: "$5M to $20M",
    message: "I want to hear how a group works.",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

describe("setting up the main site", () => {
  it("gives the main domain to a site of its own, and leaves the first chair site on its starter address", async () => {
    const { first, main } = await platform();
    expect(main).toMatchObject({ slug: "main", kind: "main", name: "CEO Advisory Group", status: "active" });
    expect(first).toMatchObject({ slug: "clarence-williams", kind: "chair" });

    expect((await findSiteByHost(ROOT))?.id).toBe(main.id);
    expect((await findSiteByHost(`www.${ROOT}`))?.id).toBe(main.id);
    expect((await findSiteByHost(`clarence-williams.${ROOT}`))?.id).toBe(first.id);
    expect(await primaryAddress(main)).toBe(ROOT);
    expect(await primaryAddress(first)).toBe(`clarence-williams.${ROOT}`);
    expect((await findMainSite())?.id).toBe(main.id);
    expect((await findFirstChairSite())?.id).toBe(first.id);
  });

  it("starts the main site with the drawn page and no chair, and with only its front page and its board switched on", async () => {
    const { main } = await platform();
    const frontPage = await loadFrontPage(main.id);
    expect(frontPage.published).toEqual(mainSiteSettings());
    expect(frontPage.hasChanges).toBe(false);
    expect(frontPage.published.template).toBe("classic");
    expect(frontPage.published.videos.map((video) => video.placement)).toEqual(["hero", "platform", "testimonials", "testimonials", "testimonials", "meeting"]);
    expect(frontPage.published.feeds).toEqual([]);
    expect(frontPage.published.legal.contact).toBe(MAIN_SITE_CONTACT);

    const features = await getSiteFeatures(main.id);
    const on = FEATURES.filter((feature) => features.isOn(feature.key)).map((feature) => feature.key);
    expect(on).toEqual(["front_page", "leads"]);

    // Nobody is invited to it, and nobody belongs to it.
    expect(await platformDb().select().from(schema.invitations).where(eq(schema.invitations.siteId, main.id))).toEqual([]);
    expect(await loadPublicChairs(main.id)).toEqual([]);
  });

  it("moves the main domain away from the chair site that used to show it, and keeps everything else of that site", async () => {
    // As an earlier version left it: one site, holding the main domain and its www form.
    const first = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    const now = new Date();
    await platformDb()
      .insert(schema.siteDomains)
      .values([
        { siteId: first.id, hostname: ROOT, status: "active", isPrimary: true, activatedAt: now },
        { siteId: first.id, hostname: `www.${ROOT}`, status: "active", isPrimary: false, activatedAt: now },
        { siteId: first.id, hostname: "clarencewilliams.example", status: "pending", isPrimary: false },
      ]);
    const owner = await ownerSignsIn();
    const lead = await createLead({ siteId: first.id, kind: "lead", source: "front", name: "Earlier Lead" });
    expect((await findSiteByHost(ROOT))?.id).toBe(first.id);

    const main = await ensureMainSite({ name: "CEO Advisory Group" });
    expect((await findSiteByHost(ROOT))?.id).toBe(main.id);
    expect((await findSiteByHost(`www.${ROOT}`))?.id).toBe(main.id);
    const domains = await platformDb().select().from(schema.siteDomains);
    expect(domains.map((row) => [row.hostname, row.siteId === main.id ? "main" : "first", row.isPrimary]).sort()).toEqual([
      ["clarencewilliams.example", "first", false],
      [ROOT, "main", true],
      [`www.${ROOT}`, "main", false],
    ]);

    // The chair site is as it was: its chair, its profile, its front page and its people.
    expect(await loadPublicChairs(first.id)).toMatchObject([{ name: "Clarence Williams", phone: "(404) 476-6300" }]);
    expect((await loadBoard(first.id)).cards.map((card) => card.id)).toEqual([lead.id]);
    expect((await loadBoard(main.id)).cards).toEqual([]);
    expect((await platformDb().select().from(schema.siteMembers)).map((member) => [member.siteId, member.userId])).toEqual([[first.id, owner.userId]]);
  });

  it("is made once: a later publish undoes no edit and adds no second main site", async () => {
    const { first, main } = await platform();
    await platformDb().update(schema.sites).set({ name: "Renamed" }).where(eq(schema.sites.id, main.id));
    await switchOn(main.id, "meetings", true);
    await siteDb(main.id, (tx) => tx.update(schema.siteFrontPages).set({ published: { ...mainSiteSettings(), template: "midnight" } }));
    // The super admin gives the www form to another site on purpose.
    await platformDb().update(schema.siteDomains).set({ siteId: first.id, siteAddressId: null }).where(eq(schema.siteDomains.hostname, `www.${ROOT}`));

    const again = await ensureMainSite({ name: "CEO Advisory Group" });
    await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    expect(again.id).toBe(main.id);
    expect(again.name).toBe("Renamed");
    expect((await getSiteFeatures(main.id)).isOn("meetings")).toBe(true);
    expect((await loadFrontPage(main.id)).published.template).toBe("midnight");
    forgetSiteCache();
    expect((await findSiteByHost(`www.${ROOT}`))?.id).toBe(first.id);
    expect((await platformDb().select().from(schema.sites)).map((site) => site.kind).sort()).toEqual(["chair", "main"]);
  });

  it("can only ever be one, and takes a name no chair can claim", async () => {
    const { main } = await platform();
    await expect(platformDb().insert(schema.sites).values({ slug: "second-main", name: "Second", kind: "main" })).rejects.toThrow();
    await expect(platformDb().update(schema.sites).set({ kind: "portal" as "main" }).where(eq(schema.sites.id, main.id))).rejects.toThrow();
    for (const slug of MAIN_SITE_SLUGS) expect(checkSlug(slug)).toBe("reserved");
  });

  it("is never left without a name, whatever the settings held", async () => {
    // The example settings file leaves the main site's name empty.
    const main = await ensureMainSite({ name: "   " });
    expect(main.name).toBe("CEO Advisory Group");
  });

  it("takes the next name when a chair already held the first before it was kept back", async () => {
    await makeSite("main");
    const main = await ensureMainSite({ name: "CEO Advisory Group" });
    expect(main).toMatchObject({ slug: "home", kind: "main" });
    expect((await findSiteByHost(ROOT))?.id).toBe(main.id);
  });

  it("is not a chair site: All chair sites leaves it out, and the first chair site is still the owner's", async () => {
    await platform();
    await makeSite("northside");
    expect((await loadAdminSites()).map((site) => site.slug)).toEqual(["clarence-williams", "northside"]);
    // The next publish finds the first chair site, not the main site.
    const first = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    expect(first.slug).toBe("clarence-williams");
  });
});

describe("the first chair site and the owner's Vistage address", () => {
  it("gives visitors the Vistage address and sends replies to it, from the start", async () => {
    const { first } = await platform();
    expect(FIRST_SITE_CHAIR.publicEmail).toBe("clarence.williams@vistagechair.com");

    // Before the owner signs in, the page already shows it.
    expect(await loadPublicChairs(first.id)).toMatchObject([{ name: "Clarence Williams", title: "Vistage Chair", email: "clarence.williams@vistagechair.com" }]);
    const [email] = await platformDb().select().from(schema.siteEmailSettings).where(eq(schema.siteEmailSettings.siteId, first.id));
    expect(email.replyTo).toBe("clarence.williams@vistagechair.com");

    // Once they sign in it is their own profile's, and theirs to change.
    await ownerSignsIn();
    const [profile] = await platformDb().select().from(schema.chairProfiles);
    expect(profile).toMatchObject({ siteId: first.id, firstName: "Clarence", lastName: "Williams", title: "Vistage Chair", publicEmail: "clarence.williams@vistagechair.com" });
    expect(await loadPublicChairs(first.id)).toMatchObject([{ email: "clarence.williams@vistagechair.com", vistageUrl: "https://vistage.com/chairs/clarence.williams" }]);
  });

  it("never puts an address that does not read as one on a page", async () => {
    const site = await makeSite("alpha");
    await platformDb()
      .insert(schema.invitations)
      .values({ siteId: site.id, email: "chair@alpha.test", role: "chair", meta: { profile: { firstName: "Ann", lastName: "Lee", publicEmail: "javascript:alert(1)" } } });
    expect(await loadPublicChairs(site.id)).toMatchObject([{ name: "Ann Lee", email: "" }]);
  });

  it("leaves the main site with no reply address of its own", async () => {
    const { main } = await platform();
    const [email] = await platformDb().select().from(schema.siteEmailSettings).where(eq(schema.siteEmailSettings.siteId, main.id));
    expect(email.replyTo).toBeNull();
  });
});

describe("the main site's front page names no chair", () => {
  const chair = (name: string) => ({
    name,
    title: "Vistage Chair",
    phone: "(404) 476-6300",
    email: "chair@example.test",
    bio: "My own words.",
    linkedinUrl: "https://www.linkedin.com/in/someone/",
    vistageUrl: "https://vistage.com/chairs/someone",
    bookingUrl: "https://calendly.com/someone",
    photoUrl: null,
  });

  it("shows nobody, whoever belongs to the site, and speaks for all chairs instead", () => {
    const view = buildView({ siteName: "CEO Advisory Group", settings: mainSiteSettings(), chairs: [chair("Clarence Williams")], articles: [], links: PUBLIC_LINKS, main: true });
    expect(view.main).toBe(true);
    expect(view.chairs).toEqual([]);
    expect(view.co).toBe(false);
    expect(facilitators(view)).toEqual({ label: "Group Facilitators", names: "", title: "Vistage Chairs", bio: CO_CHAIRS_BIO, phone: "", customHeading: "" });
    // The words it prints name nobody.
    expect(JSON.stringify([view.chairs, facilitators(view)])).not.toMatch(/Clarence|Williams|476-6300|calendly|linkedin/i);
  });

  it("links to no list of chairs: the main site's links are a chair site's, and nothing more", () => {
    const main = buildView({ siteName: "Main", settings: mainSiteSettings(), chairs: [], articles: [], links: PUBLIC_LINKS, main: true });
    expect(main.links).toEqual(PUBLIC_LINKS);
    expect(Object.keys(main.links).sort()).toEqual(["contact", "home", "interview", "login", "privacy", "terms"]);
    const preview = buildView({ siteName: "Main", settings: mainSiteSettings(), chairs: [], articles: [], links: previewLinks("main"), main: true });
    expect(JSON.stringify([main.links, preview.links])).not.toContain("chairs");

    const chairSiteView = buildView({ siteName: "Alpha", settings: mainSiteSettings(), chairs: [chair("Ann Lee")], articles: [], links: PUBLIC_LINKS });
    expect(chairSiteView.main).toBe(false);
    expect(facilitators(chairSiteView)).toMatchObject({ label: "Group Facilitator", names: "Ann Lee", bio: "My own words.", phone: "(404) 476-6300" });
  });

  it("is what a visitor to the main domain gets, while the chair's own site still names its chair", async () => {
    const { first, main } = await platform();
    await ownerSignsIn();
    const onMain = (await loadFrontPageView(main, "published", PUBLIC_LINKS)).view;
    expect(onMain).toMatchObject({ main: true, siteName: "CEO Advisory Group", chairs: [], template: "classic" });
    expect(onMain.videos.hero?.videoId).toBe("-aHPCXLaE-c");

    const onChair = (await loadFrontPageView(first, "published", PUBLIC_LINKS)).view;
    expect(onChair.main).toBe(false);
    expect(onChair.chairs).toMatchObject([{ name: "Clarence Williams", title: "Vistage Chair", phone: "(404) 476-6300", email: "clarence.williams@vistagechair.com" }]);

    // The titles search engines and shared links carry.
    expect((await frontPageMetadata(main)).title).toBe("CEO Advisory Group");
    expect((await frontPageMetadata(first)).title).toBe("CEO Advisory Group | Clarence Williams, Vistage Chair");
    expect(String((await frontPageMetadata(main)).metadataBase)).toBe(`https://${ROOT}/`);
    expect(String((await frontPageMetadata(first)).metadataBase)).toBe(`https://clarence-williams.${ROOT}/`);

    // Even somebody added to the main site as a chair is never named on it.
    const stray = await makeMember(main.id, "co_chair", "stray@platform.test");
    await platformDb().insert(schema.chairProfiles).values({ siteId: main.id, memberId: stray.member.id, firstName: "Stray", lastName: "Chair", phone: "(555) 000-9999" });
    expect((await loadFrontPageView(main, "published", PUBLIC_LINKS)).view.chairs).toEqual([]);
    expect((await frontPageMetadata(main)).title).toBe("CEO Advisory Group");
    expect((await frontPageMetadata(main, "Contact Us")).title).toBe("Contact Us | CEO Advisory Group");
  });

  it("sends an old link on the main domain on to the same address on the first chair site, files and private keys included", async () => {
    const { first, main } = await platform();
    const beta = await chairSite("beta", "Ann", "Lee");
    const on = (path: string) => {
      asked.headers = new Headers({ "x-cag-path": path });
    };

    // A page, and a file a page handed out, with the key that opens it.
    on("/meetings/march-meeting");
    expect(await movedChairSiteLink(main)).toBe(`https://clarence-williams.${ROOT}/meetings/march-meeting`);
    on("/speakers/sky/resources/abc123?key=members-key");
    expect(await movedChairSiteLink(main)).toBe(`https://clarence-williams.${ROOT}/speakers/sky/resources/abc123?key=members-key`);
    on("/trusted-advisors/ann/resources/abc123?key=k");
    expect(await movedChairSiteLink(main)).toBe(`https://clarence-williams.${ROOT}/trusted-advisors/ann/resources/abc123?key=k`);

    // The main site's own pages go nowhere, and a chair's site is never sent anywhere.
    for (const path of ["/", "/interview", "/contact?x=/meetings/a", "/chairs"]) {
      on(path);
      expect(await movedChairSiteLink(main), path).toBeNull();
    }
    on("/meetings/march-meeting");
    expect(await movedChairSiteLink(first)).toBeNull();
    expect(await movedChairSiteLink(beta.site)).toBeNull();

    // With no chair site to send to, the link is simply not found.
    await platformDb().update(schema.sites).set({ status: "suspended" }).where(eq(schema.sites.kind, "chair"));
    expect(await movedChairSiteLink(main)).toBeNull();
  });

  it("knows the pages only a chair's site has, so an old link on the main domain can be sent on", () => {
    for (const path of ["/chair/clarence-williams", "/meetings/march", "/events/summit", "/speakers", "/speakers/sky/resources/1", "/for/manufacturing", "/trusted-advisors"]) {
      expect(isChairSitePath(path), path).toBe(true);
    }
    for (const path of ["/", "/chairs", "/interview", "/contact", "/terms", "/privacy", "/chairman", "/formal"]) {
      expect(isChairSitePath(path), path).toBe(false);
    }
  });
});

describe("a request on the main site", () => {
  it("lands on the main site's board with the person's city and state, tells the super admin, and hands the visitor to no booking link", async () => {
    const { first, main } = await platform();
    await ownerSignsIn();

    const { state, handOff } = await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm());
    expect(state.status).toBe("sent");
    // The chair's Calendly link belongs to the chair's own site, not to this one.
    expect(handOff).toBeNull();

    const board = await loadBoard(main.id);
    expect(board.cards).toMatchObject([
      { kind: "lead", name: "Pat Prospect", company: "Prospect Works", place: "Atlanta, GA", source: "front", sourceLabel: "Front page", stageId: board.stages[0].id },
    ]);
    expect(await loadPerson(main.id, board.cards[0].id)).toMatchObject({ city: "Atlanta", state: "GA", email: "pat@prospect.test", title: "CEO" });
    expect(board.sent).toEqual([]);
    // Nothing reached a chair: not the board of the owner's own chair site, and no email but the super admin's.
    expect((await loadBoard(first.id)).cards).toEqual([]);

    // Everything sent since the owner signed in, which brought their own welcome.
    const mail = fakeWorld().sent.filter((message) => !message.subject.startsWith("Welcome to "));
    expect(mail.map((message) => [message.to, message.subject])).toEqual([
      [OWNER, "New CEO interview request: Pat Prospect"],
      ["pat@prospect.test", "We have your request for a CEO interview"],
    ]);
    // The main site names no chair, in its email as on its pages, and offers nobody's booking link.
    expect(mail[1].text).toBe(
      ["Hello Pat,", "", "Thank you for asking about a CEO interview.", "", `Someone from ${main.name} will be in touch to set up a 15-minute call.`, "", "If you have a question in the meantime, reply to this email."].join("\n"),
    );
    expect(mail[1].fromName).toBe(main.name);
    expect(mail[0].replyTo).toBe("pat@prospect.test");
    expect(mail[0].text).toContain("City and state: Atlanta, GA");
    expect(mail[0].text).toContain("Nobody is their chair: get in touch, and introduce them to a chair in their area.");
    expect(mail[0].text).toContain(`https://app.${ROOT}/dashboard/main/leads?person=${board.cards[0].id}`);
  });

  it("needs the city and the state, and takes a state only from its list", async () => {
    const { main } = await platform();
    const missing = await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm({ city: "  ", state: "" }));
    expect(missing.state).toMatchObject({ status: "error", errors: { city: "Enter your city.", state: "Choose your state." } });
    // What was typed comes back, so nothing is lost.
    expect(missing.state.values).toMatchObject({ name: "Pat Prospect", city: "  ", state: "" });

    for (const state of ["Georgia", "ga", "ZZ", "<b>GA</b>"]) {
      const refused = await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm({ state }));
      expect(refused.state.errors, state).toEqual({ state: "Choose your state." });
    }
    expect((await loadBoard(main.id)).cards).toEqual([]);
    expect(fakeWorld().sent).toEqual([]);

    // Every state on the list, and the District of Columbia, is taken; the city is tidied.
    expect(US_STATES).toHaveLength(51);
    expect((await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm({ city: "  Washington  ", state: "DC" }))).state.status).toBe("sent");
    expect((await loadBoard(main.id)).cards).toMatchObject([{ place: "Washington, DC" }]);
    expect(stateName("DC")).toBe("District of Columbia");
    expect(stateName("GA")).toBe("Georgia");
    expect(placeLine("Atlanta", "GA")).toBe("Atlanta, GA");
    expect(placeLine("", null)).toBe("");
  });

  it("arrives the same way on the www form of the main domain", async () => {
    const { main } = await platform();
    expect((await submitInterviewRequest(`www.${ROOT}`, "203.0.113.9", interviewForm())).state.status).toBe("sent");
    expect((await loadBoard(main.id)).cards).toHaveLength(1);
  });

  it("starts the main board with the steps the super admin takes, not a chair's", async () => {
    const { first, main } = await platform();
    const board = await loadBoard(main.id);
    expect(board.stages.map((stage) => stage.name)).toEqual(["New request", "Contacted", "Introduced to a chair", "Submitted to Vistage", "Not a fit"]);
    expect(board.stages.map((stage) => stage.name)).toEqual([...MAIN_SITE_STAGES]);
    expect(board.stages.filter((stage) => stage.isNotAFit).map((stage) => stage.name)).toEqual(["Not a fit"]);
    // A chair's board starts as it always has.
    expect((await loadBoard(first.id)).stages).toHaveLength(8);
  });

  it("tells the super admin and anyone the board's own list names", async () => {
    const { main } = await platform();
    expect(await newLeadRecipients(main.id)).toEqual([OWNER]);
    await makeMember(main.id, "assistant", "desk@platform.test");
    expect(await newLeadRecipients(main.id)).toEqual([OWNER, "desk@platform.test"]);
    // A chair site is unchanged: the super admin is not told about its people.
    const beta = await chairSite("beta", "Ann", "Lee");
    expect(await newLeadRecipients(beta.site.id)).toEqual(["chair@beta.test"]);
  });

  it("still hands a visitor on a chair's own site to that chair's booking link, and asks them for no city or state", async () => {
    const { first } = await platform();
    await ownerSignsIn();
    // A chair's form has no such fields: a request without them is whole, and one that sends them anyway has them left out.
    const { state, handOff } = await submitInterviewRequest(`clarence-williams.${ROOT}`, "203.0.113.9", interviewForm({ city: "", state: "" }));
    expect(state.status).toBe("sent");
    expect(handOff).toBe("https://calendly.com/clarencewilliams/ceo-private-peer-advisory-group-interview-15-mins?name=Pat+Prospect&email=pat%40prospect.test");
    await submitInterviewRequest(`clarence-williams.${ROOT}`, "203.0.113.9", interviewForm({ name: "Sent Anyway", city: "Atlanta", state: "GA" }));
    const cards = (await loadBoard(first.id)).cards;
    expect(cards.map((card) => [card.name, card.sourceLabel, card.place]).sort()).toEqual([
      ["Pat Prospect", "Front page", ""],
      ["Sent Anyway", "Front page", ""],
    ]);
    expect(teamMail().map((message) => message.to)).toEqual([OWNER, OWNER]);
    expect(fakeWorld().sent[0].text).not.toContain("City and state");
  });

  it("tells the visitor what happens next in the main site's own words", () => {
    expect(INTERVIEW_MAIN.steps).toEqual(["Tell us about you", "We introduce you to a Vistage Chair in your area", "Decide together on a full CEO interview"]);
    expect(INTERVIEW_MAIN.button).toBe("Send my request");
    expect(`CEO Advisory Group ${INTERVIEW_MAIN.sent}`).toBe("CEO Advisory Group will be in touch to introduce you to a Vistage Chair in your area.");
    // The two forms differ only in where the person is.
    expect(Object.keys(mainInterviewSchema.shape).filter((key) => !(key in interviewSchema.shape))).toEqual(["city", "state"]);
  });
});

describe("Send to a chair is switched off until the super admin's site has it switched on", () => {
  it("starts off: nothing is sent to a chair, whoever asks and however", async () => {
    const { main } = await platform();
    const owner = await ownerSignsIn();
    const beta = await chairSite("beta", "Ann", "Lee");
    await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm());
    const [card] = (await loadBoard(main.id)).cards;
    resetFakeWorld();

    expect(MAIN_SITE_SWITCHES.map((feature) => [feature.key, feature.startsWith])).toEqual([
      ["send_to_chair", "off"],
      ["area_links", "off"],
    ]);
    expect((await getSiteFeatures(main.id)).isOn("send_to_chair")).toBe(false);

    // The super admin themselves is refused, by the store and through the action.
    await expect(sendToChair(owner, { leadId: card.id, siteId: beta.site.id })).rejects.toThrow(SWITCHED_OFF);
    signedIn.viewer = owner;
    expect(await sendToChairAction(card.id, beta.site.id)).toEqual({ ok: false, message: "Sending a person to a chair is switched off." });

    // Nothing moved, nothing was marked, nobody was emailed.
    expect((await loadBoard(beta.site.id)).cards).toEqual([]);
    const board = await loadBoard(main.id);
    expect(board.cards.map((person) => person.id)).toEqual([card.id]);
    expect(board.sent).toEqual([]);
    expect((await loadPerson(main.id, card.id))?.sentTo).toBeNull();
    expect(fakeWorld().sent).toEqual([]);
  });

  it("is a switch of the main site alone, and is not one of the features drawn on All chair sites", async () => {
    const { first, main } = await platform();
    const owner = await ownerSignsIn();
    expect(FEATURES.map((feature) => feature.key)).not.toContain("send_to_chair");
    await expect(setSiteFeature({ siteId: first.id, featureKey: "send_to_chair", enabled: true, actorUserId: owner.userId })).rejects.toBeInstanceOf(FeatureSwitchError);
    expect((await getSiteFeatures(first.id)).isOn("send_to_chair")).toBe(false);

    await setSiteFeature({ siteId: main.id, featureKey: "send_to_chair", enabled: true, actorUserId: owner.userId });
    expect((await getSiteFeatures(main.id)).isOn("send_to_chair")).toBe(true);
    await setSiteFeature({ siteId: main.id, featureKey: "send_to_chair", enabled: false, actorUserId: owner.userId });
    expect((await getSiteFeatures(main.id)).isOn("send_to_chair")).toBe(false);
  });
});

describe("sending a person to a chair, once it is switched on", () => {
  async function waiting() {
    const { first, main } = await platform();
    const owner = await ownerSignsIn();
    await switchOn(main.id, "send_to_chair");
    await submitInterviewRequest(ROOT, "203.0.113.9", interviewForm());
    const [card] = (await loadBoard(main.id)).cards;
    resetFakeWorld();
    return { first, main, owner, leadId: card.id };
  }

  it("offers the chair sites that can take a person, by chair and address", async () => {
    const { first, owner } = await waiting();
    const beta = await chairSite("beta", "Ann", "Lee");
    const off = await chairSite("gamma", "Gus", "Hall");
    await switchOn(off.site.id, "leads", false);
    const suspended = await chairSite("delta", "Dee", "Fox");
    await platformDb().update(schema.sites).set({ status: "suspended" }).where(eq(schema.sites.id, suspended.site.id));
    // A site with no chair and nobody invited has nobody to tell.
    await makeSite("empty");

    expect(await loadChairChoices(owner)).toEqual([
      { siteId: beta.site.id, chairs: "Ann Lee", address: `beta.${ROOT}` },
      { siteId: first.id, chairs: "Clarence Williams", address: `clarence-williams.${ROOT}` },
    ]);
  });

  it("puts them on the chair's board as anyone new arrives, tells the chair's team, and keeps a record on the main board", async () => {
    const { main, owner, leadId } = await waiting();
    const beta = await chairSite("beta", "Ann", "Lee");
    await addNote(main.id, leadId, "Wants a group near Atlanta.", { userId: owner.userId, name: owner.name });

    const sent = await sendToChair(owner, { leadId, siteId: beta.site.id });
    expect(sent).toMatchObject({ siteId: beta.site.id, chairs: "Ann Lee", address: `beta.${ROOT}`, by: "Clarence Williams" });

    // On the chair's board: in their first stage, with every answer, where they came from, and the note.
    const theirs = await loadBoard(beta.site.id);
    expect(theirs.cards).toMatchObject([
      { kind: "lead", name: "Pat Prospect", company: "Prospect Works", place: "Atlanta, GA", source: "front", sourceLabel: `Front page · ${ROOT}`, stageId: theirs.stages[0].id },
    ]);
    expect(theirs.cards[0].id).toBe(sent.leadId);
    const person = await loadPerson(beta.site.id, theirs.cards[0].id);
    expect(person).toMatchObject({
      email: "pat@prospect.test",
      phone: "(404) 555-0199",
      title: "CEO",
      city: "Atlanta",
      state: "GA",
      employees: "11 to 50",
      revenue: "$5M to $20M",
      message: "I want to hear how a group works.",
      sentTo: null,
    });
    const notes = person!.events.filter((event) => event.type === "note").map((event) => event.note);
    expect(notes).toHaveLength(2);
    expect(notes).toContain("Wants a group near Atlanta.");
    expect(notes.find((note) => note.startsWith("Asked on the main site"))).toMatch(new RegExp(`^Asked on the main site, ${ROOT.replace(".", "\\.")}, on .+\\. Sent to you by Clarence Williams\\.$`));

    // Their consent is the one they gave on the main site, not a new one.
    const [original] = await platformDb().select().from(schema.leads).where(eq(schema.leads.id, leadId));
    const [copy] = await platformDb().select().from(schema.leads).where(eq(schema.leads.id, sent.leadId!));
    expect(copy.consentAt?.toISOString()).toBe(original.consentAt?.toISOString());
    expect(copy.siteId).toBe(beta.site.id);

    // The chair's team is told, as about anyone new; the super admin is not told again.
    expect(fakeWorld().sent.map((message) => [message.to, message.subject])).toEqual([["chair@beta.test", "New CEO interview request: Pat Prospect"]]);
    expect(fakeWorld().sent[0].text).toContain(`https://app.${ROOT}/dashboard/beta/leads?person=${sent.leadId}`);

    // On the main board they have left the stages and stand under "Sent to a chair".
    const mine = await loadBoard(main.id);
    expect(mine.cards).toEqual([]);
    expect(mine.sent).toMatchObject([{ id: leadId, name: "Pat Prospect", company: "Prospect Works", sentTo: { chairs: "Ann Lee", address: `beta.${ROOT}`, leadId: sent.leadId } }]);
    const record = await loadPerson(main.id, leadId);
    expect(record?.sentTo).toMatchObject({ siteId: beta.site.id, chairs: "Ann Lee" });
    expect(record?.events[0]).toMatchObject({ type: "note", note: `Sent to Ann Lee (beta.${ROOT}).`, actorName: "Clarence Williams" });

    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "main_site.person_sent_to_chair"));
    expect(audit).toMatchObject([{ siteId: main.id, actorUserId: owner.userId, targetId: leadId, metadata: { toSiteId: beta.site.id, toSiteSlug: "beta", toLeadId: sent.leadId } }]);
  });

  it("can send a person to the owner's own chair site", async () => {
    const { first, owner, leadId } = await waiting();
    const sent = await sendToChair(owner, { leadId, siteId: first.id });
    expect(sent.chairs).toBe("Clarence Williams");
    expect((await loadBoard(first.id)).cards).toMatchObject([{ name: "Pat Prospect", sourceLabel: `Front page · ${ROOT}` }]);
    expect(fakeWorld().sent.map((message) => message.to)).toEqual([OWNER]);
  });

  it("sends a person once only", async () => {
    const { main, owner, leadId } = await waiting();
    const beta = await chairSite("beta", "Ann", "Lee");
    const gamma = await chairSite("gamma", "Gus", "Hall");
    await sendToChair(owner, { leadId, siteId: beta.site.id });
    await expect(sendToChair(owner, { leadId, siteId: gamma.site.id })).rejects.toThrow("Pat Prospect has already been sent to Ann Lee.");
    expect((await loadBoard(gamma.site.id)).cards).toEqual([]);
    expect((await loadBoard(beta.site.id)).cards).toHaveLength(1);
    expect((await loadBoard(main.id)).sent).toHaveLength(1);
  });

  it("refuses a site that cannot take a person, and a person who is not on the main board, and changes nothing", async () => {
    const { main, owner, leadId } = await waiting();
    const off = await chairSite("gamma", "Gus", "Hall");
    await switchOn(off.site.id, "leads", false);
    const beta = await chairSite("beta", "Ann", "Lee");
    const theirs = await createLead({ siteId: beta.site.id, kind: "lead", source: "front", name: "Belongs To Beta" });

    await expect(sendToChair(owner, { leadId, siteId: off.site.id })).rejects.toBeInstanceOf(SendToChairError);
    // The main site is not a chair, and neither is a made-up site.
    await expect(sendToChair(owner, { leadId, siteId: main.id })).rejects.toBeInstanceOf(SendToChairError);
    await expect(sendToChair(owner, { leadId, siteId: "00000000-0000-4000-8000-000000000009" })).rejects.toBeInstanceOf(SendToChairError);
    // A person on a chair's own board cannot be taken from it this way.
    await expect(sendToChair(owner, { leadId: theirs.id, siteId: off.site.id })).rejects.toBeInstanceOf(SendToChairError);
    await expect(sendToChair(owner, { leadId: theirs.id, siteId: beta.site.id })).rejects.toThrow("That person is no longer on this board.");

    expect((await loadBoard(main.id)).cards.map((card) => card.id)).toEqual([leadId]);
    expect((await loadBoard(main.id)).sent).toEqual([]);
    expect((await loadBoard(beta.site.id)).cards.map((card) => card.id)).toEqual([theirs.id]);
    expect(fakeWorld().sent).toEqual([]);
  });

  it("is the super admin's alone: a chair, an assistant of the main site and a visitor are all refused", async () => {
    const { main, owner, leadId } = await waiting();
    const beta = await chairSite("beta", "Ann", "Lee");
    const desk = await makeMember(main.id, "assistant", "desk@platform.test");
    const asChair: Viewer = { userId: beta.chair.user.id, email: "chair@beta.test", name: "Ann Lee", isSuperAdmin: false, memberships: [] };
    const asDesk: Viewer = { userId: desk.user.id, email: "desk@platform.test", name: "Desk", isSuperAdmin: false, memberships: [] };

    for (const viewer of [asChair, asDesk]) {
      await expect(sendToChair(viewer, { leadId, siteId: beta.site.id })).rejects.toBeInstanceOf(NotAllowedError);
      await expect(loadChairChoices(viewer)).rejects.toBeInstanceOf(NotAllowedError);
    }
    for (const viewer of [null, asChair, asDesk]) {
      signedIn.viewer = viewer;
      expect(await sendToChairAction(leadId, beta.site.id)).toEqual({ ok: false, message: "You do not have access to do that." });
    }
    expect((await loadBoard(beta.site.id)).cards).toEqual([]);
    expect((await loadBoard(main.id)).sent).toEqual([]);

    // The super admin's own call goes through, and answers with the main board as it now stands.
    signedIn.viewer = owner;
    const result = await sendToChairAction(leadId, beta.site.id);
    expect(result).toMatchObject({ ok: true, message: "Sent to Ann Lee. They are on that chair's Guests & leads board now, and the chair's team has been told." });
    expect(result.board?.cards).toEqual([]);
    expect(result.board?.sent).toMatchObject([{ id: leadId }]);
    expect(result.person?.sentTo?.chairs).toBe("Ann Lee");
    expect(await sendToChairAction("not-an-id", beta.site.id)).toEqual({ ok: false, message: "Choose a chair first." });
  });

  it("keeps the two boards apart: the chair cannot reach the main board's record, nor the main board the chair's copy", async () => {
    const { main, owner, leadId } = await waiting();
    const beta = await chairSite("beta", "Ann", "Lee");
    const sent = await sendToChair(owner, { leadId, siteId: beta.site.id });
    expect(await loadPerson(beta.site.id, leadId)).toBeNull();
    expect(await loadPerson(main.id, sent.leadId!)).toBeNull();
    expect(await siteDb(beta.site.id, (tx) => tx.select().from(schema.leads).where(and(eq(schema.leads.id, leadId))))).toEqual([]);
  });

  it("reads where a person was sent only from a record that holds one", () => {
    expect(readSentTo(null)).toBeNull();
    expect(readSentTo({})).toBeNull();
    expect(readSentTo({ sentTo: "beta" })).toBeNull();
    expect(readSentTo({ sentTo: { chairs: "Ann Lee" } })).toBeNull();
    expect(readSentTo({ sentTo: { siteId: "s", chairs: "Ann Lee", address: "beta.platform.test", at: "2026-12-13T12:00:00.000Z", by: "Owner" } })).toEqual({
      siteId: "s",
      chairs: "Ann Lee",
      address: "beta.platform.test",
      at: "2026-12-13T12:00:00.000Z",
      by: "Owner",
      leadId: undefined,
    });
  });
});
