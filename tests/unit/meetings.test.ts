import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { groupLink, loadTargets, mainButton } from "@/features/chair-page/targets";
import { submitInterviewRequest } from "@/features/interview/requests";
import { bookingHandOff, interviewPath, interviewSchema, interviewSource } from "@/features/interview/rules";
import { RATE_LIMIT, TOO_MANY } from "@/features/leads/protect";
import { loadBoard, loadPerson, setSeatConfirmed, type Actor } from "@/features/leads/store";
import { submitGuestRequest } from "@/features/meetings/requests";
import {
  agendaRows,
  draftProblems,
  formFields,
  guestRequestSchema,
  meetingSchema,
  NOBODY_GETS_REQUESTS,
  pillText,
  publishProblems,
  readDoc,
  startingDoc,
  suggestSlug,
  wordingFor,
  type MeetingDoc,
  type MeetingInput,
  type Program,
} from "@/features/meetings/rules";
import {
  isPast,
  listMeetings,
  loadMeeting,
  loadMeetingPreview,
  loadPrograms,
  loadPublicMeeting,
  MeetingError,
  publishMeeting,
  removeMeeting,
  saveMeeting,
  setTimeZone,
  takenPageNames,
  unpublishMeeting,
  upcomingMeetings,
} from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { profileSchema, saveProfile } from "@/features/settings/profile";
import { formatClock, formatDay, formatTimeRange, isTimeZone, todayIn, zonedInstant, zoneAbbreviation } from "@/features/time/zones";
import { makeSiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { loadProgramPdfs, programPdfHref, replaceSiteProgramPdf, restoreDefaultProgramPdf } from "@/server/program-pdfs";
import { saveUpload } from "@/server/files";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { makeGroup, makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const program = (id: string): Program => {
  const seed = PROGRAMS.find((candidate) => candidate.id === id)!;
  return { ...seed, exploreUrl: seed.url };
};
const CE = program("ce");
const TA = program("ta");
const CUSTOM = program("custom");
const KE = program("ke");
/** The fields added for Trusted Advisor groups, all off: a form as it was before they existed. */
const NEW_OFF = { profession: false, industries: false, idealClient: false, referredBy: false };

const pdf = (name = "overview.pdf") => new File([Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(256, 0x20)])], name, { type: "application/pdf" });

/** A date some days from today, as the site's own calendar sees it. */
const day = (offset: number, zone = "America/New_York") => todayIn(zone, new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

async function world(slug = "alpha") {
  const row = await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  expect(site.id).toBe(row.id);
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const coChair = await makeMember(site.id, "co_chair", `co@${slug}.test`);
  const actor: Actor = { userId: chair.user.id, name: "Ann Chair" };
  const chairIds = [chair.member.id, coChair.member.id];

  /** What the set-up screen sends for a page, with only what a test cares about changed. */
  const values = (type: Program, changes: Partial<MeetingDoc> = {}): MeetingInput =>
    meetingSchema.parse({ ...startingDoc(type, chairIds), slug: "guest-day", date: day(10), startTime: "08:00", endTime: "16:00", guestSeats: 4, ...changes });
  const save = (type: Program, changes: Partial<MeetingDoc> = {}, id: string | null = null) =>
    saveMeeting({ siteId: site.id, id, values: values(type, changes), actorUserId: chair.user.id });
  const publish = (id: string) => publishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
  const published = async (type: Program, changes: Partial<MeetingDoc> = {}) => {
    const id = await save(type, changes);
    await publish(id);
    return id;
  };
  return { site, chair, coChair, actor, chairIds, values, save, publish, published, host: `${slug}.platform.test` };
}

async function refusal(work: Promise<unknown>): Promise<Record<string, string>> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MeetingError);
  return (error as MeetingError).errors;
}

