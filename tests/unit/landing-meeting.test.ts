import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { robotsText, sitemapEntries, sitemapXml } from "@/features/front-page/sitemap";
import { PUBLIC_LINKS, previewLinks } from "@/features/front-page/view";
import { connectAiKey } from "@/features/landing-pages/keys";
import { loadPromotedChoices } from "@/features/landing-pages/meeting";
import { buildNotePrompt, buildPrompt, buildQuestionsPrompt, NOTE_SYSTEM_PROMPT, QUESTIONS_SYSTEM_PROMPT, standInCopy, standInQuestions, SYSTEM_PROMPT, type PromptFacts } from "@/features/landing-pages/prompt";
import {
  aiCopyShape,
  aiNoteShape,
  aiQuestionsShape,
  checkAiCopy,
  checkAiNote,
  checkAiQuestions,
  editSchema,
  generateSchema,
  noteForAfterEdit,
  noteIsCurrent,
  readDoc,
  SECTIONS,
  speakerKey,
  type EditInput,
  type GenerateInput,
  type LandingDoc,
} from "@/features/landing-pages/rules";
import {
  draftMeetingNote,
  generateLandingPage,
  LandingError,
  loadLandingPage,
  loadLandingPreview,
  loadPublicLanding,
  pagesWithOldMeetingWording,
  promotedFor,
  proposeQuestions,
  publishLandingPage,
  saveLandingPage,
  unpublishLandingPage,
} from "@/features/landing-pages/store";
import { landingStructuredData, structuredDataText } from "@/features/landing-pages/structured-data";
import { loadLandingView } from "@/features/landing-pages/view";
import { meetingSchema, startingDoc, type Program } from "@/features/meetings/rules";
import { publishMeeting, saveMeeting } from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { inputFromDoc, speakerSchema } from "@/features/speakers/rules";
import { attachMeeting, createSpeaker, detachSpeaker, loadSpeaker, publishSpeaker, saveSpeaker, setAttachmentTalk, unpublishSpeaker } from "@/features/speakers/store";
import { todayIn } from "@/features/time/zones";
import { makeSiteContext, type SiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { openAiSchema } from "@/server/services/ai-writers";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

/**
 * A landing page and the meeting it promotes: what the AI is told about
 * the meeting and its speaker, the speaker the page shows (always the one
 * attached now, or none), the meeting wording that drops off when the
 * meeting moves on, the questions asked before drafting, and what the
 * page tells search engines.
 */

const CE: Program = { ...PROGRAMS.find((program) => program.id === "ce")!, exploreUrl: PROGRAMS.find((program) => program.id === "ce")!.url };
const day = (offset: number) => todayIn("America/New_York", new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const SAM = "sam rivera | scaling without chaos";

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

function edit(doc: LandingDoc, changes: { copy?: Partial<LandingDoc["copy"]>; sections?: Partial<LandingDoc["sections"]>; meeting?: LandingDoc["meeting"]; keepNote?: boolean } = {}): EditInput {
  return editSchema.parse({
    slug: doc.slug,
    meeting: changes.meeting ?? doc.meeting,
    sections: { ...doc.sections, ...changes.sections },
    memberVideos: doc.memberVideos,
    copy: { ...doc.copy, ...changes.copy },
    keepNote: changes.keepNote,
    chairs: doc.chairs,
    articles: doc.articles,
  });
}

async function world() {
  await makeSite("alpha");
  const site = (await findSiteBySlug("alpha"))!;
  const chair = await makeMember(site.id, "chair", "chair@alpha.test");
  const helper = await makeMember(site.id, "assistant", "helper@alpha.test", ["leads.work"]);
  for (const feature of ["ai_landing_pages", "meetings", "speakers"]) await switchOn(site.id, feature);
  await siteDb(site.id, (tx) => tx.insert(schema.chairProfiles).values({ siteId: site.id, memberId: chair.member.id, firstName: "Ann", lastName: "Chair", cityState: "Alpharetta, GA" }));
  const userId = chair.user.id;

  const context = async (who: "chair" | "assistant" = "chair"): Promise<SiteContext> => {
    const person = who === "chair" ? chair : helper;
    const viewer = {
      userId: person.user.id,
      email: person.user.email,
      name: person.user.email,
      isSuperAdmin: false,
      memberships: [{ memberId: person.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: who, capabilities: who === "chair" ? null : ["leads.work"] }],
    };
    return makeSiteContext(viewer, site, await getSiteFeatures(site.id))!;
  };
  const features = () => getSiteFeatures(site.id);

  const meeting = async (slug: string, date: string, changes: Record<string, unknown> = {}, id: string | null = null) => {
    const values = meetingSchema.parse({ ...startingDoc(CE, [chair.member.id]), slug, date, startTime: "08:00", endTime: "12:00", guestSeats: 5, where: "100 Main St", ...changes });
    const saved = await saveMeeting({ siteId: site.id, id, values, actorUserId: userId });
    await publishMeeting({ siteId: site.id, id: saved, actorUserId: userId });
    return saved;
  };

  /** A speaker with two talks, saved and published. */
  const speaker = async (name = "Sam Rivera") => {
    const id = await createSpeaker({ siteId: site.id, name, actorUserId: userId });
    const setup = (await loadSpeaker(site, id))!;
    const values = speakerSchema.parse({
      ...inputFromDoc(setup.draft, setup.videoLink),
      role: "Founder, Rivera Growth",
      about: "Sam built two companies.",
      talks: [
        { id: "talkone01", title: "Scaling without chaos", summary: "What to do when growth outruns the team.", about: "", takeaways: [], bestFor: "CEOs" },
        { id: "talktwo02", title: "Hiring your first leaders", summary: "Who to hire first.", about: "", takeaways: [], bestFor: "Owners" },
      ],
    });
    await saveSpeaker({ siteId: site.id, id, values, actorUserId: userId });
    await publishSpeaker({ siteId: site.id, id, actorUserId: userId });
    return id;
  };
  const attach = (speakerId: string, meetingPageId: string, talkId = "talkone01") => attachMeeting({ siteId: site.id, speakerId, meetingPageId, talkId, actorUserId: userId });
  const attachmentId = async () => (await siteDb(site.id, (tx) => tx.select({ id: schema.speakerAttachments.id }).from(schema.speakerAttachments)))[0].id;

  const connect = async () => connectAiKey(await context(), "anthropic", "sk-ant-test-key-for-landing-pages-K9x2");
  const generate = async (changes: Partial<GenerateInput> = {}) => generateLandingPage(await context(), generateInput(changes));
  const draftOf = async (id: string) => (await loadLandingPage(site.id, id))!.draft;
  /** What the review screen's Save does: the edit, tied to the meeting the page promotes with it. */
  const save = async (id: string, values: EditInput) =>
    saveLandingPage({ siteId: site.id, id, values, actorUserId: userId, promotes: await promotedFor(site, await features(), id, values.meeting) });
  const publish = (id: string) => publishLandingPage({ siteId: site.id, id, actorUserId: userId });
  const view = async () => {
    const page = (await loadPublicLanding(site.id, "manufacturing-north-atlanta"))!;
    return (await loadLandingView(site, await features(), page, PUBLIC_LINKS))!;
  };
  const old = async () => pagesWithOldMeetingWording(site, await features());
  return { site, chair, userId, context, features, meeting, speaker, attach, attachmentId, connect, generate, draftOf, save, publish, view, old };
}

const lastAsked = () => fakeWorld().aiAsked.at(-1)!;

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
});

