import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { submitInterviewRequest } from "@/features/interview/requests";
import { interviewPath, interviewSource } from "@/features/interview/rules";
import { aiKeyFor, connectAiKey, LandingKeyError, loadAiConnections, removeAiKey } from "@/features/landing-pages/keys";
import { buildPrompt, standInCopy, SYSTEM_PROMPT } from "@/features/landing-pages/prompt";
import {
  aiCopyShape,
  applyEdit,
  checkAiCopy,
  editSchema,
  forWho,
  landingFrom,
  landingVideos,
  looksLikeBot,
  plainText,
  publishProblems,
  readDoc,
  seatsText,
  servingLine,
  sizeText,
  suggestSlug,
  type EditInput,
  type GenerateInput,
  type LandingDoc,
} from "@/features/landing-pages/rules";
import {
  countVisit,
  generateLandingPage,
  isDeletedLandingSlug,
  LandingError,
  landingInterviewSource,
  listLandingPages,
  loadLandingPage,
  loadLandingPreview,
  loadPublicLanding,
  meetingChoices,
  publishLandingPage,
  removeLandingPage,
  saveLandingPage,
  saveSearchText,
  unpublishLandingPage,
  videoChoices,
} from "@/features/landing-pages/store";
import { loadLandingView } from "@/features/landing-pages/view";
import { loadBoard } from "@/features/leads/store";
import { meetingSchema, startingDoc, type Program } from "@/features/meetings/rules";
import { publishMeeting, saveMeeting } from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { defaultSettings, type Video } from "@/features/front-page/settings";
import { changeDraft, publishFrontPage } from "@/features/front-page/store";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { todayIn } from "@/features/time/zones";
import { makeSiteContext, type SiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { decryptSecret } from "@/server/crypto";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { openAiSchema } from "@/server/services/ai-writers";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const ANTHROPIC_KEY = "sk-ant-test-key-for-landing-pages-K9x2";
const OPENAI_KEY = "sk-proj-test-key-for-landing-pages-Q7w3";

/** A valid answer from the AI, as the stand-in gives it. */
const goodCopy = () => standInCopy({ industry: "Manufacturing", area: "North Atlanta", siteName: "Alpha CEO Group", chairFirstNames: "Ann" });

const generateInput = (changes: Partial<GenerateInput> = {}): GenerateInput => ({
  industry: "Manufacturing",
  programId: "ce",
  area: "North Atlanta",
  revenue: "$5M to $20M",
  employees: "Any size",
  angle: "",
  meetingMode: "next",
  meetingId: "",
  provider: "anthropic",
  answers: [],
  ...changes,
});

const day = (offset: number) => todayIn("America/New_York", new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

async function world(slug = "alpha", options: { featureOn?: boolean } = {}) {
  await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const helper = await makeMember(site.id, "assistant", `helper@${slug}.test`, ["landing_pages.edit", "leads.work"]);
  if (options.featureOn !== false) await switchOn(site.id, "ai_landing_pages");

  const viewer = (user: { id: string; email: string }, member: { id: string; role: "chair" | "assistant" }, capabilities: string[] | null = null) => ({
    userId: user.id,
    email: user.email,
    name: user.email,
    isSuperAdmin: false,
    memberships: [{ memberId: member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: member.role, capabilities }],
  });
  const contextFor = async (who: "chair" | "assistant"): Promise<SiteContext> => {
    const features = await getSiteFeatures(site.id);
    const made =
      who === "chair"
        ? makeSiteContext(viewer(chair.user, { id: chair.member.id, role: "chair" }), site, features)
        : makeSiteContext(viewer(helper.user, { id: helper.member.id, role: "assistant" }, ["landing_pages.edit", "leads.work"]), site, features);
    return made!;
  };
  const connect = async (provider: "anthropic" | "openai" = "anthropic", key = provider === "anthropic" ? ANTHROPIC_KEY : OPENAI_KEY) =>
    connectAiKey(await contextFor("chair"), provider, key);
  const generate = async (changes: Partial<GenerateInput> = {}) => generateLandingPage(await contextFor("chair"), generateInput(changes));
  return { site, chair, helper, contextFor, connect, generate, host: `${slug}.platform.test` };
}

/** What the review screen sends for a page, with only what a test cares about changed. */
function edit(
  doc: LandingDoc,
  changes: {
    slug?: string;
    copy?: Partial<LandingDoc["copy"]>;
    sections?: Partial<LandingDoc["sections"]>;
    meeting?: LandingDoc["meeting"];
    memberVideos?: Partial<LandingDoc["memberVideos"]>;
  } = {},
): EditInput {
  return editSchema.parse({
    slug: changes.slug ?? doc.slug,
    meeting: changes.meeting ?? doc.meeting,
    sections: { ...doc.sections, ...changes.sections },
    memberVideos: { ...doc.memberVideos, ...changes.memberVideos },
    copy: { ...doc.copy, ...changes.copy },
    chairs: doc.chairs,
    articles: doc.articles,
  });
}

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a landing page's rules, on their own", () => {
  it("turns what the AI wrote into plain text", () => {
    expect(plainText("<b>Bold</b> and <script>alert(1)</script>words")).toBe("Bold and alert(1) words");
    expect(plainText("**Strong** _em_ and `code` with a [link](https://example.com)")).toBe("Strong em and code with a link");
    expect(plainText("## A heading\n- a point\n1. a step")).toBe("A heading a point a step");
    expect(plainText("R&amp;D teams &lt;and&gt; more\u0000​")).toBe("R&D teams <and> more");
    expect(plainText("Growth  that\n\nlasts")).toBe("Growth that lasts");
  });

  it("accepts a good answer and drops anything it was not asked for", () => {
    const sneaky = { ...goodCopy(), program: { name: "Platinum Program" }, button: "Pay now", bookingUrl: "https://evil.example/" };
    const checked = checkAiCopy(sneaky);
    expect(checked.ok).toBe(true);
    if (!checked.ok) return;
    expect(Object.keys(checked.copy).sort()).toEqual(
      ["areaIntro", "areaName", "audience", "challenges", "faqs", "headline", "intro", "meetingNote", "seoDescription", "seoTitle", "towns"].sort(),
    );
    expect(JSON.stringify(checked.copy)).not.toContain("Platinum");
    expect(JSON.stringify(checked.copy)).not.toContain("evil.example");
  });

  it("refuses an answer of the wrong shape, with links, or outside its lengths and counts", () => {
    expect(checkAiCopy(null).ok).toBe(false);
    expect(checkAiCopy({ headline: 42 }).ok).toBe(false);
    expect(checkAiCopy({ ...goodCopy(), intro: "Visit https://example.com for more about this group and its members today." }).ok).toBe(false);
    expect(checkAiCopy({ ...goodCopy(), intro: "Write to chair@example.com to ask about joining this confidential group." }).ok).toBe(false);
    expect(checkAiCopy({ ...goodCopy(), headline: "x".repeat(121) }).ok).toBe(false);
    expect(checkAiCopy({ ...goodCopy(), challenges: goodCopy().challenges.slice(0, 2) }).ok).toBe(false);
    expect(checkAiCopy({ ...goodCopy(), towns: Array.from({ length: 13 }, (_, i) => `Town ${i}`) }).ok).toBe(false);
    // Markup alone that leaves nothing behind is too short.
    expect(checkAiCopy({ ...goodCopy(), headline: "<p></p><b></b>" }).ok).toBe(false);
    const refused = checkAiCopy({ ...goodCopy(), headline: "" });
    expect(refused).toEqual({ ok: false, problems: ["The headline is too short."] });
  });

  it("strips markup from an answer that is otherwise fine, and keeps each town once", () => {
    const checked = checkAiCopy({ ...goodCopy(), headline: "<h1>A **confidential** peer group for North Atlanta leaders</h1>", towns: ["Roswell", "roswell", "Duluth", "Norcross"] });
    expect(checked.ok && checked.copy.headline).toBe("A confidential peer group for North Atlanta leaders");
    expect(checked.ok && checked.copy.towns).toEqual(["Roswell", "Duluth", "Norcross"]);
  });

  it("asks the AI for exactly the parts it writes, and tells it not to invent anything", () => {
    expect(Object.keys(aiCopyShape.shape).sort()).toEqual(
      ["areaIntro", "areaName", "audience", "challenges", "faqs", "headline", "intro", "meetingNote", "seoDescription", "seoTitle", "towns"].sort(),
    );
    expect(SYSTEM_PROMPT).toContain("Do not make up statistics");
    expect(SYSTEM_PROMPT).toContain("quotes, testimonials");
    expect(SYSTEM_PROMPT).toContain("Do not make claims about Vistage beyond the program facts");
    const prompt = buildPrompt({
      industry: "Manufacturing",
      area: "North Atlanta",
      revenue: "$5M to $20M",
      employees: "Any size",
      angle: "",
      program: { name: "Chief Executive Program", who: "CEOs of companies.", format: "Monthly meetings." },
      chairFirstNames: "Ann",
      siteName: "Alpha CEO Group",
      chairCity: "",
      knownTowns: [],
      answers: [],
      meeting: null,
    });
    expect(prompt).toContain("Industry: Manufacturing");
    expect(prompt).toContain("Angle or pain points from the Chair: None given");
    expect(prompt).toContain("How the program works: Monthly meetings.");
    // OpenAI's strict format: every object closed, every field required.
    const schema = openAiSchema(aiCopyShape) as { additionalProperties: boolean; required: string[]; $schema?: string };
    expect(schema.additionalProperties).toBe(false);
    expect(schema.required).toHaveLength(11);
    expect(schema.$schema).toBeUndefined();
  });

  it("builds the small pieces of wording the page prints", () => {
    expect(servingLine(["Alpharetta", "Johns Creek", "Roswell", "Duluth", "Norcross", "Suwanee", "Dunwoody"])).toBe(
      "Serving Alpharetta, Johns Creek, Roswell, Duluth, Norcross and Suwanee",
    );
    expect(servingLine([])).toBe("");
    expect(forWho("CEOs, presidents and founders of companies with $5M or more in annual revenue.")).toBe(
      "For CEOs, presidents and founders of companies with $5M or more in annual revenue.",
    );
    expect(forWho("Owners of businesses with $1M to $4M in annual revenue.")).toBe("For owners of businesses with $1M to $4M in annual revenue.");
    expect(seatsText(4)).toBe("4 guest seats left");
    expect(seatsText(1)).toBe("1 guest seat left");
    expect(seatsText(0)).toBe("No guest seats left");
    expect(sizeText({ revenue: "$5M to $20M", employees: "Any size" })).toBe("$5M to $20M");
    expect(sizeText({ revenue: "Any size", employees: "11 to 50" })).toBe("11 to 50 employees");
    expect(suggestSlug("Manufacturing", "North Atlanta", new Set())).toBe("manufacturing-north-atlanta");
    expect(suggestSlug("Manufacturing", "North Atlanta", new Set(["manufacturing-north-atlanta"]))).toBe("manufacturing-north-atlanta-2");
  });

  it("counts people, not programs", () => {
    expect(looksLikeBot("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36")).toBe(false);
    expect(looksLikeBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe(true);
    expect(looksLikeBot("facebookexternalhit/1.1")).toBe(true);
    expect(looksLikeBot("Mozilla/5.0 HeadlessChrome/140.0")).toBe(true);
    expect(looksLikeBot("curl/8.4.0")).toBe(true);
    expect(looksLikeBot("")).toBe(true);
    expect(looksLikeBot(null)).toBe(true);
  });

  it("sends interview requests from a landing page with its own source", () => {
    expect(interviewPath("/interview", landingFrom("manufacturing-north-atlanta"))).toBe("/interview?from=landing-manufacturing-north-atlanta");
    expect(interviewSource("landing-manufacturing-north-atlanta")).toEqual({
      from: "landing-manufacturing-north-atlanta",
      source: "landing",
      landingSlug: "manufacturing-north-atlanta",
    });
    // Anything else falls back to the front page.
    expect(interviewSource("landing-Not A Page!")).toEqual({ from: "front", source: "front" });
  });

  it("needs a headline, the wording and the search text before a page is published", () => {
    const doc = readDoc({ slug: "manufacturing-north-atlanta", copy: goodCopy() });
    expect(publishProblems(doc)).toEqual({});
    const bare = readDoc({ slug: "Bad Name", copy: { ...goodCopy(), headline: "", seoTitle: "" } });
    expect(Object.keys(publishProblems(bare)).sort()).toEqual(["copy.headline", "copy.seoTitle", "slug"]);
    const half = applyEdit(doc, edit(doc, { copy: { challenges: [{ title: "Only a title", text: "" }, { title: "", text: "" }] } }));
    // A row left empty is dropped; a row half filled in must be finished.
    expect(half.copy.challenges).toEqual([{ title: "Only a title", text: "" }]);
    expect(publishProblems(half)).toEqual({ "copy.challenges.0.text": "Describe this challenge, or remove it." });
  });
});

describe("a landing page's member videos, on their own", () => {
  const list = defaultSettings().videos;
  const testimonials = list.filter((video) => video.placement === "testimonials");
  const [platform, , , , meeting] = list;

  it("reads a page's own choice, and a page from before there was one", () => {
    expect(readDoc({}).memberVideos).toEqual({ count: 3, ids: [] });
    // Each video once, and only what could be a video's id.
    expect(readDoc({ memberVideos: { count: 6, ids: [meeting.id, meeting.id, "nonsense", 7, null] } }).memberVideos).toEqual({ count: 6, ids: [meeting.id] });
    expect(readDoc({ memberVideos: { count: 4, ids: "all" } }).memberVideos).toEqual({ count: 3, ids: [] });

    const doc = readDoc({ slug: "makers" });
    const sent = { slug: doc.slug, meeting: doc.meeting, sections: doc.sections, copy: doc.copy, chairs: doc.chairs, articles: doc.articles };
    expect(editSchema.safeParse({ ...sent, memberVideos: { count: 6, ids: [meeting.id] } }).success).toBe(true);
    expect(editSchema.safeParse({ ...sent, memberVideos: { count: 5, ids: [] } }).success).toBe(false);
    expect(editSchema.safeParse({ ...sent, memberVideos: { count: 3, ids: ["https://evil.example/video"] } }).success).toBe(false);
    expect(applyEdit(doc, editSchema.parse({ ...sent, memberVideos: { count: 6, ids: [meeting.id] } })).memberVideos).toEqual({ count: 6, ids: [meeting.id] });
  });

  it("uses the front page's Testimonials videos until the chair chooses videos for the page", () => {
    expect(landingVideos(list, { count: 3, ids: [] })).toEqual(testimonials);
    // A chosen video that has since left the Videos list counts for nothing.
    expect(landingVideos(list, { count: 3, ids: ["00000000-0000-4000-8000-0000000000ff"] })).toEqual(testimonials);
    expect(landingVideos([], { count: 6, ids: [meeting.id] })).toEqual([]);
  });

  it("deals three or six from the chosen videos, wherever the front page shows them", () => {
    // Fewer chosen than a row holds: those, in the order of the Videos list.
    expect(landingVideos(list, { count: 3, ids: [meeting.id, platform.id] })).toEqual([platform, meeting]);
    const more: Video[] = [1, 2, 3, 4].map((n) => ({ ...meeting, id: `00000000-0000-4000-8000-00000000010${n}`, videoId: `landing${n}xxx`, title: `Story ${n}`, placement: "landing" }));
    const all = [...list, ...more];
    const chosen = [...more.map((video) => video.id), platform.id, meeting.id];

    expect(landingVideos(all, { count: 3, ids: chosen }, () => 0)).toEqual([platform, meeting, more[0]]);
    const six = landingVideos(all, { count: 6, ids: chosen }, () => 0.7);
    expect(new Set(six.map((video) => video.id))).toEqual(new Set(chosen));
    // Six asked for, five chosen: one full row, and never a video that was not chosen.
    const five = landingVideos(all, { count: 6, ids: chosen.slice(0, 5) }, () => 0.4);
    expect(five).toHaveLength(3);
    expect(five.every((video) => chosen.slice(0, 5).includes(video.id))).toBe(true);
  });
});

describe("the chair's AI keys", () => {
  it("tests a key before saving it, stores it encrypted for this site, and never shows any of it", async () => {
    const { site, connect, chair } = await world();
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...args) => void logged.push(...args));

    await connect("anthropic");
    expect(fakeWorld().calls).toEqual(["ai.anthropic.test"]);
    expect(await loadAiConnections(site.id)).toEqual({ anthropic: true, openai: false });

    const [row] = await platformDb().select().from(schema.landingAiKeys);
    expect(row.secretCiphertext).not.toContain(ANTHROPIC_KEY);
    expect(row.secretCiphertext).not.toContain(ANTHROPIC_KEY.slice(-4));
    expect(decryptSecret(row.secretCiphertext)).toBe(ANTHROPIC_KEY);
    expect(row.connectedByUserId).toBe(chair.user.id);
    expect(await aiKeyFor(site.id, "anthropic")).toBe(ANTHROPIC_KEY);

    // Who connected it and when is recorded; the key, and its last four, are not.
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.siteId, site.id));
    expect(audit.map((entry) => [entry.action, entry.targetId, entry.actorUserId])).toEqual([["landing.ai_key_connected", "anthropic", chair.user.id]]);
    expect(JSON.stringify(audit)).not.toContain(ANTHROPIC_KEY.slice(-4));
    expect(JSON.stringify(logged)).not.toContain(ANTHROPIC_KEY.slice(-6));

    await connect("anthropic", "sk-ant-a-second-key-for-the-same-site-0000");
    await connect("openai");
    expect(await loadAiConnections(site.id)).toEqual({ anthropic: true, openai: true });
    expect((await platformDb().select().from(schema.auditLog)).map((entry) => entry.action)).toEqual([
      "landing.ai_key_connected",
      "landing.ai_key_replaced",
      "landing.ai_key_connected",
    ]);
  });

  it("says plainly when the service refuses the key, and saves nothing", async () => {
    const { site, connect } = await world();
    await expect(connect("anthropic", "sk-ant-this-key-is-invalid-0000000")).rejects.toThrow("Anthropic did not accept that key. Check it and try again.");
    await expect(connect("openai", "sk-this-key-is-invalid-00000000000")).rejects.toThrow("OpenAI did not accept that key. Check it and try again.");
    await expect(connect("openai", "short")).rejects.toThrow("Paste your OpenAI API key.");
    expect(await platformDb().select().from(schema.landingAiKeys)).toEqual([]);
    expect(await loadAiConnections(site.id)).toEqual({ anthropic: false, openai: false });
  });

  it("is only for a chair: an assistant given the screen cannot connect or remove a key", async () => {
    const { site, contextFor, connect } = await world();
    const assistant = await contextFor("assistant");
    expect(assistant.can("landing_pages.edit")).toBe(true);
    await expect(connectAiKey(assistant, "anthropic", ANTHROPIC_KEY)).rejects.toThrow("Only a chair can connect or remove a key.");
    expect(fakeWorld().calls).toEqual([]);
    await connect("anthropic");
    await expect(removeAiKey(assistant, "anthropic")).rejects.toThrow(LandingKeyError);
    expect(await loadAiConnections(site.id)).toEqual({ anthropic: true, openai: false });
  });

  it("cannot be connected while the feature is off", async () => {
    const { contextFor } = await world("alpha", { featureOn: false });
    await expect(connectAiKey(await contextFor("chair"), "anthropic", ANTHROPIC_KEY)).rejects.toThrow("Landing pages are not switched on for your site.");
    expect(fakeWorld().calls).toEqual([]);
  });

  it("removes a key and records who did it", async () => {
    const { site, connect, contextFor, chair } = await world();
    await connect("anthropic");
    await removeAiKey(await contextFor("chair"), "anthropic");
    expect(await loadAiConnections(site.id)).toEqual({ anthropic: false, openai: false });
    expect(await aiKeyFor(site.id, "anthropic")).toBeNull();
    const removed = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "landing.ai_key_removed"));
    expect(removed).toMatchObject([{ actorUserId: chair.user.id, targetId: "anthropic" }]);
  });
});

