import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as resourceRoute } from "@/app/(site)/sites/[host]/speakers/[slug]/resources/[id]/route";
import { GET as fileRoute } from "@/app/files/[id]/[name]/route";
import { S3Store, setFileStoreForTest } from "@/server/services/storage";
import { submitInterviewRequest } from "@/features/interview/requests";
import { interviewPath, interviewSource } from "@/features/interview/rules";
import { RATE_LIMIT } from "@/features/leads/protect";
import { loadBoard, loadPerson } from "@/features/leads/store";
import { loadMeetingSpeaker } from "@/features/meetings/speaker";
import { meetingSchema, startingDoc as startingMeeting, type Program } from "@/features/meetings/rules";
import { publishMeeting, saveMeeting } from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { codeMatches, hashCode, visitToken, visitTokenValid } from "@/features/speakers/access";
import { submitSpeakerRequest } from "@/features/speakers/requests";
import {
  addDays,
  applySubmission,
  codeExpired,
  codeProblem,
  draftProblems,
  inputFromDoc,
  interviewFrom,
  pendingParts,
  pickCurrent,
  publishProblems,
  readDoc,
  readSubmission,
  resourceState,
  speakerSchema,
  speakerStatus,
  startingDoc,
  type SpeakerInput,
} from "@/features/speakers/rules";
import { enterSpeakerCode, saveSelf, selfView, speakerEntry, speakerVisit, uploadSelfFile } from "@/features/speakers/self";
import {
  approveSubmission,
  attachMeeting,
  createSpeaker,
  detachSpeaker,
  discardSubmission,
  listSpeakers,
  loadPublicSpeaker,
  loadShowPast,
  loadSpeaker,
  loadSpeakerList,
  loadSpeakerPreview,
  meetingChoices,
  newMembersKey,
  openResource,
  publishSpeaker,
  removeSpeaker,
  saveSpeaker,
  setAttachmentTalk,
  setShowPast,
  setSpeakerAccess,
  setSpeakerCode,
  SpeakerError,
  speakerBySlug,
  unpublishSpeaker,
  uploadSpeakerFile,
} from "@/features/speakers/store";
import { todayIn } from "@/features/time/zones";
import { makeSiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { emailSpeakerLink, tellSpeakerApproved } from "@/features/speakers/notify";
import { makeMember, makeSite, resetDatabase, switchOn, teamMail } from "./helpers";

const CE = ((): Program => {
  const seed = PROGRAMS.find((candidate) => candidate.id === "ce")!;
  return { ...seed, exploreUrl: seed.url };
})();

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A date some days from today, as the site's own calendar sees it. */
const day = (offset: number, zone = "America/New_York") => todayIn(zone, new Date(Date.now() + offset * DAY));

const pdf = (name = "slides.pdf") => new File([Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(256, 0x20)])], name, { type: "application/pdf" });
const png = (name = "photo.png") =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])], name, { type: "image/png" });

async function world(slug = "alpha") {
  await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const coChair = await makeMember(site.id, "co_chair", `co@${slug}.test`);
  const chairIds = [chair.member.id, coChair.member.id];
  const userId = chair.user.id;

  /** A published group meeting page on the given date. */
  const meeting = async (pageName: string, date: string) => {
    const values = meetingSchema.parse({ ...startingMeeting(CE, chairIds), slug: pageName, date, startTime: "08:00", endTime: "12:00", where: "100 Main St" });
    const id = await saveMeeting({ siteId: site.id, id: null, values, actorUserId: userId });
    await publishMeeting({ siteId: site.id, id, actorUserId: userId });
    return id;
  };

  /** What the Speakers screen sends for a speaker, with only what a test cares about changed. */
  const values = (id: string, changes: Partial<SpeakerInput> = {}): Promise<SpeakerInput> =>
    loadSpeaker(site, id).then((setup) =>
      speakerSchema.parse({
        ...inputFromDoc(setup!.draft, setup!.videoLink),
        role: "Founder, Rivera Growth",
        about: "Sam built two companies.",
        talks: [
          { id: "talkone01", title: "Scaling without chaos", summary: "What to do when growth outruns the team.", about: "The problem.\n\nThe session.", takeaways: ["Spot the bottleneck"], bestFor: "CEOs" },
          { id: "talktwo02", title: "Hiring your first leaders", summary: "Who to hire first.", about: "", takeaways: [], bestFor: "Owners" },
        ],
        ...changes,
      }),
    );

  /** A speaker, saved and published, attached to a meeting with the given talk. */
  const speaker = async (name = "Sam Rivera", changes: Partial<SpeakerInput> = {}) => {
    const id = await createSpeaker({ siteId: site.id, name, actorUserId: userId });
    await saveSpeaker({ siteId: site.id, id, values: await values(id, changes), actorUserId: userId });
    return id;
  };
  const publish = (id: string) => publishSpeaker({ siteId: site.id, id, actorUserId: userId });
  const attach = (speakerId: string, meetingPageId: string, talkId: string | null = "talkone01") =>
    attachMeeting({ siteId: site.id, speakerId, meetingPageId, talkId, actorUserId: userId });
  const giveAccess = async (id: string, code = "river-42") => {
    await setSpeakerAccess({ siteId: site.id, id, on: true, actorUserId: userId });
    await setSpeakerCode({ siteId: site.id, id, codeHash: await hashCode(code), actorUserId: userId });
  };
  return { site, chair, coChair, chairIds, userId, meeting, values, speaker, publish, attach, giveAccess, host: `${slug}.platform.test` };
}

async function refusal(work: Promise<unknown>): Promise<SpeakerError> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(SpeakerError);
  return error as SpeakerError;
}