/** What a visitor types into the guest request form. */
function guestForm(slug: string, changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    meeting: slug,
    name: "Gia Guest",
    email: "gia@example.com",
    phone: "(404) 555-0100",
    company: "Guest Co",
    title: "CEO",
    employees: "11 to 50",
    revenue: "$5M to $20M",
    message: "Looking forward to it.",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

describe("a meeting page's rules, on their own", () => {
  it("fills a new page in from its type: wording, every section but Location, everyone told, everything asked", () => {
    const doc = startingDoc(CE, ["m1", "m2"]);
    expect(doc).toMatchObject({
      programId: "ce",
      headline: "Join us as a guest at our next Chief Executive group meeting",
      lead: CE.lead,
      who: "CEOs, presidents and founders of companies with $5M or more in annual revenue.",
      format: "Members meet for 12 full-day peer advisory meetings a year, with one-to-one coaching from the Chair.",
      sections: { location: false, about: true, agenda: true, speaker: true, program: true, chair: true },
      sendTo: ["m1", "m2"],
      ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true, ...NEW_OFF },
    });
    expect(doc.agenda.map((item) => item.text)).toEqual(["Welcome and introductions", "Speaker workshop", "Issue processing with the group", "Wrap-up and next steps"]);
    // A custom event has a headline and nothing else of its own: the bracketed lines in the drawing are hints.
    expect(wordingFor(CUSTOM)).toEqual({ headline: "Join us at our next event", lead: "", who: "", format: "" });
    expect(pillText(CE)).toBe("Chief Executive · Guest invitation");
    expect(pillText(CUSTOM)).toBe("Event invitation");
    expect(suggestSlug(CE, "2026-03-12")).toBe("chief-executive-march-2026");
    expect(suggestSlug(CUSTOM, "")).toBe("custom-event");
  });

  it("reads whatever was stored into a whole page", () => {
    expect(readDoc(null)).toMatchObject({ programId: "custom", headline: "", date: "", guestSeats: null, agenda: [], sendTo: [] });
    const odd = readDoc({ programId: "ce", date: "2026-02-31", startTime: "25:00", guestSeats: -3, attend: "by boat", agenda: [{ time: "9am", text: "Hello" }, { text: "" }, "nonsense"], sendTo: ["a", 7] });
    expect(odd).toMatchObject({ date: "", startTime: "", guestSeats: null, attend: "in_person", agenda: [{ time: "", text: "Hello" }], sendTo: ["a"] });
    expect(odd.sections.location).toBe(false);
  });

  it("names what must be right before a page is saved, and before it is published", () => {
    const base = { ...startingDoc(CE, ["m1"]), slug: "guest-day" };
    expect(draftProblems(base)).toEqual({});
    expect(draftProblems({ ...base, headline: "" })).toEqual({ headline: "Enter a page headline." });
    expect(draftProblems({ ...base, slug: "" })).toEqual({ slug: "Enter a short page name, such as march-guest-day." });
    expect(draftProblems({ ...base, slug: "Guest Day!" }).slug).toContain("lowercase letters");
    expect(draftProblems({ ...base, startTime: "16:00", endTime: "08:00" })).toEqual({ endTime: "The end time must be after the start time." });

    // A draft may have no date. A published page always shows one.
    expect(publishProblems(base)).toEqual({ date: "Choose the meeting's date. A meeting page always shows its date." });
    const dated = { ...base, date: "2026-03-12" };
    expect(publishProblems(dated)).toEqual({});
    expect(publishProblems({ ...dated, sections: { ...dated.sections, location: true } })).toEqual({
      where: "Enter the venue address or Zoom link, or switch Location off.",
    });
    expect(publishProblems({ ...dated, sendTo: [] })).toEqual({ sendTo: NOBODY_GETS_REQUESTS });
  });

  it("asks a guest only for what the chair ticked, and for annual revenue only when the program asks too", () => {
    const all = startingDoc(CE, []);
    expect(formFields(all, CE)).toEqual({ phone: true, company: true, title: true, employees: true, revenue: true, message: true, ...NEW_OFF, firm: false });
    // Ticked, but the Key Executive program does not ask for revenue.
    expect(formFields(all, KE).revenue).toBe(false);
    // The program asks, but the chair unticked it.
    expect(formFields({ ask: { ...all.ask, revenue: false } }, CE).revenue).toBe(false);
    expect(formFields({ ask: { phone: false, company: false, title: false, employees: false, revenue: false, message: false, ...NEW_OFF } }, CE)).toEqual({
      phone: false,
      company: false,
      title: false,
      employees: false,
      revenue: false,
      message: false,
      ...NEW_OFF,
      firm: false,
    });
  });

  it("checks a guest request against the fields its page asks for", () => {
    const full = guestRequestSchema({ phone: true, company: true, title: true, employees: true, revenue: true, message: true, ...NEW_OFF, firm: false });
    const good = { name: " Gia  Guest ", email: "Gia@Example.com", phone: "404-555-0100", company: "Guest Co", title: "CEO", employees: "11 to 50", revenue: "Under $1M", message: "", consent: "yes" };
    expect(full.parse(good)).toMatchObject({ name: "Gia Guest", email: "gia@example.com", message: "" });

    const errors = (input: Record<string, string>, schema = full) => {
      const parsed = schema.safeParse(input);
      return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]));
    };
    expect(errors({ ...good, name: "", email: "", phone: "", company: "", title: "", employees: "", revenue: "", consent: "" })).toEqual({
      name: "Enter your full name.",
      email: "Enter your email address.",
      phone: "Enter your mobile phone number.",
      company: "Enter your company.",
      title: "Enter your title.",
      employees: "Choose the number of employees.",
      revenue: "Choose the annual revenue.",
      consent: "Tick the box to agree to be contacted. We cannot take your request without it.",
    });
    expect(errors({ ...good, email: "gia@", employees: "A few", phone: "12" })).toEqual({
      email: "Enter an email address, such as name@company.com.",
      phone: "Enter a phone number with its area code.",
      employees: "Choose the number of employees.",
    });

    // A page that asks only for a name and an email needs nothing else, and keeps nothing else.
    const bare = guestRequestSchema({ phone: false, company: false, title: false, employees: false, revenue: false, message: false, ...NEW_OFF, firm: false });
    expect(bare.parse({ name: "Gia Guest", email: "gia@example.com", consent: "yes", phone: "smuggled", revenue: "A lot", message: "x" })).toEqual({
      name: "Gia Guest",
      email: "gia@example.com",
      phone: "",
      company: "",
      title: "",
      employees: "",
      revenue: "",
      profession: "",
      industries: [],
      idealClient: "",
      referredBy: "",
      message: "",
      consent: "yes",
    });
    expect(errors({ name: "Gia Guest", email: "gia@example.com", consent: "on" }, bare)).toHaveProperty("consent");
  });

  it("prints the agenda with the meeting's own start and end where a line has no time", () => {
    const doc = { startTime: "08:00", endTime: "16:30", agenda: [{ time: "", text: "Welcome" }, { time: "10:15", text: "Speaker" }, { time: "", text: "Lunch" }, { time: "", text: "Wrap-up" }] };
    expect(agendaRows(doc)).toEqual([
      { time: "8:00 AM", text: "Welcome" },
      { time: "10:15 AM", text: "Speaker" },
      { time: "", text: "Lunch" },
      { time: "4:30 PM", text: "Wrap-up" },
    ]);
    expect(agendaRows({ startTime: "08:00", endTime: "16:30", agenda: [{ time: "", text: "Only line" }] })).toEqual([{ time: "8:00 AM", text: "Only line" }]);
    expect(agendaRows({ startTime: "", endTime: "", agenda: [{ time: "", text: "Welcome" }] })).toEqual([{ time: "", text: "Welcome" }]);
  });

  it("knows the site's time zone: the day's name, the zone's name on that day, and what today is there", () => {
    expect(isTimeZone("America/New_York")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(formatDay("2026-03-12")).toBe("Thursday, March 12, 2026");
    expect(formatDay("2026-02-30")).toBe("");
    expect(formatClock("00:05")).toBe("12:05 AM");
    expect(formatClock("12:00")).toBe("12:00 PM");
    expect(formatClock("16:30")).toBe("4:30 PM");
    // The zone is named for the day of the meeting: standard time in January, daylight time in July.
    expect(formatTimeRange("2026-01-15", "08:00", "16:00", "America/New_York")).toBe("8:00 AM to 4:00 PM EST");
    expect(formatTimeRange("2026-07-15", "08:00", "16:00", "America/New_York")).toBe("8:00 AM to 4:00 PM EDT");
    expect(formatTimeRange("2026-07-15", "08:00", "", "America/Chicago")).toBe("8:00 AM CDT");
    expect(formatTimeRange("2026-07-15", "", "", "America/Chicago")).toBe("");
    expect(zoneAbbreviation("2026-07-15", "08:00", "America/Los_Angeles")).toBe("PDT");
    expect(zonedInstant("2026-07-15", "08:00", "America/New_York").toISOString()).toBe("2026-07-15T12:00:00.000Z");
    expect(zonedInstant("2026-01-15", "08:00", "America/New_York").toISOString()).toBe("2026-01-15T13:00:00.000Z");
    // 03:30 UTC on the 2nd is still the 1st in New York, and already the 2nd in London.
    const moment = new Date("2026-03-02T03:30:00Z");
    expect(todayIn("America/New_York", moment)).toBe("2026-03-01");
    expect(todayIn("Europe/London", moment)).toBe("2026-03-02");
    expect(isPast("2026-03-01", "America/New_York", moment)).toBe(false);
    expect(isPast("2026-03-01", "Europe/London", moment)).toBe(true);
    expect(isPast("", "Europe/London", moment)).toBe(false);
  });

  it("says where an interview request came from, and hands a visitor to Calendly with their name and email", () => {
    expect(interviewSource("chair")).toEqual({ from: "chair", source: "chair" });
    expect(interviewSource("meeting")).toEqual({ from: "meeting", source: "meeting" });
    expect(interviewSource(undefined)).toEqual({ from: "front", source: "front" });
    expect(interviewSource("Landing page · Anything I like")).toEqual({ from: "front", source: "front" });
    expect(interviewPath("/interview", "front")).toBe("/interview");
    expect(interviewPath("/interview", "chair")).toBe("/interview?from=chair");

    const visitor = { name: "Lena O'Lead", email: "lena+ceo@example.com" };
    expect(bookingHandOff("https://calendly.com/gus/15-minute-call", visitor)).toBe(
      "https://calendly.com/gus/15-minute-call?name=Lena+O%27Lead&email=lena%2Bceo%40example.com",
    );
    expect(bookingHandOff("https://calendly.com/gus/call?month=2026-03", visitor)).toContain("month=2026-03&name=Lena");
    // Any other booking tool gets the link as the chair wrote it.
    expect(bookingHandOff("https://booking.example.com/gus", visitor)).toBe("https://booking.example.com/gus");
    expect(bookingHandOff("https://notcalendly.com/gus", visitor)).toBe("https://notcalendly.com/gus");
    // Never anywhere but a web address.
    for (const bad of ["javascript:alert(1)", "data:text/html,hi", "//evil.example/x", "/dashboard", "https://user:pass@calendly.com/gus", "not a link"]) {
      expect(bookingHandOff(bad, visitor), bad).toBeNull();
    }

    expect(interviewSchema.safeParse({ name: "Lena Lead", email: "lena@example.com", phone: "404 555 0100", company: "Lead Co", title: "CEO", employees: "1 to 10", revenue: "Under $1M", message: "", consent: "yes" }).success).toBe(true);
    expect(interviewSchema.safeParse({ name: "Lena Lead", email: "lena@example.com", phone: "404 555 0100", company: "Lead Co", title: "CEO", employees: "1 to 10", revenue: "Under $1M", message: "", consent: "" }).success).toBe(false);
  });
});