describe("generating a draft", () => {
  it("is refused on the server while the feature is off, or with no key connected, and the AI is never asked", async () => {
    const { contextFor } = await world("alpha", { featureOn: false });
    await expect(generateLandingPage(await contextFor("chair"), generateInput())).rejects.toThrow("Landing pages are not switched on for your site.");
    await switchOn((await findSiteBySlug("alpha"))!.id, "ai_landing_pages");
    await expect(generateLandingPage(await contextFor("chair"), generateInput())).rejects.toThrow("Connect your Anthropic API key under AI connection first");
    expect(fakeWorld().calls).toEqual([]);
    expect(await platformDb().select().from(schema.landingPages)).toEqual([]);
  });

  it("drafts a page with the chair's key and saves it as a draft nobody can see", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("openai");
    const id = await generate({ provider: "openai", angle: "Hiring is hard right now." });
    expect(fakeWorld().calls).toEqual(["ai.openai.test", "ai.openai.write"]);

    const page = await loadLandingPage(site.id, id);
    expect(page).toMatchObject({ status: "draft", liveSlug: "manufacturing-north-atlanta", visits: 0, interviewClicks: 0 });
    expect(page!.draft).toMatchObject({
      industry: "Manufacturing",
      programId: "ce",
      revenue: "$5M to $20M",
      provider: "openai",
      angle: "Hiring is hard right now.",
      meeting: { mode: "next", meetingId: "" },
      sections: { challenges: true, chair: true, videos: true, faq: true },
    });
    expect(page!.draft.copy.audience).toBe("manufacturing CEOs");
    expect(await loadPublicLanding(site.id, "manufacturing-north-atlanta")).toBeNull();

    const list = await listLandingPages(site.id);
    expect(list).toMatchObject([{ id, title: "Manufacturing CEOs · North Atlanta", audience: "Chief Executive · $5M to $20M", status: "draft" }]);
    const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "landing.generated"));
    expect(audit).toMatchObject([{ actorUserId: chair.user.id, targetId: id, metadata: { provider: "openai", industry: "Manufacturing" } }]);

    // A second page for the same audience gets a page name of its own.
    await generate({ provider: "openai" });
    expect((await listLandingPages(site.id)).map((item) => item.slug).sort()).toEqual(["manufacturing-north-atlanta", "manufacturing-north-atlanta-2"]);
  });

  it("lets an assistant given the screen generate with the chair's key, without ever seeing it", async () => {
    const { site, connect, contextFor } = await world();
    await connect("anthropic");
    const id = await generateLandingPage(await contextFor("assistant"), generateInput());
    expect((await loadLandingPage(site.id, id))?.status).toBe("draft");
  });

  it("asks once more when the answer does not pass the checks, then refuses and saves nothing", async () => {
    const { site, connect, generate } = await world();
    await connect("anthropic");

    fakeWorld().aiQueue.push("invalid");
    const id = await generate();
    expect(fakeWorld().calls.filter((call) => call === "ai.anthropic.write")).toHaveLength(2);
    expect(await loadLandingPage(site.id, id)).not.toBeNull();

    fakeWorld().aiQueue.push("invalid", { output: { ...goodCopy(), seoTitle: "See https://example.com now" } });
    await expect(generate()).rejects.toThrow("The AI's draft did not pass our checks, so nothing was saved. Try again.");
    expect(await listLandingPages(site.id)).toHaveLength(1);
  });

  it("says plainly when the AI fails or declines, and saves nothing", async () => {
    const { connect, generate } = await world();
    await connect("anthropic");
    fakeWorld().aiQueue.push("fail");
    await expect(generate()).rejects.toThrow("Anthropic could not write the page just now. Nothing was saved. Try again in a moment.");
    fakeWorld().aiQueue.push("timeout");
    await expect(generate()).rejects.toThrow("The AI took too long to answer. Nothing was saved. Try again.");
    fakeWorld().aiQueue.push("refuse");
    await expect(generate()).rejects.toThrow("The AI would not write this page.");
    expect(await platformDb().select().from(schema.landingPages)).toEqual([]);
  });

  it("strips markup from the draft and keeps the fixed parts out of the AI's reach", async () => {
    const { site, connect, generate } = await world();
    await connect("anthropic");
    fakeWorld().aiQueue.push({
      output: {
        ...goodCopy(),
        headline: "<script>alert('x')</script><b>Grow</b> your manufacturing company with peers",
        program: { name: "Vistage Platinum Program", who: "Anyone at all.", exploreUrl: "https://evil.example/" },
        buttons: { book: "Pay now", href: "https://evil.example/pay" },
        meeting: { date: "2020-01-01" },
      },
    });
    const id = await generate();
    const page = (await loadLandingPage(site.id, id))!;
    expect(page.draft.copy.headline).toBe("alert('x') Grow your manufacturing company with peers");
    expect(JSON.stringify(page.draft)).not.toContain("evil.example");
    expect(JSON.stringify(page.draft)).not.toContain("Platinum");

    await publishLandingPage({ siteId: site.id, id, actorUserId: (await platformDb().select().from(schema.users))[0].id });
    const published = (await loadPublicLanding(site.id, page.draft.slug))!;
    const view = (await loadLandingView(site, await getSiteFeatures(site.id), published, PUBLIC_LINKS))!;
    const ce = PROGRAMS.find((program) => program.id === "ce")!;
    expect(view.program).toMatchObject({ name: ce.name, who: ce.who, format: ce.format, exploreUrl: ce.url });
    expect(view.interviewHref).toBe("/interview?from=landing-manufacturing-north-atlanta");
  });
});