/* ------------------------------------------------------------------ the rules on their own */

describe("the meeting wording's rules, on their own", () => {
  const copy = () => standInCopy({ industry: "Manufacturing", area: "North Atlanta", siteName: "Alpha CEO Group", chairFirstNames: "Ann" });

  it("takes meeting wording as plain text, or none at all, and refuses what does not fit", () => {
    const none = checkAiCopy({ ...copy(), meetingNote: undefined });
    expect(none.ok && none.copy.meetingNote).toBe("");
    const good = checkAiCopy({ ...copy(), meetingNote: "**This month** the group works through pricing, and a guest leaves with one decision made and a next step." });
    expect(good.ok && good.copy.meetingNote).toBe("This month the group works through pricing, and a guest leaves with one decision made and a next step.");
    expect(checkAiCopy({ ...copy(), meetingNote: "Too short to say anything." }).ok).toBe(false);
    expect(checkAiCopy({ ...copy(), meetingNote: "x".repeat(501) }).ok).toBe(false);
    expect(checkAiCopy({ ...copy(), meetingNote: "Register at https://example.com before the day to hold a seat at this month's meeting of the group." }).ok).toBe(false);

    // Asked for on its own, it may not come back empty.
    expect(checkAiNote({ meetingNote: "" })).toEqual({ ok: false });
    expect(checkAiNote({ nothing: true })).toEqual({ ok: false });
    expect(checkAiNote({ meetingNote: "The group works on the issues members bring, one at a time, until each has a next step." })).toEqual({
      ok: true,
      note: "The group works on the issues members bring, one at a time, until each has a next step.",
    });
  });

  it("checks the questions the AI asks: plain, a sensible length, no links, no repeats, three to five", () => {
    const checked = checkAiQuestions({
      questions: [
        "**What** are manufacturers here dealing with now?",
        "what are manufacturers here dealing with now?",
        "Short?",
        "Where should we send people, https://example.com or elsewhere?",
        "What kinds of companies are already in the group?",
        "What will a guest take away from this meeting?",
        "Is there anything the page should not say?",
        "Who should not apply to this group at all?",
        "Does the group meet in the same place each month?",
      ],
    });
    expect(checked).toEqual({
      ok: true,
      questions: [
        "What are manufacturers here dealing with now?",
        "What kinds of companies are already in the group?",
        "What will a guest take away from this meeting?",
        "Is there anything the page should not say?",
        "Who should not apply to this group at all?",
      ],
    });
    expect(checkAiQuestions({ questions: ["What are manufacturers here dealing with now?", "What kinds of companies are in the group?"] })).toEqual({ ok: false });
    expect(checkAiQuestions({ questions: "none" })).toEqual({ ok: false });
    expect(checkAiQuestions(null)).toEqual({ ok: false });
  });

  it("asks each service for a closed shape with every field required", () => {
    expect(Object.keys(aiCopyShape.shape)).toContain("meetingNote");
    for (const shape of [aiQuestionsShape, aiNoteShape]) {
      const made = openAiSchema(shape) as { additionalProperties: boolean; required: string[] };
      expect(made.additionalProperties).toBe(false);
      expect(made.required).toEqual(Object.keys(shape.shape));
    }
  });

  it("reads a page made before these parts existed as it was", () => {
    const stored = { slug: "makers", industry: "Manufacturing", programId: "ce", sections: { challenges: true, chair: false, videos: true, faq: true }, copy: { headline: "A headline" } };
    const doc = readDoc(stored);
    // The new section stays off until its chair switches it on: what visitors see changes only on Publish.
    expect(doc.sections).toEqual({ meeting: false, challenges: true, chair: false, videos: true, faq: true });
    expect(doc.copy.meetingNote).toBe("");
    expect(doc.noteFor).toBeNull();
    expect(doc.answers).toEqual([]);
    expect(SECTIONS.map((section) => section.id)).toEqual(["meeting", "challenges", "chair", "videos", "faq"]);

    const odd = readDoc({ noteFor: { meetingId: "not-an-id", speaker: "x" }, answers: [{ question: " What? ", answer: " This. " }, { question: "Empty?", answer: "" }, "nonsense"] });
    expect(odd.noteFor).toBeNull();
    expect(odd.answers).toEqual([{ question: "What?", answer: "This." }]);
  });

  it("ties wording to a meeting only when the chair rewrote it or chose to keep it", () => {
    const first = { meetingId: "11111111-1111-4111-8111-111111111111", speaker: SAM };
    const second = { meetingId: "22222222-2222-4222-8222-222222222222", speaker: "" };
    const before = readDoc({ copy: { meetingNote: "Old wording." }, noteFor: first });
    const same = readDoc({ ...before, copy: { ...before.copy, headline: "A new headline" } });
    const rewritten = readDoc({ ...before, copy: { ...before.copy, meetingNote: "New wording." } });
    const cleared = readDoc({ ...before, copy: { ...before.copy, meetingNote: "" } });

    // A save of something else never moves old wording to a new meeting.
    expect(noteForAfterEdit(before, same, second, false)).toEqual(first);
    expect(noteForAfterEdit(before, same, second, true)).toEqual(second);
    expect(noteForAfterEdit(before, rewritten, second, false)).toEqual(second);
    // With no meeting to promote there is nothing new to tie it to.
    expect(noteForAfterEdit(before, rewritten, null, true)).toEqual(first);
    expect(noteForAfterEdit(before, cleared, second, true)).toBeNull();

    expect(noteIsCurrent(first, { ...first })).toBe(true);
    expect(noteIsCurrent(first, { ...first, speaker: "" })).toBe(false);
    expect(noteIsCurrent(first, second)).toBe(false);
    expect(noteIsCurrent(null, first)).toBe(false);
    expect(noteIsCurrent(first, null)).toBe(false);
    expect(speakerKey({ name: " Sam  Rivera ", talkTitle: "Scaling without chaos" })).toBe(SAM);
    expect(speakerKey(null)).toBe("");
  });

  it("keeps the answers a chair gave, and drops a question left unanswered", () => {
    const parsed = generateSchema.parse({
      ...generateInput(),
      answers: [
        { question: " What kinds of companies are in the group? ", answer: " Makers of industrial parts. " },
        { question: "Anything the page should not say?", answer: "   " },
      ],
    });
    expect(parsed.answers).toEqual([{ question: "What kinds of companies are in the group?", answer: "Makers of industrial parts." }]);
    const without: Record<string, unknown> = { ...generateInput() };
    delete without.answers;
    expect(generateSchema.parse(without).answers).toEqual([]);
    expect(generateSchema.safeParse({ ...generateInput(), answers: Array.from({ length: 6 }, (_, i) => ({ question: `Question ${i}?`, answer: "Yes." })) }).success).toBe(false);
  });
});