describe("group meeting pages", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  it("offers the eight meeting types in the platform's order", async () => {
    const { site } = await world();
    const programs = await loadPrograms(site.id);
    expect(programs.map((type) => type.short)).toEqual([
      "Chief Executive",
      "Small Business",
      "Trusted Advisor",
      "Key Executive",
      "Advancing Leader",
      "Emerging Leader",
      "Vistage Inside",
      "Custom event",
    ]);
    // Trusted Advisor pages start without it, and their chair can tick it.
    expect(programs.filter((type) => type.askRevenue).map((type) => type.id)).toEqual(["ce", "sb", "ta"]);
    expect(programs.filter((type) => !type.hasProgram).map((type) => type.id)).toEqual(["custom"]);
  });

  it("keeps a saved page a draft: listed for the chair, not found for visitors, until it is published", async () => {
    const { site, save, publish } = await world();
    const id = await save(CE);
    expect(await listMeetings(site.id)).toMatchObject([{ id, type: "Chief Executive", slug: "guest-day", status: "draft", hasChanges: false }]);
    expect(await loadPublicMeeting(site, "guest-day")).toBeNull();
    // The private preview shows the draft all the same.
    expect((await loadMeetingPreview(site, id))?.doc.headline).toBe(CE.headline);

    expect(await publish(id)).toEqual({ slug: "guest-day" });
    const live = await loadPublicMeeting(site, "guest-day");
    expect(live).toMatchObject({ id, slug: "guest-day", seatsLeft: 4, isPast: false, program: { id: "ce", hasProgram: true } });
    expect((await listMeetings(site.id))[0]).toMatchObject({ status: "published", hasChanges: false });
    expect(await loadPublicMeeting(site, "another-page")).toBeNull();
    expect(await loadPublicMeeting(site, "Guest Day; drop table")).toBeNull();
  });

  it("changes what visitors see only on publish, the page name included", async () => {
    const { site, save, publish, published } = await world();
    const id = await published(CE);
    await save(CE, { headline: "A new headline", slug: "spring-guest-day", guestSeats: 9 }, id);

    // Saved, and visitors still get the page as it was published, at the address it was published at.
    expect((await loadMeeting(site.id, id))?.hasChanges).toBe(true);
    expect((await listMeetings(site.id))[0]).toMatchObject({ slug: "guest-day", headline: "A new headline", hasChanges: true });
    expect((await loadPublicMeeting(site, "guest-day"))?.doc).toMatchObject({ headline: CE.headline, guestSeats: 4 });
    expect(await loadPublicMeeting(site, "spring-guest-day")).toBeNull();

    await publish(id);
    expect(await loadPublicMeeting(site, "guest-day")).toBeNull();
    expect((await loadPublicMeeting(site, "spring-guest-day"))?.doc).toMatchObject({ headline: "A new headline", guestSeats: 9 });
  });

  it("will not publish without a date, a venue when Location is on, or someone to send requests to", async () => {
    const { site, save, publish } = await world();
    const id = await save(CE, { date: "", sendTo: [], sections: { ...startingDoc(CE, []).sections, location: true } });
    expect(await refusal(publish(id))).toEqual({
      date: "Choose the meeting's date. A meeting page always shows its date.",
      where: "Enter the venue address or Zoom link, or switch Location off.",
      sendTo: NOBODY_GETS_REQUESTS,
    });
    expect((await loadMeeting(site.id, id))?.status).toBe("draft");
    expect(await loadPublicMeeting(site, "guest-day")).toBeNull();
    expect(await refusal(save(CE, { headline: "" }))).toHaveProperty("headline");
  });

  it("keeps every page name unique on the site, counting names waiting in drafts", async () => {
    const a = await world("alpha");
    const first = await a.published(CE);
    expect(await refusal(a.save(TA))).toEqual({ slug: "Another meeting page on this site already uses that page name. Choose another." });
    const second = await a.save(TA, { slug: "advisors-day" });

    // The first page's draft now wants a new name: nobody else may take it, or the name it still answers on.
    await a.save(CE, { slug: "moving-here" }, first);
    expect(await refusal(a.save(TA, { slug: "moving-here" }, second))).toHaveProperty("slug");
    expect(await refusal(a.save(TA, { slug: "guest-day" }, second))).toHaveProperty("slug");
    expect((await takenPageNames(a.site.id, second)).sort()).toEqual(["guest-day", "moving-here"]);

    // Another site is free to use the same name.
    const b = await world("bravo");
    await b.published(CE);
    expect((await loadPublicMeeting(b.site, "guest-day"))?.id).not.toBe(first);
  });

  it("only sends requests to the site's chairs and to assistants who can use Guests & leads, and drops empty agenda lines", async () => {
    const { site, chair, save } = await world();
    const assistant = await makeMember(site.id, "assistant", "assistant@alpha.test");
    const noBoard = await makeMember(site.id, "assistant", "pages-only@alpha.test", ["meetings.edit"]);
    const id = await save(CE, {
      sendTo: [chair.member.id, assistant.member.id, noBoard.member.id, crypto.randomUUID()],
      agenda: [{ time: "08:00", text: "Welcome" }, { time: "", text: "   " }, { time: "", text: "Wrap-up" }],
    });
    const doc = (await loadMeeting(site.id, id))!.draft;
    expect(doc.sendTo).toEqual([chair.member.id, assistant.member.id]);
    expect(doc.agenda).toEqual([{ time: "08:00", text: "Welcome" }, { time: "", text: "Wrap-up" }]);
  });

  it("does not use About the program for a custom event, and has no program wording to add", async () => {
    const { site, save, publish } = await world();
    const id = await save(CUSTOM, { headline: "Leadership breakfast", lead: "A morning with local owners." });
    await publish(id);
    const live = await loadPublicMeeting(site, "guest-day");
    expect(live?.doc.sections.program).toBe(false);
    expect(live?.program).toMatchObject({ hasProgram: false, askRevenue: false });
    expect(live?.fields.revenue).toBe(false);
    expect(live?.doc).toMatchObject({ who: "", format: "" });
  });

  it("stays up once its day has passed, without taking requests", async () => {
    const { site, published, host } = await world();
    await published(CE, { date: day(-1) });
    const live = await loadPublicMeeting(site, "guest-day");
    expect(live?.isPast).toBe(true);
    expect((await listMeetings(site.id))[0].status).toBe("published");
    expect(await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day"))).toMatchObject({
      status: "error",
      message: "This meeting is no longer taking guest requests.",
    });
    expect((await loadBoard(site.id)).cards).toEqual([]);
  });

  it("uses the site's time zone to decide what is past", async () => {
    const { site, save, publish, actor } = await world();
    const moment = new Date("2026-03-02T03:30:00Z");
    const id = await save(CE, { date: "2026-03-01" });
    await publish(id);
    expect((await loadPublicMeeting(site, "guest-day", moment))?.isPast).toBe(false);
    await setTimeZone({ siteId: site.id, timeZone: "Europe/London", actorUserId: actor.userId });
    const moved = (await findSiteBySlug("alpha"))!;
    expect(moved.timeZone).toBe("Europe/London");
    expect((await loadPublicMeeting(moved, "guest-day", moment))?.isPast).toBe(true);
    await expect(setTimeZone({ siteId: site.id, timeZone: "Mars/Olympus", actorUserId: actor.userId })).rejects.toBeInstanceOf(MeetingError);
  });

  it("can be taken down and removed, and the people who asked about it stay on the board", async () => {
    const { site, chair, published, host } = await world();
    const id = await published(CE);
    expect((await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day"))).status).toBe("sent");

    await unpublishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
    expect(await loadPublicMeeting(site, "guest-day")).toBeNull();
    expect((await loadMeeting(site.id, id))?.status).toBe("draft");

    await removeMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
    expect(await listMeetings(site.id)).toEqual([]);
    const board = await loadBoard(site.id);
    expect(board.cards.map((card) => card.name)).toEqual(["Gia Guest"]);
    expect((await loadPerson(site.id, board.cards[0].id))?.meeting).toBeNull();
  });

  describe("a guest request", () => {
    it("puts a guest on the board in the first stage, tied to the meeting, and emails everyone the page names", async () => {
      const { site, chair, published, host } = await world();
      const id = await published(CE, { sendTo: [chair.member.id] });

      const state = await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day"));
      expect(state.status).toBe("sent");

      const board = await loadBoard(site.id);
      expect(board.cards).toHaveLength(1);
      expect(board.cards[0]).toMatchObject({
        kind: "guest",
        stageId: board.stages[0].id,
        name: "Gia Guest",
        company: "Guest Co",
        source: "meeting",
        sourceLabel: "Group meeting page · Chief Executive",
        programId: "ce",
        employees: "11 to 50",
        revenue: "$5M to $20M",
      });
      const person = await loadPerson(site.id, board.cards[0].id);
      expect(person).toMatchObject({
        email: "gia@example.com",
        phone: "(404) 555-0100",
        title: "CEO",
        message: "Looking forward to it.",
        group: "Chief Executive",
        seatConfirmed: false,
        meeting: { id, headline: CE.headline, slug: "guest-day", published: true },
      });
      expect(board.groups).toEqual([{ id: "ce", short: "Chief Executive" }]);

      // Only the chair was ticked under "Send requests to": the co-chair gets nothing.
      const logged = await platformDb().select().from(schema.emailLog);
      expect(logged.map((row) => [row.kind, row.toEmail, row.fromEmail, row.replyTo, row.subject])).toEqual([
        ["lead.new", "chair@alpha.test", "noreply@platform.test", "gia@example.com", "New guest request: Gia Guest"],
        ["request.confirmation_seat", "gia@example.com", "noreply@platform.test", null, "We have your request for a guest seat"],
      ]);
      expect(fakeWorld().sent).toHaveLength(2);
      // The guest hears from the chair the form named. The date is said; the place is not.
      const thanks = fakeWorld().sent[1];
      expect(thanks.text).toContain("Hello Gia,");
      expect(thanks.text).toMatch(/Thank you for asking for a guest seat at .+, \w+day, \w+ \d{1,2}, \d{4}\./);
      expect(thanks.text).toContain(" will be in touch to confirm your seat.");
      expect(thanks.text).toContain(`https://${host}/meetings/`);
      expect(thanks.html).toContain(">See the meeting</a>");
      expect(thanks.text).not.toMatch(/Location|Where/);
    });

    it("is checked on the server against the fields the page asks for, and keeps what was typed", async () => {
      const { site, published, host } = await world();
      await published(KE, { ask: { phone: false, company: true, title: false, employees: true, revenue: true, message: false, ...NEW_OFF } });

      const bad = await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { name: "", email: "nope", company: "", employees: "", consent: "" }));
      expect(bad).toMatchObject({
        status: "error",
        message: "Your request was not sent yet. Check the fields marked below.",
        errors: {
          name: "Enter your full name.",
          email: "Enter an email address, such as name@company.com.",
          company: "Enter your company.",
          employees: "Choose the number of employees.",
          consent: "Tick the box to agree to be contacted. We cannot take your request without it.",
        },
      });
      // Phone, title and message are not asked; revenue is ticked but this program does not ask for it.
      expect(Object.keys(bad.errors ?? {}).sort()).toEqual(["company", "consent", "email", "employees", "name"]);
      expect(bad.values).toMatchObject({ email: "nope", title: "CEO" });
      expect((await loadBoard(site.id)).cards).toEqual([]);
      expect(await platformDb().select().from(schema.emailLog)).toEqual([]);

      // Sent properly, only the asked fields are kept: nothing smuggled in is stored.
      expect((await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day"))).status).toBe("sent");
      const [row] = await platformDb().select().from(schema.leads);
      expect(row).toMatchObject({ name: "Gia Guest", company: "Guest Co", employees: "11 to 50", phone: null, title: null, revenue: null, message: null });
    });

    it("from a robot that fills in the hidden field looks accepted and does nothing", async () => {
      const { site, published, host } = await world();
      await published(CE);
      const state = await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { website: "https://spam.example" }));
      expect(state.status).toBe("sent");
      expect((await loadBoard(site.id)).cards).toEqual([]);
      expect(await platformDb().select().from(schema.emailLog)).toEqual([]);
      expect(await platformDb().select().from(schema.publicFormHits)).toEqual([]);
    });

    it("is refused once one address has sent its share, and counted only when it was a good request", async () => {
      const { site, published, host } = await world();
      await published(CE);
      // Mistakes do not use up the allowance.
      for (let tries = 0; tries < 8; tries += 1) {
        expect((await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { email: "" }))).status).toBe("error");
      }
      for (let sent = 0; sent < RATE_LIMIT.max; sent += 1) {
        expect((await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { name: `Guest ${sent}` }))).status).toBe("sent");
      }
      const refused = await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { name: "One Too Many" }));
      expect(refused).toMatchObject({ status: "error", message: TOO_MANY });
      expect(refused.values?.name).toBe("One Too Many");
      expect((await loadBoard(site.id)).cards).toHaveLength(RATE_LIMIT.max);
      // Somebody else, somewhere else, is not held back.
      expect((await submitGuestRequest(host, "198.51.100.7", guestForm("guest-day", { name: "Other Visitor" }))).status).toBe("sent");
    });

    it("is refused for a draft, an unknown page, another site's page, and when Group meeting pages is switched off", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      await a.save(CE, { slug: "draft-day" });
      await b.published(CE, { slug: "bravo-day" });
      const closed = { status: "error", message: "This meeting is no longer taking guest requests." };

      expect(await submitGuestRequest(a.host, "203.0.113.9", guestForm("draft-day"))).toMatchObject(closed);
      expect(await submitGuestRequest(a.host, "203.0.113.9", guestForm("no-such-page"))).toMatchObject(closed);
      // Site B's page, asked for at site A's address.
      expect(await submitGuestRequest(a.host, "203.0.113.9", guestForm("bravo-day"))).toMatchObject(closed);
      expect(await submitGuestRequest("nobody.example.org", "203.0.113.9", guestForm("bravo-day"))).toMatchObject(closed);

      await switchOn(b.site.id, "meetings", false);
      expect(await submitGuestRequest(b.host, "203.0.113.9", guestForm("bravo-day"))).toMatchObject(closed);
      expect((await loadBoard(a.site.id)).cards).toEqual([]);
      expect((await loadBoard(b.site.id)).cards).toEqual([]);

      await switchOn(b.site.id, "meetings", true);
      expect((await submitGuestRequest(b.host, "203.0.113.9", guestForm("bravo-day"))).status).toBe("sent");
      expect((await loadBoard(b.site.id)).cards).toHaveLength(1);
      expect((await loadBoard(a.site.id)).cards).toEqual([]);
    });

    it("still reaches the chair and the records while Guests & leads is switched off", async () => {
      const { site, published, host } = await world();
      await published(CE);
      await switchOn(site.id, "leads", false);
      expect((await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day"))).status).toBe("sent");
      expect(await platformDb().select().from(schema.leads)).toHaveLength(1);
      expect((await platformDb().select().from(schema.emailLog)).map((row) => row.toEmail).sort()).toEqual(["chair@alpha.test", "co@alpha.test", "gia@example.com"]);
    });
  });

  it("counts guest seats left as the page's seats less the guests whose seat is confirmed", async () => {
    const { site, actor, published, host } = await world();
    await published(CE, { guestSeats: 2 });
    for (const name of ["First Guest", "Second Guest", "Third Guest"]) {
      await submitGuestRequest(host, "203.0.113.9", guestForm("guest-day", { name }));
    }
    const ids = Object.fromEntries((await loadBoard(site.id)).cards.map((card) => [card.name, card.id]));
    const left = async () => (await loadPublicMeeting(site, "guest-day"))?.seatsLeft;

    // A request alone takes no seat.
    expect(await left()).toBe(2);
    await setSeatConfirmed(site.id, ids["First Guest"], true, actor);
    expect(await left()).toBe(1);
    await setSeatConfirmed(site.id, ids["First Guest"], true, actor);
    expect(await left()).toBe(1);
    await setSeatConfirmed(site.id, ids["Second Guest"], true, actor);
    await setSeatConfirmed(site.id, ids["Third Guest"], true, actor);
    // More confirmed than there are seats never shows below zero.
    expect(await left()).toBe(0);
    await setSeatConfirmed(site.id, ids["Third Guest"], false, actor);
    await setSeatConfirmed(site.id, ids["Second Guest"], false, actor);
    expect(await left()).toBe(1);

    const person = await loadPerson(site.id, ids["First Guest"]);
    expect(person?.seatConfirmed).toBe(true);
    expect(person?.events[0]).toMatchObject({ type: "seat", note: "Seat confirmed", actorName: "Ann Chair" });

    // A page with no number of seats shows none.
    const { site: other, published: publishOther } = await world("bravo");
    await publishOther(CE, { guestSeats: null });
    expect((await loadPublicMeeting(other, "guest-day"))?.seatsLeft).toBeNull();
  });

  describe("the chair page's links to the next meeting", () => {
    it("lead to the soonest published meeting of the group's program that has not happened yet", async () => {
      const { site, chair, coChair, save, published } = await world();
      const features = await getSiteFeatures(site.id);
      const ceGroup = await makeGroup(site.id, { programId: "ce", internalName: "CE 42", chairIds: [chair.member.id] });
      const advisorsGroup = await makeGroup(site.id, { programId: "ta", internalName: "Advisors 7", chairIds: [coChair.member.id] });
      // A stored group by its type; a type with no group of the site's matches on its program alone.
      const group = (programId: string | null) => ({
        id: programId === "ce" ? ceGroup.id : programId === "ta" ? advisorsGroup.id : crypto.randomUUID(),
        programId,
        linksTo: "meeting" as const,
      });

      // Nothing published yet: no link anywhere.
      await save(CE, { slug: "ce-draft", date: day(3) });
      let targets = await loadTargets(site, features);
      expect(targets.nextMeetingForGroup(group("ce"))).toBeNull();
      expect(targets.nextMeetingForChair(chair.member.id)).toBeNull();

      await published(CE, { slug: "ce-last-week", date: day(-7) });
      await published(CE, { slug: "ce-later", date: day(40) });
      await published(CE, { slug: "ce-next", date: day(12) });
      await published(TA, { slug: "ta-next", date: day(5) });
      await published(CUSTOM, { slug: "breakfast", date: day(1), headline: "Breakfast" });
      targets = await loadTargets(site, features);

      expect(targets.nextMeetingForGroup(group("ce"))).toBe("/meetings/ce-next");
      expect(targets.nextMeetingForGroup(group("ta"))).toBe("/meetings/ta-next");
      // A program with no meeting, and a group of a type the chair typed, have nothing to link to.
      expect(targets.nextMeetingForGroup(group("sb"))).toBeNull();
      expect(targets.nextMeetingForGroup(group(null))).toBeNull();
      expect(groupLink(group("ce"), targets)).toEqual({ href: "/meetings/ce-next", label: "See the next meeting" });

      // "See my next meeting": the next meeting of a program that chair leads a group of.
      expect(targets.nextMeetingForChair(chair.member.id)).toBe("/meetings/ce-next");
      expect(targets.nextMeetingForChair(coChair.member.id)).toBe("/meetings/ta-next");
      expect(mainButton("meeting", chair.member.id, targets, { interview: "/interview" })).toEqual({
        label: "See my next meeting",
        top: "/meetings/ce-next",
        bottom: "/meetings/ce-next",
      });

      // A chair who leads no group gets the site's next meeting, whatever it is.
      await platformDb().delete(schema.groups).where(eq(schema.groups.id, advisorsGroup.id));
      targets = await loadTargets(site, features);
      expect(targets.nextMeetingForChair(coChair.member.id)).toBe("/meetings/breakfast");

      // With Group meeting pages switched off, nothing links to a meeting.
      await switchOn(site.id, "meetings", false);
      targets = await loadTargets(site, await getSiteFeatures(site.id));
      expect(targets.nextMeetingForGroup(group("ce"))).toBeNull();
      expect(targets.nextMeetingForChair(chair.member.id)).toBeNull();
    });

    it("counts today's meeting as still to come, soonest first", async () => {
      const { site, published } = await world();
      await published(CE, { slug: "today", date: day(0) });
      await published(CE, { slug: "tomorrow-early", date: day(1), startTime: "07:00", endTime: "09:00" });
      await published(CE, { slug: "tomorrow-late", date: day(1), startTime: "13:00", endTime: "15:00" });
      await published(CE, { slug: "yesterday", date: day(-1) });
      expect((await upcomingMeetings(site)).map((meeting) => meeting.slug)).toEqual(["today", "tomorrow-early", "tomorrow-late"]);
    });
  });

  describe("program PDFs", () => {
    it("use the super admin's default until the chair replaces one for their own site", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      expect((await loadProgramPdfs(a.site.id)).map((row) => [row.programName, row.file])).toHaveLength(7);
      expect(await programPdfHref(a.site.id, "ce")).toBeNull();

      const standard = await saveUpload({ siteId: null, purpose: "program_pdf", file: pdf("One-Sheet-CE-2025.pdf"), uploadedByUserId: null });
      await platformDb().update(schema.programs).set({ defaultPdfFileId: standard.id }).where(eq(schema.programs.id, "ce"));
      const row = async (siteId: string) => (await loadProgramPdfs(siteId)).find((item) => item.programId === "ce")!;
      expect((await row(a.site.id)).file).toMatchObject({ name: "One-Sheet-CE-2025.pdf", own: false, isLink: false });
      expect(await programPdfHref(a.site.id, "ce")).toBe(`/files/${standard.id}/One-Sheet-CE-2025.pdf`);

      // Site A replaces it; site B keeps the default.
      const replaced = await replaceSiteProgramPdf({ siteId: a.site.id, programId: "ce", file: pdf("Our-Own-CE.pdf"), actorUserId: a.chair.user.id });
      expect(replaced.programName).toBe("Chief Executive Program");
      expect((await row(a.site.id)).file).toMatchObject({ name: "Our-Own-CE.pdf", own: true });
      expect((await row(b.site.id)).file).toMatchObject({ name: "One-Sheet-CE-2025.pdf", own: false });

      // A link is allowed too, as on the super admin's screen.
      await replaceSiteProgramPdf({ siteId: a.site.id, programId: "ce", link: "https://drive.google.com/file/d/abc/view", actorUserId: a.chair.user.id });
      expect((await row(a.site.id)).file).toMatchObject({ isLink: true, own: true });

      await expect(replaceSiteProgramPdf({ siteId: a.site.id, programId: "ce", actorUserId: a.chair.user.id })).rejects.toThrow("Choose a PDF to upload, or paste a link to one.");
      await expect(replaceSiteProgramPdf({ siteId: a.site.id, programId: "ce", link: "http://plain.example/x.pdf", actorUserId: a.chair.user.id })).rejects.toThrow("https://");
      await expect(replaceSiteProgramPdf({ siteId: a.site.id, programId: "custom", file: pdf(), actorUserId: a.chair.user.id })).rejects.toThrow("Choose a program.");
      await expect(
        replaceSiteProgramPdf({ siteId: a.site.id, programId: "ce", file: new File(["not a pdf"], "notes.pdf", { type: "application/pdf" }), actorUserId: a.chair.user.id }),
      ).rejects.toThrow("does not look like a PDF");

      await restoreDefaultProgramPdf({ siteId: a.site.id, programId: "ce", actorUserId: a.chair.user.id });
      expect((await row(a.site.id)).file).toMatchObject({ name: "One-Sheet-CE-2025.pdf", own: false });
    });
  });

  describe("one site never sees another site's meeting pages", () => {
    it("keeps pages, drafts and addresses apart", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      const inA = await a.published(CE, { slug: "alpha-day" });
      const inB = await b.published(CE, { slug: "bravo-day" });

      expect((await listMeetings(a.site.id)).map((meeting) => meeting.id)).toEqual([inA]);
      expect(await loadMeeting(a.site.id, inB)).toBeNull();
      expect(await loadMeetingPreview(a.site, inB)).toBeNull();
      expect(await loadPublicMeeting(a.site, "bravo-day")).toBeNull();
      const seen = await siteDb(a.site.id, (tx) => tx.select().from(schema.meetingPages));
      expect(seen.map((page) => page.id)).toEqual([inA]);

      // Site A cannot save over, publish, take down or remove site B's page.
      expect(await refusal(a.save(CE, { slug: "taken-over", headline: "Taken over" }, inB))).toEqual({});
      await expect(a.publish(inB)).rejects.toBeInstanceOf(MeetingError);
      await unpublishMeeting({ siteId: a.site.id, id: inB, actorUserId: a.chair.user.id });
      await removeMeeting({ siteId: a.site.id, id: inB, actorUserId: a.chair.user.id });
      expect((await loadPublicMeeting(b.site, "bravo-day"))?.doc.headline).toBe(CE.headline);

      await expect(
        siteDb(a.site.id, (tx) => tx.insert(schema.meetingPages).values({ siteId: b.site.id, programId: "ce", slug: "planted", draft: {} })),
      ).rejects.toThrow();
    });
  });

  describe("the feature switch and who may edit meeting pages", () => {
    it("gives the screen to a chair and, by default, an assistant; and to nobody once it is switched off", async () => {
      const { site, chair } = await world();
      const assistant = await makeMember(site.id, "assistant", "assistant@alpha.test");
      const viewer = (user: { id: string; email: string }, member: { id: string; role: "chair" | "assistant" }) => ({
        userId: user.id,
        email: user.email,
        name: user.email,
        isSuperAdmin: false,
        memberships: [{ memberId: member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: member.role, capabilities: null }],
      });
      const can = async (who: ReturnType<typeof viewer>) => makeSiteContext(who, site, await getSiteFeatures(site.id))?.can("meetings.edit") ?? false;
      const asChair = viewer(chair.user, { id: chair.member.id, role: "chair" });
      const asAssistant = viewer(assistant.user, { id: assistant.member.id, role: "assistant" });
      expect(await can(asChair)).toBe(true);
      expect(await can(asAssistant)).toBe(true);
      await switchOn(site.id, "meetings", false);
      expect(await can(asChair)).toBe(false);
      expect(await can(asAssistant)).toBe(false);
    });
  });
});