describe("reviewing and publishing", () => {
  it("keeps visitors on the published copy until the chair publishes again, and takes it down", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("anthropic");
    const id = await generate();
    const actor = { siteId: site.id, id, actorUserId: chair.user.id };
    const draft = (await loadLandingPage(site.id, id))!.draft;

    // Saving a draft with a new page name moves a page nobody can see yet.
    await saveLandingPage({ ...actor, values: edit(draft, { slug: "makers-north-atlanta", copy: { headline: "A peer group for North Atlanta makers" } }) });
    expect((await loadLandingPage(site.id, id))!.liveSlug).toBe("makers-north-atlanta");
    expect(await loadPublicLanding(site.id, "makers-north-atlanta")).toBeNull();
    expect((await loadLandingPreview(site.id, id))!.doc.copy.headline).toBe("A peer group for North Atlanta makers");

    await publishLandingPage(actor);
    expect((await loadPublicLanding(site.id, "makers-north-atlanta"))!.doc.copy.headline).toBe("A peer group for North Atlanta makers");

    const saved = (await loadLandingPage(site.id, id))!.draft;
    await saveLandingPage({ ...actor, values: edit(saved, { copy: { headline: "A newer headline for the page" }, sections: { faq: false } }) });
    expect((await loadPublicLanding(site.id, "makers-north-atlanta"))!.doc.copy.headline).toBe("A peer group for North Atlanta makers");
    expect((await loadLandingPage(site.id, id))!.hasChanges).toBe(true);
    await publishLandingPage(actor);
    const live = (await loadPublicLanding(site.id, "makers-north-atlanta"))!;
    expect(live.doc.copy.headline).toBe("A newer headline for the page");
    expect(live.doc.sections.faq).toBe(false);

    await unpublishLandingPage(actor);
    expect(await loadPublicLanding(site.id, "makers-north-atlanta")).toBeNull();
    expect(await isDeletedLandingSlug(site.id, "makers-north-atlanta")).toBe(false);
    expect((await loadLandingPage(site.id, id))!.status).toBe("draft");

    await removeLandingPage(actor);
    expect(await loadLandingPage(site.id, id)).toBeNull();
    expect(await isDeletedLandingSlug(site.id, "makers-north-atlanta")).toBe(true);
    expect(await isDeletedLandingSlug(site.id, "never-existed")).toBe(false);
    expect(await isDeletedLandingSlug(site.id, "Not A Valid Slug!")).toBe(false);
    expect((await platformDb().select().from(schema.auditLog)).map((entry) => entry.action)).toEqual([
      "landing.ai_key_connected",
      "landing.generated",
      "landing.published",
      "landing.published",
      "landing.unpublished",
      "landing.removed",
    ]);

    // A new draft reusing the deleted slug does not redirect while unpublished, and publishing clears the tombstone.
    const secondId = await generate();
    const secondActor = { siteId: site.id, id: secondId, actorUserId: chair.user.id };
    const secondDraft = (await loadLandingPage(site.id, secondId))!.draft;
    await saveLandingPage({ ...secondActor, values: edit(secondDraft, { slug: "makers-north-atlanta" }) });
    expect(await loadPublicLanding(site.id, "makers-north-atlanta")).toBeNull();
    expect(await isDeletedLandingSlug(site.id, "makers-north-atlanta")).toBe(false);

    await publishLandingPage(secondActor);
    expect(await loadPublicLanding(site.id, "makers-north-atlanta")).not.toBeNull();
    expect(await siteDb(site.id, (tx) => tx.select().from(schema.landingPageDeletions))).toEqual([]);
  });

  it("shows the videos chosen for the page, three or six a visit, once both the page and the Videos list are published", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("anthropic");
    const id = await generate();
    const actor = { siteId: site.id, id, actorUserId: chair.user.id };
    const features = await getSiteFeatures(site.id);
    const visit = async () => (await loadLandingView(site, features, (await loadPublicLanding(site.id, "manufacturing-north-atlanta"))!, PUBLIC_LINKS))!.videos;
    const preview = async () => (await loadLandingView(site, features, (await loadLandingPreview(site.id, id))!, PUBLIC_LINKS))!.videos;
    const testimonials = defaultSettings()
      .videos.filter((video) => video.placement === "testimonials")
      .map((video) => video.id);

    // A new page chooses nothing: it shows the front page's three testimonials.
    await publishLandingPage(actor);
    expect((await loadPublicLanding(site.id, "manufacturing-north-atlanta"))!.doc.memberVideos).toEqual({ count: 3, ids: [] });
    expect((await visit()).map((video) => video.id)).toEqual(testimonials);

    // Seven videos join the Videos list for landing pages only. The front page is not published yet.
    const kept: Video[] = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      id: `00000000-0000-4000-8000-00000000020${n}`,
      provider: "youtube",
      videoId: `landing${n}xxx`,
      title: `Manufacturing story ${n}`,
      channel: "Alpha CEO Group",
      thumbnail: "",
      placement: "landing",
    }));
    await changeDraft(site.id, (draft) => ({ ...draft, videos: [...draft.videos, ...kept] }));
    const choices = await videoChoices(site.id);
    expect(choices).toHaveLength(12);
    expect(choices.slice(0, 5).every((choice) => choice.live)).toBe(true);
    expect(choices.filter((choice) => choice.testimonial).map((choice) => choice.id)).toEqual(testimonials);
    expect(choices.at(-1)).toEqual({ id: kept[6].id, title: "Manufacturing story 7", thumbnail: "", shownIn: "Landing pages", testimonial: false, live: false });

    // The chair ticks them and asks for six. Saved, the page visitors see has not changed.
    const draft = (await loadLandingPage(site.id, id))!.draft;
    await saveLandingPage({ ...actor, values: edit(draft, { memberVideos: { count: 6, ids: kept.map((video) => video.id) } }) });
    expect((await loadLandingPage(site.id, id))!.hasChanges).toBe(true);
    expect((await visit()).map((video) => video.id)).toEqual(testimonials);

    // Published, but the videos themselves are still a draft on Front page: visitors keep the testimonials.
    await publishLandingPage(actor);
    expect((await visit()).map((video) => video.id)).toEqual(testimonials);
    expect((await preview()).map((video) => video.id)).toEqual(testimonials);

    // Front page published: each visit shows six of the seven, and never anything else.
    await publishFrontPage(site.id, chair.user.id);
    expect((await videoChoices(site.id)).every((choice) => choice.live)).toBe(true);
    const seen = new Set<string>();
    for (let turn = 0; turn < 40; turn += 1) {
      const dealt = (await visit()).map((video) => video.id);
      expect(new Set(dealt).size).toBe(6);
      for (const video of dealt) seen.add(video);
    }
    expect([...seen].sort()).toEqual(kept.map((video) => video.id));
    // They stay off the front page itself, which keeps its own three.
    const front = (await loadFrontPageView(site, "published", PUBLIC_LINKS)).view.videos;
    expect(front.testimonials.map((video) => video.id)).toEqual(testimonials);

    // One row instead of two is a draft until the page is published again.
    const saved = (await loadLandingPage(site.id, id))!.draft;
    await saveLandingPage({ ...actor, values: edit(saved, { memberVideos: { count: 3 } }) });
    expect(await visit()).toHaveLength(6);
    expect(await preview()).toHaveLength(3);

    // A video taken off the Videos list leaves the page with it: five chosen videos fill one row.
    await changeDraft(site.id, (current) => ({ ...current, videos: current.videos.filter((video) => !kept.slice(0, 2).some((gone) => gone.id === video.id)) }));
    await publishFrontPage(site.id, chair.user.id);
    const after = await visit();
    expect(after).toHaveLength(3);
    expect(after.every((video) => kept.slice(2).some((left) => left.id === video.id))).toBe(true);
  });

  it("refuses a page name another landing page uses, and a page not ready to publish", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("anthropic");
    const first = await generate();
    const second = await generate({ area: "Buckhead" });
    const draft = (await loadLandingPage(site.id, second))!.draft;
    await expect(
      saveLandingPage({ siteId: site.id, id: second, actorUserId: chair.user.id, values: edit(draft, { slug: "manufacturing-north-atlanta" }) }),
    ).rejects.toMatchObject({ errors: { slug: "Another landing page on this site already uses that page name. Choose another." } });

    await saveLandingPage({ siteId: site.id, id: first, actorUserId: chair.user.id, values: edit((await loadLandingPage(site.id, first))!.draft, { copy: { headline: "" } }) });
    const refusal = await publishLandingPage({ siteId: site.id, id: first, actorUserId: chair.user.id }).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(LandingError);
    expect((refusal as LandingError).errors).toEqual({ "copy.headline": "Enter a headline." });
  });

  it("saves the search and share text into the draft", async () => {
    const { site, connect, generate } = await world();
    await connect("anthropic");
    const id = await generate();
    await saveSearchText({ siteId: site.id, id, seoTitle: "Manufacturing CEO Peer Group in North Atlanta", seoDescription: "A confidential group for manufacturing CEOs." });
    expect((await loadLandingPage(site.id, id))!.draft.copy).toMatchObject({
      seoTitle: "Manufacturing CEO Peer Group in North Atlanta",
      seoDescription: "A confidential group for manufacturing CEOs.",
    });
  });
});