describe("what the AI is told", () => {
  const facts = (changes: Partial<PromptFacts> = {}): PromptFacts => ({
    industry: "Manufacturing",
    area: "North Atlanta",
    revenue: "$5M to $20M",
    employees: "Any size",
    angle: "",
    program: { name: "Chief Executive Program", who: "CEOs of companies.", format: "Monthly meetings." },
    chairFirstNames: "Ann",
    siteName: "Alpha CEO Group",
    chairCity: "Alpharetta, GA",
    knownTowns: ["Alpharetta", "Roswell"],
    answers: [{ question: "What kinds of companies are in the group?", answer: "Makers of industrial parts." }],
    meeting: {
      kind: "Chief Executive group meeting",
      day: "Friday, January 8, 2027",
      attend: "In person",
      agenda: ["Welcome and introductions", "Speaker workshop"],
      speaker: { name: "Sam Rivera", role: "Founder, Rivera Growth", talkTitle: "Scaling without chaos", summary: "What to do when growth outruns the team." },
    },
    ...changes,
  });

  it("gives the meeting, its speaker, where the chair is based and the chair's answers as facts", () => {
    const prompt = buildPrompt(facts());
    for (const line of [
      "Where the Chair is based: Alpharetta, GA",
      "Towns the Chair already lists on other pages: Alpharetta, Roswell",
      "The meeting this page promotes: the next Chief Executive group meeting",
      "How people attend: In person",
      "What is planned, in order: Welcome and introductions; Speaker workshop",
      "Guest speaker: Sam Rivera, Founder, Rivera Growth",
      "The speaker's talk: Scaling without chaos",
      "What the talk covers: What to do when growth outruns the team.",
      "- You asked: What kinds of companies are in the group?",
      "  The Chair answered: Makers of industrial parts.",
      "- meetingNote (60 to 500 characters)",
      "the state's two-letter abbreviation",
    ]) {
      expect(prompt, line).toContain(line);
    }
    for (const rules of [SYSTEM_PROMPT, NOTE_SYSTEM_PROMPT]) {
      expect(rules).toContain("Say nothing about a meeting's date, time, place or number of seats");
      expect(rules).toContain("When no speaker is given, do not mention one.");
      expect(rules).toContain("Do not invent anything.");
    }
  });

  it("says plainly when there is no speaker, and when there is no meeting", () => {
    const noSpeaker = buildPrompt(facts({ meeting: { ...facts().meeting!, speaker: null } }));
    expect(noSpeaker).toContain("Guest speaker: none");
    expect(noSpeaker).not.toContain("Sam Rivera");
    expect(noSpeaker).not.toContain("from the speaker's talk");

    const noMeeting = buildPrompt(facts({ meeting: null, answers: [], knownTowns: [], chairCity: "" }));
    expect(noMeeting).toContain("The meeting this page promotes: none.");
    expect(noMeeting).toContain("- meetingNote: an empty string. This page promotes no meeting.");
    expect(noMeeting).toContain("Where the Chair is based: Not given");
    expect(noMeeting).not.toContain("What the Chair told you");
    expect(noMeeting).not.toContain("Towns the Chair already lists");
  });

  it("asks for questions about the speaker's talk, and for the meeting wording alone", () => {
    expect(QUESTIONS_SYSTEM_PROMPT).toContain("Do not ask for members' names, company names, prices or anything confidential.");
    expect(buildQuestionsPrompt(facts())).toContain("- questions (3 to 5 items): each 10 to 200 characters.");
    expect(standInQuestions(facts()).questions).toContain("What will Sam Rivera's talk give a manufacturing leader?");
    expect(standInQuestions(facts({ meeting: { ...facts().meeting!, speaker: null } })).questions).toContain("What will a manufacturing leader take away from this meeting?");
    expect(standInQuestions(facts({ meeting: null })).questions).toContain("What should a manufacturing leader know before the CEO interview?");

    const note = buildNotePrompt(facts(), "manufacturing CEOs");
    expect(note).toContain("Who the page is for, as the page says it: manufacturing CEOs");
    expect(note).toContain("- meetingNote (60 to 500 characters)");
    expect(note).not.toContain("- headline");
  });
});