describe("the CEO interview form", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  function interviewForm(changes: Record<string, string> = {}): FormData {
    const form = new FormData();
    const fields = {
      from: "front",
      name: "Lena Lead",
      email: "lena@example.com",
      phone: "(404) 555-0199",
      company: "Lead Co",
      title: "President",
      employees: "51 to 200",
      revenue: "$5M to $20M",
      message: "How do members use the group?",
      consent: "yes",
      website: "",
      ...changes,
    };
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return form;
  }

  async function setBooking(siteId: string, memberId: string, userId: string, bookingUrl: string, firstName: string) {
    await saveProfile({
      siteId,
      memberId,
      values: profileSchema.parse({ firstName, lastName: "Chair", title: "", company: "", phone: "", publicEmail: "", cityState: "", linkedinUrl: "", bookingUrl, shortBio: "" }),
      actorUserId: userId,
    });
  }

  it("creates a lead, tells the team, and hands the visitor to the chair's booking link with their name and email", async () => {
    const { site, chair, host } = await world();
    await setBooking(site.id, chair.member.id, chair.user.id, "https://calendly.com/ann-chair/15-minute-call", "Ann");

    const { state, handOff } = await submitInterviewRequest(host, "203.0.113.9", interviewForm());
    expect(state.status).toBe("sent");
    expect(handOff).toBe("https://calendly.com/ann-chair/15-minute-call?name=Lena+Lead&email=lena%40example.com");

    const board = await loadBoard(site.id);
    expect(board.cards).toHaveLength(1);
    expect(board.cards[0]).toMatchObject({ kind: "lead", stageId: board.stages[0].id, name: "Lena Lead", source: "front", sourceLabel: "Front page", programId: null });
    expect(await loadPerson(site.id, board.cards[0].id)).toMatchObject({ message: "How do members use the group?", title: "President", meeting: null });

    // With co-chairs, the request goes to both.
    const logged = await platformDb().select().from(schema.emailLog);
    expect(logged.filter((row) => row.kind === "lead.new").map((row) => [row.kind, row.toEmail, row.subject]).sort()).toEqual([
      ["lead.new", "chair@alpha.test", "New CEO interview request: Lena Lead"],
      ["lead.new", "co@alpha.test", "New CEO interview request: Lena Lead"],
    ]);
    // Lena hears too, with the chair's booking page in case she closed it.
    const thanks = fakeWorld().sent.find((mail) => mail.subject === "We have your request for a CEO interview")!;
    expect(logged.filter((row) => row.kind !== "lead.new").map((row) => [row.kind, row.toEmail])).toEqual([["request.confirmation_call", thanks.to]]);
    expect(thanks.text).toContain("Hello Lena,");
    expect(thanks.text).toContain(" will be in touch to set up a 15-minute call.");
    expect(thanks.text).not.toContain("How do members use the group?");
  });

  it("names the page the visitor came from", async () => {
    const { site, host } = await world();
    await submitInterviewRequest(host, "203.0.113.9", interviewForm({ from: "chair", name: "From Chair Page" }));
    await submitInterviewRequest(host, "203.0.113.9", interviewForm({ from: "meeting", name: "From A Past Meeting" }));
    await submitInterviewRequest(host, "203.0.113.9", interviewForm({ from: "Landing page · Made up", name: "Made It Up" }));
    const labels = Object.fromEntries((await loadBoard(site.id)).cards.map((card) => [card.name, card.sourceLabel]));
    expect(labels).toEqual({ "From Chair Page": "Chair page", "From A Past Meeting": "Group meeting page", "Made It Up": "Front page" });
  });

  it("uses the first chair's booking link that has one, and none at all when nobody has one", async () => {
    const { site, chair, coChair, host } = await world();
    await platformDb().update(schema.sites).set({ chairsMode: "co" }).where(eq(schema.sites.id, site.id));
    await siteDb(site.id, (tx) => tx.update(schema.siteFrontPages).set({ published: { chairsMode: "co" } }));
    await setBooking(site.id, chair.member.id, chair.user.id, "", "Ann");
    await setBooking(site.id, coChair.member.id, coChair.user.id, "", "Ben");

    const none = await submitInterviewRequest(host, "203.0.113.9", interviewForm());
    expect(none).toMatchObject({ state: { status: "sent" }, handOff: null });

    // Only the co-chair has a link: it is the one used, untouched because it is not a Calendly link.
    await setBooking(site.id, coChair.member.id, coChair.user.id, "https://booking.example.com/ben", "Ben");
    expect((await submitInterviewRequest(host, "203.0.113.9", interviewForm())).handOff).toBe("https://booking.example.com/ben");
    // Both have one: the first chair's.
    await setBooking(site.id, chair.member.id, chair.user.id, "https://booking.example.com/ann", "Ann");
    expect((await submitInterviewRequest(host, "203.0.113.9", interviewForm())).handOff).toBe("https://booking.example.com/ann");
  });

  it("checks every field, spots a robot, and limits how many one address may send", async () => {
    const { site, host } = await world();
    const bad = await submitInterviewRequest(host, "203.0.113.9", interviewForm({ name: "", email: "", phone: "", company: "", title: "", employees: "", revenue: "", consent: "" }));
    expect(bad.handOff).toBeNull();
    expect(bad.state).toMatchObject({
      status: "error",
      errors: {
        name: "Enter your full name.",
        email: "Enter your email address.",
        phone: "Enter your mobile phone number.",
        company: "Enter your company.",
        title: "Enter your title.",
        employees: "Choose the number of employees.",
        revenue: "Choose the annual revenue.",
        consent: "Tick the box to agree to be contacted. We cannot take your request without it.",
      },
    });
    expect(bad.state.values?.message).toBe("How do members use the group?");

    const robot = await submitInterviewRequest(host, "203.0.113.9", interviewForm({ website: "spam" }));
    expect(robot).toEqual({ state: { status: "sent" }, handOff: null });
    expect((await loadBoard(site.id)).cards).toEqual([]);

    for (let sent = 0; sent < RATE_LIMIT.max; sent += 1) {
      expect((await submitInterviewRequest(host, "203.0.113.9", interviewForm())).state.status).toBe("sent");
    }
    expect((await submitInterviewRequest(host, "203.0.113.9", interviewForm())).state).toMatchObject({ status: "error", message: TOO_MANY });
    expect((await loadBoard(site.id)).cards).toHaveLength(RATE_LIMIT.max);
  });

  it("takes nothing while Guests & leads is switched off, or at an address no site owns", async () => {
    const { site, host } = await world();
    await switchOn(site.id, "leads", false);
    const off = await submitInterviewRequest(host, "203.0.113.9", interviewForm());
    expect(off).toMatchObject({ state: { status: "error", message: "This form is not taking requests right now. Please call instead." }, handOff: null });
    expect((await submitInterviewRequest("nobody.example.org", "203.0.113.9", interviewForm())).state.status).toBe("error");
    expect(await platformDb().select().from(schema.leads)).toEqual([]);
    expect(await platformDb().select().from(schema.emailLog)).toEqual([]);
  });
});