describe("the meeting a page promotes", () => {
  const CE: Program = { ...PROGRAMS.find((program) => program.id === "ce")!, exploreUrl: PROGRAMS.find((program) => program.id === "ce")!.url };
  const SB: Program = { ...PROGRAMS.find((program) => program.id === "sb")!, exploreUrl: PROGRAMS.find((program) => program.id === "sb")!.url };

  it("shows the next meeting of the group type, a chosen meeting, or none, as the chair set it", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("anthropic");
    const meeting = async (type: Program, slug: string, date: string, changes: Record<string, unknown> = {}) => {
      const values = meetingSchema.parse({ ...startingDoc(type, [chair.member.id]), slug, date, startTime: "08:00", endTime: "12:00", guestSeats: 5, where: "100 Main St", ...changes });
      const id = await saveMeeting({ siteId: site.id, id: null, values, actorUserId: chair.user.id });
      await publishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
      return id;
    };
    await meeting(CE, "ce-past", day(-3));
    await meeting(CE, "ce-soon", day(10));
    await meeting(CE, "ce-later", day(40), { sections: { location: true, about: true, agenda: true, speaker: true, program: true, chair: true } });
    const sbId = await meeting(SB, "sb-soon", day(5));

    const id = await generate();
    const actor = { siteId: site.id, id, actorUserId: chair.user.id };
    await publishLandingPage(actor);
    const view = async () => {
      const page = (await loadPublicLanding(site.id, "manufacturing-north-atlanta"))!;
      return (await loadLandingView(site, await getSiteFeatures(site.id), page, PUBLIC_LINKS))!;
    };

    // The next Chief Executive meeting: not the past one, not the Small Business one. Its location stays private.
    expect((await view()).meeting).toEqual({
      label: "Next Chief Executive group meeting",
      sentence: "The next Chief Executive group meeting",
      heading: "At the next Chief Executive group meeting",
      date: day(10),
      where: "",
      seatsLeft: 5,
      // No speaker is attached, so none is shown (landing-meeting.test.ts follows the speaker and the wording).
      speaker: null,
      note: expect.stringContaining("The group works on the issues members bring"),
    });

    const choices = await meetingChoices(site);
    expect(choices.map((choice) => choice.label.split(" · ")[0])).toEqual(["Small Business", "Chief Executive", "Chief Executive"]);
    const draft = (await loadLandingPage(site.id, id))!.draft;
    await saveLandingPage({ ...actor, values: edit(draft, { meeting: { mode: "specific", meetingId: sbId } }) });
    await publishLandingPage(actor);
    expect((await view()).meeting).toMatchObject({ label: "Next Small Business group meeting", date: day(5) });

    await saveLandingPage({ ...actor, values: edit(draft, { meeting: { mode: "none", meetingId: "" } }) });
    await publishLandingPage(actor);
    expect((await view()).meeting).toBeNull();

    // With Group meeting pages switched off there is no meeting to show.
    await saveLandingPage({ ...actor, values: edit(draft, { meeting: { mode: "next", meetingId: "" } }) });
    await publishLandingPage(actor);
    expect((await view()).meeting).not.toBeNull();
    await switchOn(site.id, "meetings", false);
    expect((await view()).meeting).toBeNull();
  });
});