/* ------------------------------------------------------------------ with a site, a meeting and a speaker */

describe("a page drafted for a meeting with a speaker", () => {
  it("tells the AI about the meeting and its speaker, never where it is held, and shows the speaker from the speaker page", async () => {
    const w = await world();
    await w.connect();
    const meetingId = await w.meeting("ce-soon", day(10));
    await w.attach(await w.speaker(), meetingId);

    const id = await w.generate({
      answers: [
        { question: "What kinds of companies are already in the group?", answer: "Mostly makers of industrial parts." },
        { question: "Is there anything the page should not say?", answer: "" },
      ],
    });
    const asked = lastAsked();
    expect(asked.schemaName).toBe("landing_page");
    for (const line of [
      "Where the Chair is based: Alpharetta, GA",
      "The meeting this page promotes: the next Chief Executive group meeting",
      "Guest speaker: Sam Rivera, Founder, Rivera Growth",
      "The speaker's talk: Scaling without chaos",
      "What the talk covers: What to do when growth outruns the team.",
      "The Chair answered: Mostly makers of industrial parts.",
    ]) {
      expect(asked.prompt, line).toContain(line);
    }
    // A question left unanswered is not passed on, and the place is never given to the AI.
    expect(asked.prompt).not.toContain("Is there anything the page should not say?");
    expect(asked.prompt).not.toContain("100 Main St");
    // No key, and nothing like one, is in what the stand-in was handed.
    expect(JSON.stringify(fakeWorld().aiAsked)).not.toContain("sk-ant");

    const draft = await w.draftOf(id);
    expect(draft.sections.meeting).toBe(true);
    expect(draft.copy.meetingNote).toContain("Sam Rivera leads a session on Scaling without chaos");
    expect(draft.noteFor).toEqual({ meetingId, speaker: SAM });
    expect(draft.answers).toEqual([{ question: "What kinds of companies are already in the group?", answer: "Mostly makers of industrial parts." }]);

    await w.publish(id);
    const { meeting } = await w.view();
    expect(meeting).toMatchObject({ heading: "At the next Chief Executive group meeting", date: day(10), where: "", note: draft.copy.meetingNote });
    expect(meeting!.speaker).toEqual({
      name: "Sam Rivera",
      role: "Founder, Rivera Growth",
      talkTitle: "Scaling without chaos",
      summary: "What to do when growth outruns the team.",
      photoUrl: null,
      href: "/speakers/sam-rivera",
    });
    expect(await w.old()).toEqual([]);

    // In the preview, shown on the app's own address, the speaker's page is a link to the site itself.
    const preview = (await loadLandingView(w.site, await w.features(), (await loadLandingPreview(w.site.id, id))!, previewLinks("alpha", "https://alpha.platform.test")))!;
    expect(preview.meeting!.speaker!.href).toBe("https://alpha.platform.test/speakers/sam-rivera");
  });

  it("always shows the speaker and talk attached now, and none when there is none", async () => {
    const w = await world();
    await w.connect();
    const meetingId = await w.meeting("ce-soon", day(10));
    const speakerId = await w.speaker();
    await w.attach(speakerId, meetingId);
    const id = await w.generate();
    await w.publish(id);
    const wording = (await w.draftOf(id)).copy.meetingNote;

    // The chair picks the speaker's other talk: the page shows it at once, with no publish.
    await setAttachmentTalk({ siteId: w.site.id, attachmentId: await w.attachmentId(), talkId: "talktwo02" });
    let meeting = (await w.view()).meeting!;
    expect(meeting.speaker).toMatchObject({ name: "Sam Rivera", talkTitle: "Hiring your first leaders", summary: "Who to hire first." });
    // The wording was about the other talk, so it is no longer shown beside this one.
    expect(meeting.note).toBe("");
    expect(await w.old()).toEqual([id]);

    // Saving something else does not bring the old wording back.
    await w.save(id, edit(await w.draftOf(id), { copy: { headline: "A peer group for North Atlanta makers" } }));
    await w.publish(id);
    expect((await w.view()).meeting!.note).toBe("");

    // "Keep this wording": the chair has read it against the meeting as it is now.
    await w.save(id, edit(await w.draftOf(id), { keepNote: true }));
    expect((await w.draftOf(id)).noteFor).toEqual({ meetingId, speaker: "sam rivera | hiring your first leaders" });
    await w.publish(id);
    expect((await w.view()).meeting!.note).toBe(wording);
    expect(await w.old()).toEqual([]);

    // The speaker's page is taken down: no speaker on the landing page, and the wording that named one goes with it.
    await unpublishSpeaker({ siteId: w.site.id, id: speakerId, actorUserId: w.userId });
    meeting = (await w.view()).meeting!;
    expect(meeting.speaker).toBeNull();
    expect(meeting.note).toBe("");
    await publishSpeaker({ siteId: w.site.id, id: speakerId, actorUserId: w.userId });
    expect((await w.view()).meeting!.speaker).not.toBeNull();

    // The meeting page hides its speaker: so does the landing page.
    await w.meeting("ce-soon", day(10), { sections: { location: false, about: true, agenda: true, speaker: false, program: true, chair: true } }, meetingId);
    expect((await w.view()).meeting!.speaker).toBeNull();
    await w.meeting("ce-soon", day(10), {}, meetingId);
    expect((await w.view()).meeting!.speaker).not.toBeNull();

    // Speaker pages switched off: no speaker anywhere.
    await switchOn(w.site.id, "speakers", false);
    expect((await w.view()).meeting!.speaker).toBeNull();
    await switchOn(w.site.id, "speakers");

    // The speaker is taken off the meeting: none is shown.
    await detachSpeaker({ siteId: w.site.id, attachmentId: await w.attachmentId(), actorUserId: w.userId });
    meeting = (await w.view()).meeting!;
    expect(meeting.speaker).toBeNull();
    expect(meeting.note).toBe("");
  });

  it("with the Next meeting section switched off, the card still shows the meeting", async () => {
    const w = await world();
    await w.connect();
    await w.attach(await w.speaker(), await w.meeting("ce-soon", day(10)));
    const id = await w.generate();
    await w.save(id, edit(await w.draftOf(id), { sections: { meeting: false } }));
    await w.publish(id);
    const page = await w.view();
    expect(page.doc.sections.meeting).toBe(false);
    expect(page.meeting).toMatchObject({ label: "Next Chief Executive group meeting", date: day(10) });
    // Wording nobody sees needs no refresh.
    await setAttachmentTalk({ siteId: w.site.id, attachmentId: await w.attachmentId(), talkId: "talktwo02" });
    expect(await w.old()).toEqual([]);
  });
});