function requestForm(speaker: string, changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    speaker,
    name: "Gia Guest",
    email: "gia@example.com",
    company: "Guest Co",
    title: "CEO",
    employees: "11 to 50",
    revenue: "$5M to $20M",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

/* ------------------------------------------------------------------ rules on their own */

describe("a speaker page's rules, on their own", () => {
  it("starts a new speaker with everything drawn as on, except the meeting location, and access off", () => {
    const chairId = "4f1c2b8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
    const doc = startingDoc("Sam Rivera", [chairId]);
    expect(doc.slug).toBe("sam-rivera");
    expect(doc.options).toEqual({ talks: true, links: true, location: false, keepUp: true, list: true });
    expect(doc.next).toEqual({ seat: true, meetingLink: true, interview: true, sendTo: [chairId] });
    expect(doc.membersOnly).toBe(true);
    expect(doc.afterMeeting).toBe(true);
    expect(readDoc(doc)).toEqual(doc);
  });

  it("reads whatever was stored into a safe page, dropping broken talks, resources and links", () => {
    const doc = readDoc({
      name: "Sam",
      talks: [{ id: "bad id", title: "x" }, { id: "abcdefg1", title: "Kept", takeaways: ["a", "b", "c", "d"] }, { id: "abcdefg1", title: "Repeat" }],
      resources: [
        { id: "res00001", type: "link", url: "javascript:alert(1)", title: "Bad" },
        { id: "res00002", type: "link", url: "https://example.com/read", title: "Good" },
        { id: "res00003", type: "pdf", fileId: "not-a-uuid", title: "No file" },
      ],
    });
    expect(doc.talks.map((talk) => talk.title)).toEqual(["Kept"]);
    expect(doc.talks[0].takeaways).toEqual(["a", "b", "c"]);
    expect(doc.resources.map((resource) => resource.title)).toEqual(["Good"]);
  });

  it("asks for a name, a sound page name and talk titles to save, and a talk and requests' recipient to publish", () => {
    const doc = { ...startingDoc("", []), slug: "Bad Name" };
    expect(Object.keys(draftProblems(doc)).sort()).toEqual(["name", "slug"]);
    const named = { ...startingDoc("Sam", []), talks: [{ id: "abcdefg1", title: "", summary: "", about: "", takeaways: [], bestFor: "" }] };
    expect(draftProblems(named)).toEqual({ "talks.0": "Give each talk a title." });
    const bare = startingDoc("Sam", []);
    expect(Object.keys(publishProblems({ ...bare, showVideo: true })).sort()).toEqual(["sendTo", "talks", "videoLink"]);
  });

  it("picks the next meeting, or the last once they are all over", () => {
    const today = "2026-06-10";
    expect(pickCurrent([{ date: "2026-05-01" }, { date: "2026-07-01" }, { date: "2026-06-20" }], today)).toEqual({ current: { date: "2026-06-20" }, timing: "before" });
    // The day of the meeting still counts as before.
    expect(pickCurrent([{ date: "2026-06-10" }], today).timing).toBe("before");
    expect(pickCurrent([{ date: "2026-05-01" }, { date: "2026-06-01" }], today)).toEqual({ current: { date: "2026-06-01" }, timing: "after" });
    expect(pickCurrent([{ date: "" }], today)).toEqual({ current: null, timing: "none" });
  });

  it("works out the three resource states", () => {
    const state = (membersOnly: boolean, afterMeeting: boolean, timing: "before" | "after" | "none", member: boolean) => resourceState({ membersOnly, afterMeeting, timing, member });
    expect(state(true, true, "before", true)).toBe("wait");
    expect(state(true, true, "none", true)).toBe("wait");
    expect(state(true, true, "after", false)).toBe("locked");
    expect(state(true, true, "after", true)).toBe("open");
    expect(state(true, false, "before", false)).toBe("locked");
    expect(state(false, true, "before", false)).toBe("wait");
    expect(state(false, false, "before", false)).toBe("open");
  });

  it("ends a code 30 days after the last meeting, and never without one", () => {
    expect(addDays("2026-01-31", 30)).toBe("2026-03-02");
    expect(codeExpired("2026-01-01", "2026-01-31")).toBe(false);
    expect(codeExpired("2026-01-01", "2026-02-01")).toBe(true);
    expect(codeExpired(null, "2030-01-01")).toBe(false);
    expect(codeProblem("abc")).toMatch(/at least 6/);
    expect(codeProblem("has space")).toMatch(/spaces/);
    expect(codeProblem("river-42")).toBeNull();
  });

  it("names the page's state as drawn", () => {
    expect(speakerStatus({ status: "published", accessOn: true, hasCode: true, submissionStatus: "none" })).toBe("published");
    expect(speakerStatus({ status: "draft", accessOn: true, hasCode: true, submissionStatus: "saved" })).toBe("waiting");
    expect(speakerStatus({ status: "draft", accessOn: true, hasCode: true, submissionStatus: "sent" })).toBe("draft");
    expect(speakerStatus({ status: "draft", accessOn: false, hasCode: true, submissionStatus: "none" })).toBe("draft");
  });

  it("merges a speaker's talks and resources into the page, keeping the chair's summary", () => {
    const doc = { ...startingDoc("Sam", []), talks: [{ id: "abcdefg1", title: "One", summary: "Chair's line", about: "", takeaways: [], bestFor: "CEOs" }] };
    const sent = readSubmission({
      talks: [
        { id: "abcdefg1", title: "One", about: "More", takeaways: ["x"] },
        { id: "newtalk1", title: "Two", about: "", takeaways: [] },
      ],
      resources: [{ id: "res00002", type: "link", url: "https://example.com", title: "Read" }],
      videoLink: "https://youtu.be/dQw4w9WgXcQ",
      note: "Hi",
    });
    expect(pendingParts(doc, sent, "")).toEqual(["talks", "resources", "video", "note"]);
    // The same video, written another way, is nothing new.
    expect(pendingParts(doc, sent, "https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual(["talks", "resources", "note"]);
    const merged = applySubmission(doc, sent, ["talks"]);
    expect(merged.talks).toEqual([
      { id: "abcdefg1", title: "One", summary: "Chair's line", about: "More", takeaways: ["x"], bestFor: "CEOs" },
      { id: "newtalk1", title: "Two", summary: "", about: "", takeaways: [], bestFor: "" },
    ]);
    expect(merged.resources).toEqual([]);
    expect(applySubmission(doc, sent, ["resources"]).resources[0]).toMatchObject({ title: "Read", addedBy: "speaker" });
  });

  it("sends Book a CEO interview from a speaker page as a speaker source", () => {
    expect(interviewPath("/interview", interviewFrom("sam-rivera"))).toBe("/interview?from=speaker-sam-rivera");
    expect(interviewSource("speaker-sam-rivera")).toEqual({ from: "speaker-sam-rivera", source: "speaker", speakerSlug: "sam-rivera" });
    expect(interviewSource("speakers")).toEqual({ from: "speakers", source: "speaker" });
    expect(interviewSource("speaker-Bad Slug!")).toEqual({ from: "front", source: "front" });
  });
});

/* ------------------------------------------------------------------ the code */

describe("the speaker's code and cookie", () => {
  it("is stored only as a slow, salted hash", async () => {
    const first = await hashCode("river-42");
    const second = await hashCode("river-42");
    expect(first).not.toContain("river-42");
    expect(first).not.toBe(second);
    expect(first).toMatch(/^s1\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(await codeMatches("river-42", first)).toBe(true);
    expect(await codeMatches("river-43", first)).toBe(false);
    expect(await codeMatches("river-42", null)).toBe(false);
    expect(await codeMatches("river-42", "plain")).toBe(false);
  });

  it("signs the cookie for one speaker, with that speaker's secret, for a limited time", () => {
    const now = new Date("2026-06-01T12:00:00Z");
    const { value, maxAge } = visitToken("speaker-a", "secret-a", now);
    expect(maxAge).toBe(4 * 60 * 60);
    expect(visitTokenValid(value, "speaker-a", "secret-a", now)).toBe(true);
    expect(visitTokenValid(value, "speaker-b", "secret-a", now)).toBe(false);
    expect(visitTokenValid(value, "speaker-a", "secret-b", now)).toBe(false);
    expect(visitTokenValid(value, "speaker-a", "secret-a", new Date(now.getTime() + maxAge * 1000 + 1))).toBe(false);
    expect(visitTokenValid(value.replace(/.$/, value.endsWith("A") ? "B" : "A"), "speaker-a", "secret-a", now)).toBe(false);
  });
});

/* ------------------------------------------------------------------ with the database */

describe("speaker pages", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  describe("the Speakers screen", () => {
    it("adds a speaker as a draft with a free page name, lists them, and keeps the draft from visitors", async () => {
      const { site, userId, speaker } = await world();
      const first = await speaker("Sam Rivera");
      const second = await createSpeaker({ siteId: site.id, name: "Sam Rivera", actorUserId: userId });
      const setup = await loadSpeaker(site, second);
      expect(setup?.draft.slug).toBe("sam-rivera-2");
      const list = await listSpeakers(site);
      expect(list.map((item) => [item.name, item.talks, item.status, item.next])).toEqual([
        ["Sam Rivera", 0, "draft", "No date yet"],
        ["Sam Rivera", 2, "draft", "No date yet"],
      ]);
      expect(await loadPublicSpeaker(site, "sam-rivera")).toBeNull();
      expect((await loadSpeakerPreview(site, first))?.doc.talks).toHaveLength(2);
      await expect(createSpeaker({ siteId: site.id, name: "  ", actorUserId: userId })).rejects.toBeInstanceOf(SpeakerError);
    });

    it("refuses a page name another speaker uses, and a talk with no title", async () => {
      const { site, userId, speaker, values } = await world();
      await speaker("Sam Rivera");
      const other = await createSpeaker({ siteId: site.id, name: "Dana", actorUserId: userId });
      const taken = await refusal(saveSpeaker({ siteId: site.id, id: other, values: await values(other, { slug: "sam-rivera" }), actorUserId: userId }));
      expect(taken.errors.slug).toMatch(/already uses/);
      const untitled = await refusal(
        saveSpeaker({ siteId: site.id, id: other, values: await values(other, { talks: [{ id: "abcdefg1", title: "", summary: "", about: "", takeaways: [], bestFor: "" }] }), actorUserId: userId }),
      );
      expect(untitled.errors["talks.0"]).toBe("Give each talk a title.");
    });

    it("keeps photos public and resources private, and only takes this site's files of the right kind", async () => {
      const { site, userId, speaker, values } = await world();
      const id = await speaker();
      const photo = await uploadSpeakerFile({ siteId: site.id, kind: "photo", file: png(), uploadedByUserId: userId });
      const slides = await uploadSpeakerFile({ siteId: site.id, kind: "resource", file: pdf("Q3 slides.pdf"), uploadedByUserId: userId });
      expect(photo.url).toMatch(/^\/files\//);
      expect(slides).toMatchObject({ url: "", title: "Q3 slides", type: "pdf" });
      const stored = await platformDb().select().from(schema.files).where(eq(schema.files.id, slides.fileId));
      expect(stored[0].visibility).toBe("private");

      const elsewhere = await world("bravo");
      const theirs = await uploadSpeakerFile({ siteId: elsewhere.site.id, kind: "resource", file: pdf(), uploadedByUserId: elsewhere.userId });
      await saveSpeaker({
        siteId: site.id,
        id,
        values: await values(id, {
          photoFileId: slides.fileId,
          resources: [
            { kind: "file", id: "res00001", title: "", fileId: slides.fileId, addedBy: "chair" },
            { kind: "file", id: "res00002", title: "Theirs", fileId: theirs.fileId, addedBy: "chair" },
            { kind: "file", id: "res00003", title: "A photo", fileId: photo.fileId, addedBy: "chair" },
          ],
        }),
        actorUserId: userId,
      });
      const setup = await loadSpeaker(site, id);
      // A resource file is not a photo, another site's file is not ours, and a photo is not a resource.
      expect(setup?.draft.photo).toBeNull();
      expect(setup?.draft.resources.map((resource) => resource.title)).toEqual(["Q3 slides"]);
    });

    it("publishes only a page with a talk, and Take down leaves the draft", async () => {
      const { site, userId, values, publish } = await world();
      const id = await createSpeaker({ siteId: site.id, name: "Sam Rivera", actorUserId: userId });
      const refused = await refusal(publish(id));
      expect(refused.errors.talks).toMatch(/at least one/);
      await saveSpeaker({ siteId: site.id, id, values: await values(id), actorUserId: userId });
      expect(await publish(id)).toEqual({ slug: "sam-rivera" });
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.doc.name).toBe("Sam Rivera");

      // A saved change waits for Publish.
      await saveSpeaker({ siteId: site.id, id, values: await values(id, { role: "Changed" }), actorUserId: userId });
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.doc.role).toBe("Founder, Rivera Growth");
      expect((await loadSpeaker(site, id))?.hasChanges).toBe(true);

      await unpublishSpeaker({ siteId: site.id, id, actorUserId: userId });
      expect(await loadPublicSpeaker(site, "sam-rivera")).toBeNull();
      expect((await loadSpeaker(site, id))?.draft.role).toBe("Changed");
      await removeSpeaker({ siteId: site.id, id, actorUserId: userId });
      expect(await loadSpeaker(site, id)).toBeNull();
    });
  });

  describe("attached to meetings", () => {
    it("attaches to a published meeting with a chosen talk, one speaker per meeting, and shows the next date", async () => {
      const { site, userId, meeting, speaker, attach } = await world();
      const soon = await meeting("soon", day(10));
      const later = await meeting("later", day(40));
      const sam = await speaker("Sam Rivera");
      const dana = await speaker("Dana Lee");
      await attach(sam, later, "talktwo02");
      await attach(sam, soon);
      await expect(attach(dana, soon)).rejects.toThrow(/already has a speaker/);

      const setup = await loadSpeaker(site, sam);
      expect(setup?.attachments.map((row) => row.title)).toEqual(["Chief Executive group meeting", "Chief Executive group meeting"]);
      expect(Object.keys(setup?.usedAt ?? {}).sort()).toEqual(["talkone01", "talktwo02"]);
      const choices = await meetingChoices(site.id);
      expect(choices.map((choice) => choice.takenBy)).toEqual(["Sam Rivera", "Sam Rivera"]);
      expect((await listSpeakers(site)).find((item) => item.name === "Sam Rivera")?.next).toMatch(/Chief Executive group meeting$/);

      // A draft meeting page cannot be attached to.
      const draftOnly = await saveMeeting({
        siteId: site.id,
        id: null,
        values: meetingSchema.parse({ ...startingMeeting(CE, []), slug: "draft-day", date: day(5) }),
        actorUserId: userId,
      });
      await expect(attach(dana, draftOnly)).rejects.toThrow(/published meeting page/);

      await setAttachmentTalk({ siteId: site.id, attachmentId: setup!.attachments[1].id, talkId: "talktwo02" });
      await detachSpeaker({ siteId: site.id, attachmentId: setup!.attachments[0].id, actorUserId: userId });
      expect((await loadSpeaker(site, sam))?.attachments).toHaveLength(1);
    });

    it("gives a meeting page its Meet the speaker block only for a published speaker, with the chosen talk", async () => {
      const { site, meeting, speaker, attach, publish } = await world();
      const soon = await meeting("soon", day(10));
      const sam = await speaker();
      await attach(sam, soon, "talktwo02");
      expect(await loadMeetingSpeaker(site, soon)).toBeNull();
      await publish(sam);
      expect(await loadMeetingSpeaker(site, soon)).toEqual({
        name: "Sam Rivera",
        role: "Founder, Rivera Growth",
        talkTitle: "Hiring your first leaders",
        summary: "Who to hire first.",
        photoUrl: null,
        href: "/speakers/sam-rivera",
      });
      // A talk that was removed falls back to the first one.
      await siteDb(site.id, (tx) => tx.update(schema.speakerAttachments).set({ talkId: "gone0001" }));
      expect((await loadMeetingSpeaker(site, soon))?.talkTitle).toBe("Scaling without chaos");
    });

    it("turns a page into a record after the meeting, or takes it down when the chair does not keep it up", async () => {
      const { site, userId, meeting, speaker, attach, publish, values } = await world();
      const past = await meeting("past", day(-3));
      const sam = await speaker();
      await attach(sam, past);
      await publish(sam);
      const page = await loadPublicSpeaker(site, "sam-rivera");
      expect(page?.timing).toBe("after");
      expect(page?.form).toBe("interview");
      expect(page?.time).toBe("");
      expect(await loadMeetingSpeaker(site, past)).not.toBeNull();

      await saveSpeaker({ siteId: site.id, id: sam, values: await values(sam, { options: { talks: true, links: true, location: false, keepUp: false, list: true } }), actorUserId: userId });
      await publish(sam);
      expect(await loadPublicSpeaker(site, "sam-rivera")).toBeNull();
      expect(await loadMeetingSpeaker(site, past)).toBeNull();
    });

    it("shows the date always, the time before the meeting, and the location only when the chair switches it on", async () => {
      const { site, userId, meeting, speaker, attach, publish, values } = await world();
      const soon = await meeting("soon", day(10));
      const sam = await speaker();
      await attach(sam, soon);
      await publish(sam);
      const page = await loadPublicSpeaker(site, "sam-rivera");
      expect(page?.date).toMatch(/\d{4}$/);
      expect(page?.time).toMatch(/^8:00 AM to 12:00 PM E[SD]T$/);
      expect(page?.where).toBe("");
      expect(page?.meetingHref).toBe("/meetings/soon");
      expect(page?.groupName).toBe("Chief Executive group");
      await saveSpeaker({ siteId: site.id, id: sam, values: await values(sam, { options: { talks: true, links: true, location: true, keepUp: true, list: true } }), actorUserId: userId });
      await publish(sam);
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.where).toBe("100 Main St");
    });
  });

  describe("resources and the members' link", () => {
    async function withResources(offset: number, membersOnly: boolean, afterMeeting: boolean) {
      const w = await world();
      const when = await w.meeting("the-day", day(offset));
      const sam = await w.speaker();
      const file = await uploadSpeakerFile({ siteId: w.site.id, kind: "resource", file: pdf(), uploadedByUserId: w.userId });
      await saveSpeaker({
        siteId: w.site.id,
        id: sam,
        values: await w.values(sam, {
          membersOnly,
          afterMeeting,
          resources: [
            { kind: "file", id: "res00001", title: "Slides", fileId: file.fileId, addedBy: "chair" },
            { kind: "link", id: "res00002", title: "Reading", url: "https://example.com/read", addedBy: "chair" },
          ],
        }),
        actorUserId: w.userId,
      });
      await w.attach(sam, when);
      await w.publish(sam);
      const key = (await loadSpeaker(w.site, sam))!.membersKey;
      return { ...w, sam, file, key };
    }

    const open = (site: { id: string; timeZone: string; slug: string }, id: string, key: string | null) => openResource(site, "sam-rivera", id, key);

    it("keeps members-only resources for the private link, and changes the link on request", async () => {
      const { site, sam, key, userId } = await withResources(-2, true, false);
      expect(key.length).toBeGreaterThanOrEqual(32);
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.resources).toEqual({ state: "locked", items: [] });
      const member = await loadPublicSpeaker(site, "sam-rivera", { key });
      expect(member?.resources.state).toBe("open");
      expect(member?.resources.items.map((item) => item.href)).toEqual([`/speakers/sam-rivera/resources/res00001?key=${key}`, `/speakers/sam-rivera/resources/res00002?key=${key}`]);
      expect(await open(site, "res00001", null)).toBeNull();
      expect(await open(site, "res00001", "wrong")).toBeNull();
      expect((await open(site, "res00001", key))?.kind).toBe("file");
      expect(await open(site, "res00002", key)).toEqual({ kind: "link", url: "https://example.com/read" });

      const fresh = await newMembersKey({ siteId: site.id, id: sam, actorUserId: userId });
      expect(await open(site, "res00001", key)).toBeNull();
      expect((await open(site, "res00001", fresh))?.kind).toBe("file");
    });

    it("keeps resources closed for everyone until the meeting's day is over", async () => {
      const { site, key } = await withResources(5, false, true);
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.resources.state).toBe("wait");
      expect((await loadPublicSpeaker(site, "sam-rivera", { key }))?.resources.state).toBe("wait");
      expect(await open(site, "res00001", key)).toBeNull();
      // Worked out when the page is read: the day after the meeting, they open.
      const after = new Date(Date.now() + 6 * DAY);
      expect((await loadPublicSpeaker(site, "sam-rivera", { now: after }))?.resources.state).toBe("open");
      expect((await openResource(site, "sam-rivera", "res00002", null, after))?.kind).toBe("link");
    });

    it("needs both the meeting to be over and the key when both are switched on", async () => {
      const { site, key } = await withResources(-1, true, true);
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.resources.state).toBe("locked");
      expect((await loadPublicSpeaker(site, "sam-rivera", { key }))?.resources.state).toBe("open");
      const before = new Date(Date.now() - 5 * DAY);
      expect((await loadPublicSpeaker(site, "sam-rivera", { key, now: before }))?.resources.state).toBe("wait");
    });

    it("serves a private file only through the speaker's resource address, never its plain file address", async () => {
      const { site, file, key, host } = await withResources(-2, true, true);
      const call = (id: string, query = "", onHost = host) =>
        resourceRoute(new Request(`http://${onHost}/speakers/sam-rivera/resources/${id}${query}`), {
          params: Promise.resolve({ host: onHost, slug: "sam-rivera", id }),
        });
      expect((await call("res00001")).status).toBe(404);
      expect((await call("res00001", "?key=wrong")).status).toBe(404);
      const served = await call("res00001", `?key=${encodeURIComponent(key)}`);
      expect(served.status).toBe(200);
      expect(served.headers.get("content-type")).toBe("application/pdf");
      expect(served.headers.get("cache-control")).toContain("no-store");
      expect((await served.arrayBuffer()).byteLength).toBeGreaterThan(200);
      const link = await call("res00002", `?key=${encodeURIComponent(key)}`);
      expect(link.status).toBe(302);
      expect(link.headers.get("location")).toBe("https://example.com/read");
      // Another site's address finds nothing.
      await world("bravo");
      expect((await call("res00001", `?key=${encodeURIComponent(key)}`, "bravo.platform.test")).status).toBe(404);

      const plain = await fileRoute(new Request(`http://${host}/files/${file.fileId}/slides.pdf`), { params: Promise.resolve({ id: file.fileId }) });
      expect(plain.status).toBe(404);

      // With R2 configured, the same route refuses without permission and redirects to a 5-minute presigned URL with permission.
      try {
        setFileStoreForTest(
          new S3Store("cag-private-bucket", {
            region: "auto",
            endpoint: "https://acct123.r2.cloudflarestorage.com",
            accessKeyId: "test-access-key",
            secretAccessKey: "test-secret-key",
          }),
        );
        expect((await call("res00001")).status).toBe(404);
        expect((await call("res00001", "?key=wrong")).status).toBe(404);
        const redirected = await call("res00001", `?key=${encodeURIComponent(key)}`);
        expect(redirected.status).toBe(302);
        expect(redirected.headers.get("cache-control")).toBe("private, no-store");
        expect(redirected.headers.get("x-robots-tag")).toBe("noindex");
        const signed = new URL(redirected.headers.get("location")!);
        expect(signed.origin).toBe("https://acct123.r2.cloudflarestorage.com");
        expect(signed.searchParams.get("X-Amz-Expires")).toBe("300");
        expect(signed.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
      } finally {
        setFileStoreForTest(undefined);
      }
      void site;
    });
  });

  describe("what a speaker adds", () => {
    it("locks the link after five wrong codes, for 15 minutes", async () => {
      const { site, speaker, giveAccess, host } = await world();
      const sam = await speaker();
      await giveAccess(sam);
      const now = new Date();
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        const { state, cookie } = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "wrong-code", now);
        expect(cookie).toBeUndefined();
        expect(state.message).toContain(`${5 - attempt} ${5 - attempt === 1 ? "try is" : "tries are"} left`);
      }
      const fifth = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "wrong-code", now);
      expect(fifth.state.message).toMatch(/locked for now. Try again in 15 minutes/);
      // Even the right code, from anywhere, waits out the lock.
      const locked = await enterSpeakerCode(host, "10.0.0.2", "sam-rivera", "river-42", new Date(now.getTime() + 14 * MINUTE));
      expect(locked.cookie).toBeUndefined();
      expect(locked.state.message).toMatch(/Try again in 1 minute\./);
      expect((await loadSpeaker(site, sam))?.access.lockedUntil).not.toBeNull();
      const later = await enterSpeakerCode(host, "10.0.0.2", "sam-rivera", "river-42", new Date(now.getTime() + 16 * MINUTE));
      expect(later.cookie?.value).toMatch(/^[0-9a-f-]{36}\.\d+\./);
    });

    it("counts wrong codes from one address across a site's speakers too", async () => {
      const { speaker, giveAccess, host } = await world();
      const sam = await speaker("Sam Rivera");
      const dana = await speaker("Dana Lee");
      await giveAccess(sam);
      await giveAccess(dana, "dana-code");
      const now = new Date();
      for (let attempt = 0; attempt < 3; attempt += 1) await enterSpeakerCode(host, "10.0.0.9", "sam-rivera", "wrong-code", now);
      await enterSpeakerCode(host, "10.0.0.9", "dana-lee", "wrong-code", now);
      const fifth = await enterSpeakerCode(host, "10.0.0.9", "dana-lee", "wrong-code", now);
      expect(fifth.state.message).toMatch(/locked/);
      expect((await enterSpeakerCode(host, "10.0.0.9", "dana-lee", "dana-code", now)).cookie).toBeUndefined();
      // Another address is not held up by it.
      expect((await enterSpeakerCode(host, "10.0.0.10", "dana-lee", "dana-code", now)).cookie).toBeDefined();
    });

    it("emails the speaker their link in the chair's name, never the code, and only once a code is set", async () => {
      const { site, userId, speaker, giveAccess, publish } = await world();
      const sam = await speaker();
      const send = (email: string) => emailSpeakerLink({ site, id: sam, email, actorUserId: userId });

      // Nothing to open yet: access is off, then no code.
      await expect(send("sam@speaker.test")).rejects.toThrow("Switch on Speaker access first.");
      await setSpeakerAccess({ siteId: site.id, id: sam, on: true, actorUserId: userId });
      await expect(send("sam@speaker.test")).rejects.toThrow("Set a code first.");
      await giveAccess(sam, "river-42");
      await expect(send("not an address")).rejects.toThrow("Enter the speaker's email address.");
      expect(fakeWorld().sent).toEqual([]);

      expect(await send(" Sam@Speaker.test ")).toEqual({ to: "sam@speaker.test" });
      const mail = fakeWorld().sent.at(-1)!;
      expect(mail).toMatchObject({ to: "sam@speaker.test", from: "invitation@platform.test", subject: `Your speaker page with ${site.name}` });
      expect(mail.text).toContain("Hello Sam,");
      expect(mail.text).toContain(`https://${site.slug}.platform.test/speakers/sam-rivera/edit`);
      expect(mail.text).toContain("It comes to you separately, by text or phone.");
      // The code is never in the email.
      expect(`${mail.text}${mail.html}`).not.toContain("river-42");
      expect(mail.html).toContain(">Open my speaker page</a>");

      // The chair's screen remembers where it went. The page, and the speaker's own screen, never hold it.
      const setup = await loadSpeaker(site, sam);
      expect(setup?.access.emailedTo).toBe("sam@speaker.test");
      expect(setup?.access.emailedAt).not.toBeNull();
      await publish(sam);
      expect(JSON.stringify(await loadPublicSpeaker(site, "sam-rivera"))).not.toContain("sam@speaker.test");
      const [audit] = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "speaker.link_emailed"));
      expect(JSON.stringify(audit.metadata ?? {})).not.toContain("sam@speaker.test");

      // Approved details: the speaker hears, at the address the chair used.
      await tellSpeakerApproved(site, sam);
      const approved = fakeWorld().sent.at(-1)!;
      expect(approved).toMatchObject({ to: "sam@speaker.test", from: "noreply@platform.test", subject: "Your speaker page details are approved" });
      expect(approved.text).toContain(`https://${site.slug}.platform.test/speakers/sam-rivera`);
    });

    it("tells no speaker anything when the chair never emailed them", async () => {
      const { site, speaker } = await world();
      const sam = await speaker();
      await tellSpeakerApproved(site, sam);
      expect(fakeWorld().sent).toEqual([]);
    });

    it("stops a code 30 days after the last meeting, when the chair changes it, and when access is off", async () => {
      const { site, userId, meeting, speaker, attach, giveAccess, host } = await world();
      const sam = await speaker();
      await giveAccess(sam);
      const old = await meeting("old", day(-31));
      await attach(sam, old);
      expect((await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42")).state.message).toMatch(/stopped working/);
      expect((await speakerEntry(host, "sam-rivera"))?.state).toBe("expired");
      const recent = await meeting("recent", day(-29));
      await attach(sam, recent);
      const opened = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42");
      expect(opened.cookie).toBeDefined();
      expect(await speakerVisit(host, "sam-rivera", opened.cookie!.value)).not.toBeNull();

      // A new code: the old one and the visit it opened stop working.
      await setSpeakerCode({ siteId: site.id, id: sam, codeHash: await hashCode("fresh-code"), actorUserId: userId });
      expect(await speakerVisit(host, "sam-rivera", opened.cookie!.value)).toBeNull();
      expect((await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42")).cookie).toBeUndefined();
      const again = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "fresh-code");
      expect(again.cookie).toBeDefined();

      // Access off: closed, and the open visit ends.
      await setSpeakerAccess({ siteId: site.id, id: sam, on: false, actorUserId: userId });
      expect(await speakerVisit(host, "sam-rivera", again.cookie!.value)).toBeNull();
      expect((await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "fresh-code")).state.message).toMatch(/not open/);
      expect((await speakerEntry(host, "sam-rivera"))?.state).toBe("closed");
    });

    it("opens only that speaker's page with the cookie", async () => {
      const { speaker, giveAccess, host } = await world();
      const sam = await speaker("Sam Rivera");
      const dana = await speaker("Dana Lee");
      await giveAccess(sam);
      await giveAccess(dana, "river-42");
      const { cookie } = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42");
      expect(await speakerVisit(host, "sam-rivera", cookie!.value)).not.toBeNull();
      expect(await speakerVisit(host, "dana-lee", cookie!.value)).toBeNull();
      expect(await speakerVisit(host, "sam-rivera", undefined)).toBeNull();
      expect(await saveSelf(host, "dana-lee", cookie!.value, { talks: [], resources: [], videoLink: "", note: "Sneaky" }, true)).toMatchObject({ ok: false });
      const elsewhere = await world("bravo");
      expect(await speakerVisit(elsewhere.host, "sam-rivera", cookie!.value)).toBeNull();
      void dana;
    });

    it("keeps what the speaker sends off the page until the chair approves it, and emails the chair", async () => {
      const { site, userId, meeting, speaker, attach, publish, giveAccess, host } = await world();
      const sam = await speaker();
      await attach(sam, await meeting("soon", day(10)));
      await publish(sam);
      await giveAccess(sam);
      const { cookie } = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42");
      const visit = await speakerVisit(host, "sam-rivera", cookie!.value);
      const start = await selfView(visit!.site, visit!.record);
      expect(start.talks.map((talk) => talk.title)).toEqual(["Scaling without chaos", "Hiring your first leaders"]);
      expect(start.chairFirst).toBeTruthy();

      const upload = await uploadSelfFile(host, "sam-rivera", cookie!.value, pdf("handout.pdf"));
      expect(upload.ok).toBe(true);
      const fileId = upload.ok ? upload.resource.fileId! : "";
      const sent = {
        talks: [{ id: "talkone01", title: "Scaling without chaos", about: "A new description.", takeaways: ["One", "Two", "Three"] }],
        resources: [
          { kind: "file", id: "speak001", title: "Handout", fileId },
          { kind: "link", id: "speak002", title: "Tool", url: "https://tool.example.com" },
        ],
        videoLink: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        note: "Please use my new title.",
      };
      expect(await saveSelf(host, "sam-rivera", cookie!.value, sent, false)).toMatchObject({ ok: true, status: "saved" });
      expect(fakeWorld().sent).toHaveLength(0);
      expect((await listSpeakers(site))[0].status).toBe("published");
      expect(await saveSelf(host, "sam-rivera", cookie!.value, sent, true)).toMatchObject({ ok: true, status: "sent" });
      expect(fakeWorld().sent.map((mail) => mail.to).sort()).toEqual(["chair@alpha.test", "co@alpha.test"]);
      expect(fakeWorld().sent[0].subject).toBe("Sam Rivera sent details for their speaker page");

      // Not public, and not in the draft either.
      const before = await loadPublicSpeaker(site, "sam-rivera");
      expect(before?.talk?.about).toBe("The problem.\n\nThe session.");
      expect(before?.doc.resources).toEqual([]);
      const waiting = await loadSpeaker(site, sam);
      expect(waiting?.submission?.parts).toEqual(["talks", "resources", "video", "note"]);
      expect(waiting?.draft.resources).toEqual([]);

      await approveSubmission({ siteId: site.id, id: sam, parts: ["talks", "resources"], actorUserId: userId });
      await discardSubmission({ siteId: site.id, id: sam, parts: ["note"], actorUserId: userId });
      const partly = await loadSpeaker(site, sam);
      expect(partly?.submission?.parts).toEqual(["video"]);
      expect(partly?.draft.talks[0]).toMatchObject({ about: "A new description.", summary: "What to do when growth outruns the team." });
      expect(partly?.draft.resources.map((resource) => [resource.title, resource.addedBy])).toEqual([
        ["Handout", "speaker"],
        ["Tool", "speaker"],
      ]);
      // Still not public until the chair publishes.
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.doc.resources).toEqual([]);

      await approveSubmission({ siteId: site.id, id: sam, parts: ["video"], actorUserId: userId });
      const done = await loadSpeaker(site, sam);
      expect(done?.submission).toBeNull();
      expect(done?.draft.video?.videoId).toBe("dQw4w9WgXcQ");
      expect(done?.draft.showVideo).toBe(true);
      await publish(sam);
      expect((await loadPublicSpeaker(site, "sam-rivera"))?.doc.resources).toHaveLength(2);
    });

    it("refuses a speaker's upload that is not a resource file, and any work without the cookie", async () => {
      const { speaker, giveAccess, host } = await world();
      await giveAccess(await speaker());
      const { cookie } = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42");
      expect(await uploadSelfFile(host, "sam-rivera", cookie!.value, png())).toEqual({ ok: false, message: expect.stringMatching(/not accepted/) });
      expect((await uploadSelfFile(host, "sam-rivera", "forged", pdf())).ok).toBe(false);
      expect((await saveSelf(host, "sam-rivera", null, { talks: [], resources: [], videoLink: "", note: "" }, false)).ok).toBe(false);
    });
  });

  describe("requests from a speaker page", () => {
    it("puts a guest on the board from the speaker page, with the meeting, and tells the chosen chairs", async () => {
      const { site, chair, meeting, speaker, attach, publish, values, userId, host } = await world();
      const soon = await meeting("soon", day(10));
      const sam = await speaker("Sam Rivera");
      await saveSpeaker({ siteId: site.id, id: sam, values: await values(sam, { next: { seat: true, meetingLink: true, interview: true, sendTo: [chair.member.id] } }), actorUserId: userId });
      await attach(sam, soon);
      await publish(sam);
      const result = await submitSpeakerRequest(host, "10.1.1.1", requestForm("sam-rivera"));
      expect(result).toEqual({ state: { status: "sent", sentAt: expect.any(Number) }, handOff: null });
      const board = await loadBoard(site.id);
      const card = board.cards[0];
      expect(card.sourceLabel).toBe("Speaker page · Sam Rivera");
      const person = await loadPerson(site.id, card.id);
      expect(person?.kind).toBe("guest");
      const lead = await platformDb().select().from(schema.leads).where(eq(schema.leads.id, card.id));
      expect(lead[0].meetingPageId).toBe(soon);
      expect(teamMail().map((mail) => mail.to)).toEqual(["chair@alpha.test"]);
      expect(fakeWorld().sent.filter((mail) => mail.subject === "We have your request for a guest seat")).toHaveLength(1);
    });

    it("asks for every field, protects the form, and after the meeting takes a CEO interview and hands off to the booking link", async () => {
      const { site, meeting, speaker, attach, publish, host } = await world();
      const sam = await speaker();
      await attach(sam, await meeting("past", day(-2)));
      await publish(sam);
      const missing = await submitSpeakerRequest(host, "10.1.1.2", requestForm("sam-rivera", { company: "", consent: "" }));
      expect(Object.keys(missing.state.errors ?? {}).sort()).toEqual(["company", "consent"]);
      const robot = await submitSpeakerRequest(host, "10.1.1.2", requestForm("sam-rivera", { website: "spam" }));
      expect(robot.state.status).toBe("sent");
      expect((await loadBoard(site.id)).cards).toHaveLength(0);

      const sent = await submitSpeakerRequest(host, "10.1.1.2", requestForm("sam-rivera"));
      expect(sent.state.status).toBe("sent");
      const card = (await loadBoard(site.id)).cards[0];
      expect((await loadPerson(site.id, card.id))?.kind).toBe("lead");
      for (let count = 1; count < RATE_LIMIT.max; count += 1) await submitSpeakerRequest(host, "10.1.1.2", requestForm("sam-rivera"));
      expect((await submitSpeakerRequest(host, "10.1.1.2", requestForm("sam-rivera"))).state.message).toMatch(/Too many/);
    });

    it("takes nothing for an unknown or unpublished speaker, or another site's speaker", async () => {
      const { speaker, host } = await world();
      await speaker();
      expect((await submitSpeakerRequest(host, "10.1.1.3", requestForm("sam-rivera"))).state.status).toBe("error");
      expect((await submitSpeakerRequest(host, "10.1.1.3", requestForm("nobody"))).state.status).toBe("error");
      const other = await world("bravo");
      expect((await submitSpeakerRequest(other.host, "10.1.1.3", requestForm("sam-rivera"))).state.status).toBe("error");
    });

    it("puts a CEO interview request from a speaker page down to that speaker, looked up on the server", async () => {
      const { site, speaker, publish, host } = await world();
      await publish(await speaker());
      const form = new FormData();
      for (const [name, value] of Object.entries({
        from: "speaker-sam-rivera",
        name: "Lena Lead",
        email: "lena@example.com",
        phone: "404 555 0100",
        company: "Lead Co",
        title: "CEO",
        employees: "1 to 10",
        revenue: "Under $1M",
        message: "",
        consent: "yes",
        website: "",
      }))
        form.set(name, value);
      await submitInterviewRequest(host, "10.2.2.2", form);
      form.set("from", "speaker-nobody-here");
      form.set("email", "other@example.com");
      await submitInterviewRequest(host, "10.2.2.3", form);
      const labels = (await loadBoard(site.id)).cards.map((card) => card.sourceLabel);
      expect(labels.sort()).toEqual(["Speaker page", "Speaker page · Sam Rivera"]);
    });
  });

  describe("the site's Speakers page", () => {
    it("lists published speakers set to show, coming up first, with past speakers unless hidden", async () => {
      const { site, userId, meeting, speaker, attach, publish, values } = await world();
      const soon = await meeting("soon", day(10));
      const past = await meeting("past", day(-20));
      const later = await meeting("later", day(30));
      const sam = await speaker("Sam Rivera");
      const dana = await speaker("Dana Lee");
      const hidden = await speaker("Hidden Person");
      const draft = await speaker("Draft Person");
      await attach(sam, later);
      await attach(dana, past);
      await attach(hidden, soon);
      void draft;
      await saveSpeaker({ siteId: site.id, id: hidden, values: await values(hidden, { options: { talks: true, links: true, location: false, keepUp: true, list: false } }), actorUserId: userId });
      for (const id of [sam, dana, hidden]) await publish(id);
      const list = await loadSpeakerList(site);
      expect(list.coming.map((card) => card.name)).toEqual(["Sam Rivera"]);
      expect(list.past.map((card) => [card.name, card.talkTitle])).toEqual([["Dana Lee", "Scaling without chaos"]]);
      expect(list.past[0].date).toMatch(/^[A-Z][a-z]+ \d{4}$/);
      expect(list.showPast).toBe(true);
      expect(await loadShowPast(site.id)).toBe(true);
      await setShowPast({ siteId: site.id, on: false, actorUserId: userId });
      expect((await loadSpeakerList(site)).showPast).toBe(false);
    });
  });

  describe("switches, roles and other sites", () => {
    it("gives the screen to a chair, to an assistant only with the grant, and to nobody once Speaker pages is off", async () => {
      const { site, chair } = await world();
      const plain = await makeMember(site.id, "assistant", "plain@alpha.test");
      const granted = await makeMember(site.id, "assistant", "granted@alpha.test", ["meetings.edit", "speakers.edit"]);
      const viewer = (user: { id: string; email: string }, member: { id: string; role: "chair" | "assistant"; capabilities: string[] | null }) => ({
        userId: user.id,
        email: user.email,
        name: user.email,
        isSuperAdmin: false,
        memberships: [{ memberId: member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: member.role, capabilities: member.capabilities }],
      });
      const can = async (who: ReturnType<typeof viewer>) => makeSiteContext(who, site, await getSiteFeatures(site.id))?.can("speakers.edit") ?? false;
      const asChair = viewer(chair.user, { id: chair.member.id, role: "chair", capabilities: null });
      const asPlain = viewer(plain.user, { id: plain.member.id, role: "assistant", capabilities: null });
      const asGranted = viewer(granted.user, { id: granted.member.id, role: "assistant", capabilities: ["meetings.edit", "speakers.edit"] });
      expect(await can(asChair)).toBe(true);
      expect(await can(asPlain)).toBe(false);
      expect(await can(asGranted)).toBe(true);
      await switchOn(site.id, "speakers", false);
      expect(await can(asChair)).toBe(false);
      expect(await can(asGranted)).toBe(false);
    });

    it("shuts every public door while Speaker pages is off, and starts with pre-work off", async () => {
      const { site, meeting, speaker, attach, publish, giveAccess, host } = await world();
      const soon = await meeting("soon", day(10));
      const sam = await speaker();
      await attach(sam, soon);
      await publish(sam);
      await giveAccess(sam);
      expect((await getSiteFeatures(site.id)).isOn("speaker_prework")).toBe(false);
      const { cookie } = await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42");
      await switchOn(site.id, "speakers", false);
      expect((await submitSpeakerRequest(host, "10.3.3.3", requestForm("sam-rivera"))).state.status).toBe("error");
      expect((await enterSpeakerCode(host, "10.0.0.1", "sam-rivera", "river-42")).cookie).toBeUndefined();
      expect(await speakerVisit(host, "sam-rivera", cookie!.value)).toBeNull();
      expect(await speakerEntry(host, "sam-rivera")).toBeNull();
      const route = await resourceRoute(new Request(`http://${host}/speakers/sam-rivera/resources/res00001`), {
        params: Promise.resolve({ host, slug: "sam-rivera", id: "res00001" }),
      });
      expect(route.status).toBe(404);
    });

    it("keeps every speaker table to its own site", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      const theirs = await b.speaker("Bea Speaker");
      await b.attach(theirs, await b.meeting("b-day", day(10)));
      await b.giveAccess(theirs);
      await enterSpeakerCode(b.host, "10.0.0.1", "bea-speaker", "wrong-code");
      await setShowPast({ siteId: b.site.id, on: false, actorUserId: b.userId });
      await a.speaker("Ann Speaker");

      const seen = await siteDb(a.site.id, async (tx) => ({
        speakers: await tx.select().from(schema.speakers),
        attachments: await tx.select().from(schema.speakerAttachments),
        tries: await tx.select().from(schema.speakerAccessTries),
        settings: await tx.select().from(schema.speakerListSettings),
      }));
      expect(seen.speakers.map((row) => readDoc(row.draft).name)).toEqual(["Ann Speaker"]);
      expect(seen.attachments).toEqual([]);
      expect(seen.tries).toEqual([]);
      expect(seen.settings).toEqual([]);

      // Nothing of another site's can be read, changed or attached through this site's door.
      expect(await loadSpeaker(a.site, theirs)).toBeNull();
      expect(await loadPublicSpeaker(a.site, "bea-speaker")).toBeNull();
      expect(await speakerBySlug(a.site, "bea-speaker")).toBeNull();
      await removeSpeaker({ siteId: a.site.id, id: theirs, actorUserId: a.userId });
      expect(await loadSpeaker(b.site, theirs)).not.toBeNull();
      await expect(setSpeakerAccess({ siteId: a.site.id, id: theirs, on: false, actorUserId: a.userId })).rejects.toBeInstanceOf(SpeakerError);
      const theirMeeting = (await meetingChoices(b.site.id))[0].id;
      await expect(a.attach(await a.speaker("Other"), theirMeeting)).rejects.toThrow(/published meeting page/);
      await expect(
        siteDb(a.site.id, (tx) =>
          tx.insert(schema.speakers).values({ siteId: b.site.id, slug: "planted", draft: {}, membersKey: "k", accessSecret: "s" }),
        ),
      ).rejects.toThrow();
    });
  });
});