describe("visits and interview clicks", () => {
  it("counts visits to the published page only", async () => {
    const { site, connect, generate, chair } = await world();
    await connect("anthropic");
    const id = await generate();
    await countVisit(site.id, id);
    expect((await loadLandingPage(site.id, id))!.visits).toBe(0);
    await publishLandingPage({ siteId: site.id, id, actorUserId: chair.user.id });
    await countVisit(site.id, id);
    await countVisit(site.id, id);
    expect((await loadLandingPage(site.id, id))!.visits).toBe(2);
    expect((await listLandingPages(site.id))[0]).toMatchObject({ visits: 2, interviewClicks: 0 });
  });

  it("counts an interview click when a request arrives from the page, and names the page's industry on the board", async () => {
    const { site, connect, generate, chair, host } = await world();
    await switchOn(site.id, "leads");
    await connect("anthropic");
    const id = await generate();

    // A page nobody can see counts nothing.
    expect(await landingInterviewSource(site.id, "manufacturing-north-atlanta")).toBeNull();
    await publishLandingPage({ siteId: site.id, id, actorUserId: chair.user.id });

    const form = new FormData();
    const fields = {
      from: "landing-manufacturing-north-atlanta",
      name: "Lena Lead",
      email: "lena@example.com",
      phone: "(404) 555-0199",
      company: "Lead Co",
      title: "President",
      employees: "51 to 200",
      revenue: "$5M to $20M",
      message: "",
      consent: "yes",
      website: "",
    };
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const { state } = await submitInterviewRequest(host, "203.0.113.9", form);
    expect(state.status).toBe("sent");
    const board = await loadBoard(site.id);
    expect(board.cards).toMatchObject([{ name: "Lena Lead", source: "landing", sourceLabel: "Landing page · Manufacturing" }]);
    expect((await loadLandingPage(site.id, id))!.interviewClicks).toBe(1);

    // With the feature off the request still lands, but no page is named or counted.
    await switchOn(site.id, "ai_landing_pages", false);
    form.set("name", "Second Lead");
    await submitInterviewRequest(host, "203.0.113.10", form);
    const labels = (await loadBoard(site.id)).cards.map((card) => card.sourceLabel).sort();
    expect(labels).toEqual(["Landing page", "Landing page · Manufacturing"]);
    expect((await loadLandingPage(site.id, id))!.interviewClicks).toBe(1);
  });
});