describe("when the meeting moves on", () => {
  it("drops the wording by itself, says so on the dashboard, and drafts it again for the next meeting", async () => {
    const w = await world();
    await w.connect();
    const firstId = await w.meeting("ce-soon", day(10));
    const secondId = await w.meeting("ce-later", day(40));
    const id = await w.generate();
    await w.publish(id);
    expect((await w.draftOf(id)).noteFor).toEqual({ meetingId: firstId, speaker: "" });
    expect((await w.view()).meeting).toMatchObject({ date: day(10), speaker: null });
    expect((await w.view()).meeting!.note).toContain("The group works on the issues members bring");

    // The first meeting takes place. Nothing is published, and nothing runs in the background.
    await w.meeting("ce-soon", day(-1), {}, firstId);
    const after = (await w.view()).meeting!;
    expect(after.date).toBe(day(40));
    expect(after.note).toBe("");
    expect(await w.old()).toEqual([id]);

    // The review screen is told which meeting each choice leads to.
    const info = await loadPromotedChoices(w.site, await w.features(), "ce");
    expect(info.next.stamp).toEqual({ meetingId: secondId, speaker: "" });
    expect(info.next.label).toMatch(/^Chief Executive group meeting · \w+day, /);
    expect(info.next.speaker).toBe("");
    expect(Object.keys(info).sort()).toEqual([secondId, "next"].sort());

    // A speaker is booked for the new meeting, and the wording is drafted again from what is true now.
    await w.attach(await w.speaker("Dana Reyes"), secondId, "talktwo02");
    const draft = await w.draftOf(id);
    const note = await draftMeetingNote(await w.context(), id, draft.meeting);
    expect(lastAsked().schemaName).toBe("landing_page_meeting");
    expect(lastAsked().prompt).toContain("Guest speaker: Dana Reyes, Founder, Rivera Growth");
    expect(lastAsked().prompt).toContain("Who the page is for, as the page says it: manufacturing CEOs");
    expect(note).toContain("Dana Reyes leads a session on Hiring your first leaders");
    // Nothing is saved until the chair saves it.
    expect((await w.draftOf(id)).copy.meetingNote).toBe(draft.copy.meetingNote);

    await w.save(id, edit(draft, { copy: { meetingNote: note } }));
    expect((await w.draftOf(id)).noteFor).toEqual({ meetingId: secondId, speaker: "dana reyes | hiring your first leaders" });
    // Still only a draft: visitors see it once it is published.
    expect((await w.view()).meeting!.note).toBe("");
    await w.publish(id);
    expect((await w.view()).meeting).toMatchObject({ date: day(40), note });
    expect((await w.view()).meeting!.speaker).toMatchObject({ name: "Dana Reyes", talkTitle: "Hiring your first leaders" });
    expect(await w.old()).toEqual([]);
  });

  it("ties wording only to the meeting the chair was looking at", async () => {
    const w = await world();
    await w.connect();
    const firstId = await w.meeting("ce-soon", day(10));
    const secondId = await w.meeting("ce-later", day(40));
    const id = await w.generate();
    const draft = await w.draftOf(id);
    const refused = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof LandingError ? error.message : `not a LandingError: ${String(error)}`));
    const rewrite = edit(draft, { copy: { meetingNote: "Wording the chair wrote while reading about the first meeting, which has since taken place." } });

    // The review screen is open, showing the first meeting, when that meeting takes place.
    const seen = { meetingId: firstId, speaker: "" };
    await w.meeting("ce-soon", day(-1), {}, firstId);
    expect(await refused(w.save(id, { ...rewrite, seenMeeting: seen }))).toContain("has changed since you opened this screen, so nothing was saved");
    expect(await refused(w.save(id, { ...edit(draft, { keepNote: true }), seenMeeting: seen }))).toContain("has changed since you opened this screen");
    expect(await w.draftOf(id)).toEqual(draft);

    // Something else saved from that screen is fine: the wording stays with the meeting it was written for, and stays off the page.
    await w.save(id, { ...edit(draft, { copy: { headline: "A new headline for the page" } }), seenMeeting: seen });
    expect((await w.draftOf(id)).noteFor).toEqual(seen);
    await w.publish(id);
    expect((await w.view()).meeting).toMatchObject({ date: day(40), note: "" });

    // Reloaded, the screen shows the second meeting, and the wording is tied to it.
    await w.save(id, { ...rewrite, seenMeeting: { meetingId: secondId, speaker: "" } });
    expect((await w.draftOf(id)).noteFor).toEqual({ meetingId: secondId, speaker: "" });

    // A speaker booked while the screen is open is a change too.
    await w.attach(await w.speaker(), secondId);
    const again = edit(await w.draftOf(id), { copy: { meetingNote: "Wording written before the chair knew who would be speaking at the second meeting of the two." } });
    expect(await refused(w.save(id, { ...again, seenMeeting: { meetingId: secondId, speaker: "" } }))).toContain("has changed since you opened this screen");
    await w.save(id, { ...again, seenMeeting: { meetingId: secondId, speaker: SAM } });
    expect((await w.draftOf(id)).noteFor).toEqual({ meetingId: secondId, speaker: SAM });
  });

  it("knows every upcoming meeting the review screen can choose, however many there are", async () => {
    const w = await world();
    const ids: string[] = [];
    for (let index = 0; index < 26; index += 1) ids.push(await w.meeting(`ce-${index}`, day(10 + index)));
    const info = await loadPromotedChoices(w.site, await w.features(), "ce");
    // "next", and each of the 26 by its id: the last is as well known as the first.
    expect(Object.keys(info)).toHaveLength(27);
    expect(info.next.stamp).toEqual({ meetingId: ids[0], speaker: "" });
    expect(info[ids[25]].stamp).toEqual({ meetingId: ids[25], speaker: "" });
    expect(info[ids[25]].label).toMatch(/^Chief Executive group meeting · /);
  });

  it("refuses to draft wording with no meeting to write about, without a key, or for someone who may not", async () => {
    const w = await world();
    await w.connect();
    const id = await w.generate({ meetingMode: "none" });
    expect(lastAsked().prompt).toContain("The meeting this page promotes: none.");
    const draft = await w.draftOf(id);
    expect(draft.copy.meetingNote).toBe("");
    expect(draft.noteFor).toBeNull();

    const refused = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof LandingError ? error.message : `not a LandingError: ${String(error)}`));
    expect(await refused(draftMeetingNote(await w.context(), id, draft.meeting))).toContain("This page promotes no meeting right now");
    expect(await refused(draftMeetingNote(await w.context("assistant"), id, draft.meeting))).toBe("Landing pages are not switched on for your site.");
    expect(await refused(draftMeetingNote(await w.context(), "99999999-9999-4999-8999-999999999999", draft.meeting))).toBe("That landing page no longer exists.");

    await w.meeting("ce-soon", day(10));
    await siteDb(w.site.id, (tx) => tx.delete(schema.landingAiKeys));
    expect(await refused(draftMeetingNote(await w.context(), id, { mode: "next", meetingId: "" }))).toBe("Connect your own OpenAI or Anthropic key under AI connection first.");
  });

  it("drops meeting wording the AI wrote for a page that promotes no meeting", async () => {
    const w = await world();
    await w.connect();
    const sneaky = { ...standInCopy({ industry: "Manufacturing", area: "North Atlanta", siteName: "Alpha", chairFirstNames: "Ann" }), meetingNote: "Join us this month for a working session on pricing with a guest speaker you will not want to miss." };
    fakeWorld().aiQueue.push({ output: sneaky });
    const id = await w.generate({ meetingMode: "none" });
    expect((await w.draftOf(id)).copy.meetingNote).toBe("");
  });
});

describe("the questions asked before drafting", () => {
  it("asks about this audience and this meeting's speaker, and saves nothing", async () => {
    const w = await world();
    await w.connect();
    await w.attach(await w.speaker(), await w.meeting("ce-soon", day(10)));
    const questions = await proposeQuestions(await w.context(), generateInput());
    expect(questions).toEqual([
      "What are manufacturing leaders in North Atlanta dealing with right now?",
      "What kinds of companies are already in the group?",
      "What will Sam Rivera's talk give a manufacturing leader?",
      "Is there anything the page should not say?",
    ]);
    expect(lastAsked().schemaName).toBe("landing_page_questions");
    expect(lastAsked().system).toBe(QUESTIONS_SYSTEM_PROMPT);
    expect(lastAsked().prompt).toContain("Guest speaker: Sam Rivera, Founder, Rivera Growth");
    expect(await siteDb(w.site.id, (tx) => tx.select().from(schema.landingPages))).toEqual([]);
  });

  it("asks once more when the questions do not fit, then refuses plainly", async () => {
    const w = await world();
    await w.connect();
    const refused = (work: Promise<unknown>) => work.then(() => null, (error: unknown) => (error instanceof LandingError ? error.message : `not a LandingError: ${String(error)}`));

    fakeWorld().aiQueue.push({ output: { questions: ["Too few?"] } });
    expect(await proposeQuestions(await w.context(), generateInput())).toHaveLength(4);
    expect(fakeWorld().calls.filter((call) => call === "ai.anthropic.write")).toHaveLength(2);

    fakeWorld().aiQueue.push("invalid", { output: { questions: [] } });
    expect(await refused(proposeQuestions(await w.context(), generateInput()))).toBe("The AI's draft did not pass our checks, so nothing was saved. Try again.");
    fakeWorld().aiQueue.push("refuse");
    expect(await refused(proposeQuestions(await w.context(), generateInput()))).toContain("The AI would not write this page.");

    expect(await refused(proposeQuestions(await w.context("assistant"), generateInput()))).toBe("Landing pages are not switched on for your site.");
    expect(await refused(proposeQuestions(await w.context(), generateInput({ provider: "openai" })))).toContain("Connect your OpenAI API key under AI connection first");
    expect(await refused(proposeQuestions(await w.context(), generateInput({ programId: "nope" })))).toBe("Nothing was generated yet. Check the fields marked below.");
  });

  it("starts a second page from the towns the chair has already published", async () => {
    const w = await world();
    await w.connect();
    const first = await w.generate();
    expect(lastAsked().prompt).not.toContain("Towns the Chair already lists");
    // A draft's towns have not been in front of visitors yet.
    await w.generate({ industry: "Construction" });
    expect(lastAsked().prompt).not.toContain("Towns the Chair already lists");
    await w.save(first, edit(await w.draftOf(first), { copy: { towns: ["Alpharetta", "Roswell", "Milton"] } }));
    await w.publish(first);
    await w.generate({ industry: "Logistics" });
    expect(lastAsked().prompt).toContain("Towns the Chair already lists on other pages: Alpharetta, Roswell, Milton");
    await unpublishLandingPage({ siteId: w.site.id, id: first, actorUserId: w.userId });
    await w.generate({ industry: "Software" });
    expect(lastAsked().prompt).not.toContain("Towns the Chair already lists");
  });
});