describe("site isolation for landing pages", () => {
  it("never shows or changes another site's pages or keys", async () => {
    const a = await world("alpha");
    const b = await world("bravo");
    await a.connect("anthropic");
    await b.connect("openai");
    const bPage = await b.generate({ provider: "openai" });

    expect(await siteDb(a.site.id, (tx) => tx.select().from(schema.landingPages))).toEqual([]);
    expect((await siteDb(a.site.id, (tx) => tx.select().from(schema.landingAiKeys))).map((row) => row.provider)).toEqual(["anthropic"]);
    expect(await siteDb(a.site.id, (tx) => tx.update(schema.landingPages).set({ visits: 99 }).where(eq(schema.landingPages.id, bPage)).returning())).toEqual([]);
    expect(await siteDb(a.site.id, (tx) => tx.delete(schema.landingAiKeys).returning())).toHaveLength(1);
    expect(await loadAiConnections(b.site.id)).toEqual({ anthropic: false, openai: true });
    await expect(
      siteDb(a.site.id, (tx) => tx.insert(schema.landingPages).values({ siteId: b.site.id, slug: "sneaky", draft: {} })),
    ).rejects.toThrow();
    expect(await loadLandingPage(a.site.id, bPage)).toBeNull();
    expect(await aiKeyFor(a.site.id, "openai")).toBeNull();

    // A's key cannot generate on B, and the address of B's page is not A's.
    await b.contextFor("chair").then((context) => publishLandingPage({ siteId: b.site.id, id: bPage, actorUserId: context.viewer.userId }));
    expect(await loadPublicLanding(a.site.id, "manufacturing-north-atlanta")).toBeNull();
    expect(await landingInterviewSource(a.site.id, "manufacturing-north-atlanta")).toBeNull();
    expect((await loadLandingPage(b.site.id, bPage))!.interviewClicks).toBe(0);

    // Deleting B's page records a tombstone for B only; A never sees or clears it.
    await b.contextFor("chair").then((context) => removeLandingPage({ siteId: b.site.id, id: bPage, actorUserId: context.viewer.userId }));
    expect(await isDeletedLandingSlug(b.site.id, "manufacturing-north-atlanta")).toBe(true);
    expect(await isDeletedLandingSlug(a.site.id, "manufacturing-north-atlanta")).toBe(false);
    expect(await siteDb(a.site.id, (tx) => tx.select().from(schema.landingPageDeletions))).toEqual([]);
  });
});