/* ------------------------------------------------------------------ search engines */

describe("what a site tells search engines", () => {
  it("lists the front page, published landing pages and meetings still to come, and nothing else", async () => {
    const w = await world();
    await w.connect();
    await w.meeting("ce-past", day(-3));
    await w.meeting("ce-soon", day(10));
    const id = await w.generate();
    const urls = async () => (await sitemapEntries(w.site, await w.features())).map((entry) => entry.url);
    const origin = "https://alpha.platform.test";

    // A draft is "not found" for visitors, so it is not listed.
    expect(await urls()).toEqual([`${origin}/`, `${origin}/meetings/ce-soon`]);
    await w.publish(id);
    const entries = await sitemapEntries(w.site, await w.features());
    expect(entries.map((entry) => entry.url)).toEqual([`${origin}/`, `${origin}/for/manufacturing-north-atlanta`, `${origin}/meetings/ce-soon`]);
    expect(entries[1].lastModified).toBeInstanceOf(Date);

    await switchOn(w.site.id, "ai_landing_pages", false);
    await switchOn(w.site.id, "meetings", false);
    expect(await urls()).toEqual([`${origin}/`]);

    // Another site's pages are never on this site's list.
    await makeSite("bravo");
    const bravo = (await findSiteBySlug("bravo"))!;
    expect((await sitemapEntries(bravo, await getSiteFeatures(bravo.id))).map((entry) => entry.url)).toEqual(["https://bravo.platform.test/"]);
  });

  it("writes the sitemap and the robots file in their formats", () => {
    const xml = sitemapXml([{ url: "https://alpha.platform.test/" }, { url: "https://alpha.platform.test/for/r&d-leaders", lastModified: new Date("2026-12-18T10:00:00Z") }]);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain("<loc>https://alpha.platform.test/</loc>");
    expect(xml).toContain("<loc>https://alpha.platform.test/for/r&amp;d-leaders</loc>");
    expect(xml).toContain("<lastmod>2026-12-18T10:00:00.000Z</lastmod>");
    expect(robotsText("https://alpha.platform.test")).toBe("User-agent: *\nAllow: /\n\nSitemap: https://alpha.platform.test/sitemap.xml\n");
  });

  it("describes a landing page as the page itself shows it", async () => {
    const w = await world();
    await w.connect();
    await w.meeting("ce-soon", day(10));
    const id = await w.generate();
    await w.publish(id);
    const origin = "https://alpha.platform.test";
    const graph = (data: Record<string, unknown>) => data["@graph"] as Record<string, unknown>[];
    const byType = (data: Record<string, unknown>, type: string) => graph(data).find((node) => node["@type"] === type);

    const data = landingStructuredData(await w.view(), origin);
    expect(data["@context"]).toBe("https://schema.org");
    expect(byType(data, "WebPage")).toMatchObject({ url: `${origin}/for/manufacturing-north-atlanta`, name: "Manufacturing CEO Peer Group in North Atlanta" });
    const service = byType(data, "Service")!;
    expect(service).toMatchObject({
      name: "Vistage Chief Executive Program in North Atlanta",
      serviceType: "CEO peer advisory group",
      provider: [{ "@type": "Person", name: "Ann Chair", jobTitle: "Vistage Chair" }],
      audience: { "@type": "BusinessAudience", audienceType: "manufacturing CEOs" },
    });
    expect((service.areaServed as { name: string }[]).map((place) => place.name)).toEqual(["Alpharetta", "Johns Creek", "Roswell", "Duluth", "Norcross", "Suwanee", "Dunwoody"]);
    expect((byType(data, "FAQPage")!.mainEntity as unknown[]).length).toBe(4);
    // The meeting's day and place are not described: they change, and a private meeting is not a public event.
    expect(JSON.stringify(data)).not.toContain(day(10));
    expect(JSON.stringify(data)).not.toContain("100 Main St");

    // A section the chair switched off is left out here too.
    await w.save(id, edit(await w.draftOf(id), { sections: { faq: false, chair: false } }));
    await w.publish(id);
    const hidden = landingStructuredData(await w.view(), origin);
    expect(byType(hidden, "FAQPage")).toBeUndefined();
    expect(byType(hidden, "Service")!.provider).toEqual([{ "@type": "Organization", name: w.site.name, url: origin }]);
    expect(JSON.stringify(hidden)).not.toContain("Ann Chair");

    // Nothing in the wording can end the tag it is written into.
    expect(structuredDataText({ name: "</script><script>alert(1)</script>" })).toBe('{"name":"\\u003c/script>\\u003cscript>alert(1)\\u003c/script>"}');
    // The published row is what a search engine is told about, never the draft.
    expect(await siteDb(w.site.id, (tx) => tx.select({ status: schema.landingPages.status }).from(schema.landingPages).where(eq(schema.landingPages.id, id)))).toEqual([{ status: "published" }]);
  });
});
