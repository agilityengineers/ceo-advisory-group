import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { coHostDoor, siteDoor } from "@/features/events/door";
import { submitSignup } from "@/features/events/requests";
import {
  dayCount,
  datesLine,
  draftProblems,
  endsAt,
  eventSchema,
  formChoices,
  formKind,
  hasEnded,
  placeFor,
  publishProblems,
  readDoc,
  seatsLeft,
  shortDates,
  signupSchema,
  startingDoc,
  type EventDoc,
  type EventInput,
} from "@/features/events/rules";
import {
  decideSignup,
  EventError,
  inviteCoHost,
  leaveEvent,
  listEvents,
  listSignups,
  loadEditorChoices,
  loadEventSetup,
  loadPublicEvent,
  publishEvent,
  removeCoHost,
  removeEvent,
  saveEvent,
  unpublishEvent,
  uploadEventPicture,
} from "@/features/events/store";
import { openTo, scheduleDays, speakerCards, type PageContext } from "@/features/events/view";
import { loadBoard, loadPerson } from "@/features/leads/store";
import { startingDoc as speakerStartingDoc } from "@/features/speakers/rules";
import { attachEvent, attachmentsOf, meetingChoices, speakersForEvent } from "@/features/speakers/store";
import { todayIn } from "@/features/time/zones";
import { resolveEventAccess } from "@/server/auth/event-access";
import type { Viewer } from "@/server/auth/viewer";
import { ensureReferenceData } from "@/server/bootstrap";
import { eventDb, platformDb, schema, siteDb } from "@/server/db/client";
import { acceptCoHost, CoHostError, declineCoHost, loadCoHosting } from "@/server/event-hosts";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

/** A date some days from today, as the site's own calendar sees it. */
const day = (offset: number, zone = "America/New_York") => todayIn(zone, new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

const png = (name = "logo.png") =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])], name, { type: "image/png" });

async function world(slug = "juliet", options: { events?: boolean } = {}) {
  await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  if (options.events !== false) await switchOn(site.id, "events");
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const coChair = await makeMember(site.id, "co_chair", `co@${slug}.test`);
  const chairIds = [chair.member.id, coChair.member.id];
  const userId = chair.user.id;
  const door = siteDoor(site.id);

  /** What the set-up screen sends for an event, with only what a test cares about changed. */
  const values = (changes: Partial<EventDoc> = {}): EventInput =>
    eventSchema.parse({
      ...startingDoc(chairIds),
      name: "Leadership Summit",
      slug: "leadership-summit",
      startDate: day(10),
      startTime: "08:30",
      endTime: "16:00",
      where: "100 Main St",
      signup: { mode: "instant", limitSeats: true, seats: 2, waitlist: true },
      ...changes,
    });
  const save = (changes: Partial<EventDoc> = {}, id: string | null = null, partnersOn = false) => saveEvent(door, { id, values: values(changes), actorUserId: userId, partnersOn });
  const published = async (changes: Partial<EventDoc> = {}) => {
    const id = await save(changes);
    await publishEvent(door, { id, actorUserId: userId });
    return id;
  };
  const viewerOf = (user: { id: string; email: string }, memberships: Viewer["memberships"] = []): Viewer => ({
    userId: user.id,
    email: user.email,
    name: user.email,
    isSuperAdmin: false,
    memberships,
  });
  const chairViewer = viewerOf(chair.user, [
    { memberId: chair.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair", capabilities: null },
  ]);
  return { site, chair, coChair, chairIds, userId, door, values, save, published, viewerOf, chairViewer, host: `${slug}.platform.test` };
}

/** What a visitor types into the sign-up form. */
function signupForm(slug: string, changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = {
    event: slug,
    name: "Gia Guest",
    email: "gia@example.com",
    phone: "(404) 555-0100",
    company: "Guest Co",
    title: "CEO",
    attendeeType: "Guest",
    groupName: "I am not a member yet",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

async function refusal(work: Promise<unknown>): Promise<EventError> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(EventError);
  return error as EventError;
}

describe("an event's rules, on their own", () => {
  it("starts as drawn: every audience and section on, seats limited with a waitlist, the chairs as hosts", () => {
    const doc = startingDoc(["m1", "m2"]);
    expect(doc).toMatchObject({
      audience: { allGroups: true, otherChairs: true, guests: true, partnerInvitees: true },
      signup: { mode: "instant", limitSeats: true, seats: null, waitlist: true },
      sections: { schedule: true, speakers: true, partners: true, recap: true },
      hostMemberIds: ["m1", "m2"],
    });
    expect(doc.sessions.map((session) => session.title)).toEqual(["Welcome and opening", "Closing and next steps"]);
  });

  it("reads whatever was stored into a whole event", () => {
    expect(readDoc(null)).toMatchObject({ name: "", startDate: "", sessions: [], partners: [], hostMemberIds: [] });
    const odd = readDoc({
      startDate: "2026-02-31",
      startTime: "25:00",
      signup: { mode: "auction", seats: -4 },
      sessions: [{ id: "abcdef12", title: "Hello", day: 99, speaker: { kind: "page" } }, { id: "x", title: "Bad id" }, "nonsense"],
      partners: [{ id: "abcdef13", name: "Acme", level: "gold", role: "boss", logo: { fileId: "nope", url: "https://evil.test/x.png" } }],
    });
    expect(odd).toMatchObject({ startDate: "", startTime: "", signup: { mode: "instant", seats: null } });
    expect(odd.sessions).toEqual([{ id: "abcdef12", title: "Hello", day: 7, time: "", about: "", speaker: { kind: "none" } }]);
    expect(odd.partners).toEqual([{ id: "abcdef13", name: "Acme", website: "", logo: null, about: "", level: "supporting", role: "sponsor" }]);
  });

  it("runs for one day or several, and says so", () => {
    expect(dayCount({ startDate: "2026-03-12", endDate: "" })).toBe(1);
    expect(dayCount({ startDate: "2026-03-12", endDate: "2026-03-12" })).toBe(1);
    expect(dayCount({ startDate: "2026-03-12", endDate: "2026-03-13" })).toBe(2);
    expect(datesLine({ startDate: "2026-03-12", endDate: "" })).toBe("Thursday, March 12, 2026");
    expect(datesLine({ startDate: "2026-03-12", endDate: "2026-03-13" })).toBe("Thursday, March 12 to Friday, March 13, 2026");
    expect(datesLine({ startDate: "2026-12-31", endDate: "2027-01-01" })).toBe("Thursday, December 31, 2026 to Friday, January 1, 2027");
    expect(shortDates({ startDate: "2026-03-12", endDate: "2026-03-13" })).toBe("Mar 12 to Mar 13, 2026");
  });

  it("names what must be right before an event is saved, and before it is published", () => {
    const base = { ...startingDoc(["m1"]), name: "Summit", slug: "summit" };
    expect(draftProblems(base)).toEqual({});
    expect(draftProblems({ ...base, name: "" })).toEqual({ name: "Enter the event's name." });
    expect(draftProblems({ ...base, startDate: "2026-03-13", endDate: "2026-03-12" }).endDate).toBe("The end date cannot be before the start date.");
    expect(draftProblems({ ...base, startDate: "2026-03-01", endDate: "2026-03-12" }).endDate).toBe("An event can run for 7 days or fewer.");
    expect(draftProblems({ ...base, startTime: "16:00", endTime: "08:00" }).endTime).toBe("The end time must be after the start time.");

    // A published event always shows its date and its location.
    expect(publishProblems(base)).toEqual({
      startDate: "Choose the event's start date. An event page always shows its date.",
      where: "Enter the venue address or Zoom link. An event page always shows where it is.",
      "signup.seats": "Enter the number of seats, or switch Limit seats off.",
    });
    const ready = { ...base, startDate: "2026-03-12", where: "100 Main St", signup: { ...base.signup, seats: 40 } };
    expect(publishProblems(ready)).toEqual({});
    const late = { ...ready, sessions: [{ ...ready.sessions[0], day: 2 }] };
    expect(publishProblems(late).sessions).toBe("Welcome and opening is on day 2, but the event runs for 1 day. Change its day or the end date.");
  });

  it("gives a seat, takes a request, opens the waitlist, or closes, as the seats run out", () => {
    const instant = { mode: "instant" as const, limitSeats: true, seats: 2, waitlist: true };
    expect(placeFor(instant, 0)).toBe("confirmed");
    expect(placeFor(instant, 2)).toBe("waitlist");
    expect(placeFor({ ...instant, waitlist: false }, 2)).toBeNull();
    expect(placeFor({ ...instant, mode: "request" }, 1)).toBe("requested");
    expect(placeFor({ ...instant, mode: "request" }, 2)).toBe("waitlist");
    expect(placeFor({ ...instant, limitSeats: false }, 500)).toBe("confirmed");
    expect(seatsLeft(instant, 1)).toBe(1);
    expect(seatsLeft(instant, 5)).toBe(0);
    expect(seatsLeft({ ...instant, limitSeats: false }, 5)).toBeNull();
    expect(formKind(instant, 0)).toBe("instant");
    expect(formKind({ ...instant, mode: "request" }, 0)).toBe("request");
    expect(formKind({ ...instant, mode: "request" }, 2)).toBe("waitlist");
    expect(formKind({ ...instant, waitlist: false }, 2)).toBeNull();
  });

  it("works out when an event has ended in the site's own time zone", () => {
    const doc = { startDate: "2026-03-12", endDate: "", endTime: "16:00" };
    // 4:00 PM in New York is 8:00 PM UTC that day, with daylight saving.
    expect(endsAt(doc, "America/New_York")?.toISOString()).toBe("2026-03-12T20:00:00.000Z");
    const at = new Date("2026-03-12T20:30:00Z");
    expect(hasEnded(doc, "America/New_York", at)).toBe(true);
    expect(hasEnded(doc, "America/Los_Angeles", at)).toBe(false);
    // With no end time, the event runs to the end of its last day (midnight EDT is 4:00 AM UTC).
    const allDay = { startDate: "2026-03-12", endDate: "2026-03-13", endTime: "" };
    expect(hasEnded(allDay, "America/New_York", new Date("2026-03-14T03:59:00Z"))).toBe(false);
    expect(hasEnded(allDay, "America/New_York", new Date("2026-03-14T04:00:00Z"))).toBe(true);
    expect(hasEnded({ startDate: "", endDate: "", endTime: "" }, "America/New_York", at)).toBe(false);
  });

  it("asks only what the event offers, and checks every field", () => {
    const audience = startingDoc([]).audience;
    expect(formChoices({ audience, partnersOn: false, groupNames: ["CEO Advisory Group"] })).toEqual({
      types: ["Vistage member", "Guest"],
      groups: ["CEO Advisory Group", "Another Vistage group", "I am not a member yet"],
    });
    expect(formChoices({ audience: { ...audience, guests: false }, partnersOn: true, groupNames: [] }).types).toEqual(["Vistage member", "Partner invitee"]);
    const schema = signupSchema(formChoices({ audience, partnersOn: false, groupNames: [] }));
    const errors = schema.safeParse({ name: "", email: "nope", phone: "1", company: "", title: "", attendeeType: "Partner invitee", groupName: "Made up", consent: "" });
    expect(errors.success).toBe(false);
    const keys = errors.success ? [] : errors.error.issues.map((issue) => issue.path.join("."));
    expect(keys.sort()).toEqual(["attendeeType", "company", "consent", "email", "groupName", "name", "phone", "title"]);
  });

  it("prints Open to, the schedule by day and the speakers as drawn", () => {
    const doc: EventDoc = {
      ...startingDoc([]),
      startDate: "2026-03-12",
      endDate: "2026-03-13",
      audience: { allGroups: false, groupIds: ["g1"], otherChairs: false, guests: true, partnerInvitees: true },
      partners: [{ id: "partner01", name: "Acme", website: "acme.com", logo: null, about: "", level: "presenting", role: "speaker" }],
      sessions: [
        { id: "session01", title: "Welcome and opening", day: 1, time: "09:00", about: "", speaker: { kind: "chair", memberId: "m1" } },
        { id: "session02", title: "Keynote", day: 2, time: "10:00", about: "", speaker: { kind: "page", speakerId: "s1", name: "Sam" } },
        { id: "session03", title: "Early coffee", day: 1, time: "08:00", about: "", speaker: { kind: "none" } },
        { id: "session04", title: "Partner talk", day: 2, time: "", about: "A line.", speaker: { kind: "partner", partnerId: "partner01", name: "Pat Partner", detail: "CEO, Acme" } },
        { id: "session05", title: "Closing", day: 2, time: "15:00", about: "", speaker: { kind: "hosts" } },
      ],
    };
    const context: PageContext = {
      siteName: "Juliet CEO Group",
      chairs: [{ memberId: "m1", name: "Jo Chair", title: "Vistage Chair", about: null }],
      pages: new Map([["s1", { id: "s1", name: "Sam Speaker", role: "Founder", photoUrl: null, talkTitle: "", summary: "How to lead.", href: "/speakers/sam" }]]),
      attached: [],
      groups: [
        { id: "g1", name: "CEO Advisory Group", type: "Chief Executive" },
        { id: "g2", name: "Other", type: "Trusted Advisor" },
      ],
      partnersOn: true,
    };
    expect(openTo(doc, context)).toEqual(["CEO Advisory Group (Chief Executive)", "Guests and prospects", "Partner invitees"]);
    expect(openTo({ audience: { ...doc.audience, allGroups: true } }, { ...context, partnersOn: false })).toEqual(["All Juliet CEO Group members", "Guests and prospects"]);
    const days = scheduleDays(doc, context);
    expect(days.map((each) => each.label)).toEqual(["Day 1 · Thursday, March 12", "Day 2 · Friday, March 13"]);
    expect(days[0].rows.map((row) => [row.time, row.title])).toEqual([
      ["8:00 AM", "Early coffee"],
      ["9:00 AM", "Welcome and opening"],
    ]);
    expect(days[1].rows.map((row) => row.who)).toEqual([
      { kind: "page", name: "Sam Speaker", role: "Founder", href: "/speakers/sam" },
      { kind: "text", text: "Pat Partner, CEO, Acme" },
      { kind: "text", text: "Your hosts" },
    ]);
    expect(speakerCards(doc, context).map((card) => [card.name, card.text, card.href, card.partner])).toEqual([
      ["Sam Speaker", "Keynote. How to lead.", "/speakers/sam", false],
      ["Pat Partner", "Partner talk. A line.", null, true],
    ]);
    // With partners off, a partner speaker is shown without the tag.
    expect(speakerCards(doc, { ...context, partnersOn: false })[1].partner).toBe(false);
  });
});

describe("events", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  describe("setting one up", () => {
    it("saves a draft, keeps the address unique, publishes, takes down and removes", async () => {
      const { site, door, save, userId } = await world();
      const id = await save();
      expect((await loadPublicEvent(site, "leadership-summit"))).toBeNull();
      const setup = await loadEventSetup(door, id);
      expect(setup).toMatchObject({ status: "draft", liveSlug: "leadership-summit", hasChanges: false });

      const second = await refusal(save({ name: "Another" }));
      expect(second.errors.slug).toBe("Another event on this site already uses that address. Choose another.");

      const notReady = await refusal(publishEvent(door, { id: await save({ slug: "no-date", startDate: "", where: "" }), actorUserId: userId }));
      expect(Object.keys(notReady.errors).sort()).toEqual(["startDate", "where"]);

      await publishEvent(door, { id, actorUserId: userId });
      expect((await loadPublicEvent(site, "leadership-summit"))?.doc.name).toBe("Leadership Summit");

      // Saving changes the draft; visitors see the change only after Publish.
      await save({ name: "Leadership Summit 2026" }, id);
      expect((await loadPublicEvent(site, "leadership-summit"))?.doc.name).toBe("Leadership Summit");
      expect((await listEvents(site)).find((event) => event.id === id)).toMatchObject({ status: "published", hasChanges: true, name: "Leadership Summit 2026" });

      await unpublishEvent({ siteId: site.id, id, actorUserId: userId });
      expect(await loadPublicEvent(site, "leadership-summit")).toBeNull();
      await removeEvent({ siteId: site.id, id, actorUserId: userId });
      expect(await loadEventSetup(door, id)).toBeNull();
    });

    it("lists an event as ended once its last day is over, worked out when read", async () => {
      const { site, published } = await world();
      const id = await published({ startDate: day(-3), endDate: day(-2), endTime: "" });
      expect((await listEvents(site)).find((event) => event.id === id)?.status).toBe("ended");
      const page = await loadPublicEvent(site, "leadership-summit");
      // An event that has ended stays up.
      expect(page?.ended).toBe(true);
      // The same event, read as if it were the day before, has not.
      const before = await loadPublicEvent(site, "leadership-summit", new Date(Date.now() - 4 * 24 * 60 * 60 * 1000));
      expect(before?.ended).toBe(false);
    });

    it("keeps only the site's own chairs, groups, speaker pages and pictures", async () => {
      const { site, door, save, userId } = await world();
      const other = await world("kilo");
      const otherPicture = await uploadEventPicture(siteDoor(other.site.id), { kind: "photo", file: png(), uploadedByUserId: other.userId });
      const id = await save({
        hostMemberIds: [other.chair.member.id],
        audience: { ...startingDoc([]).audience, allGroups: false, groupIds: ["00000000-0000-4000-8000-000000000001"] },
        sessions: [{ id: "session01", title: "Talk", day: 1, time: "", about: "", speaker: { kind: "chair", memberId: other.chair.member.id } }],
        recapPhotos: [otherPicture],
      });
      const { draft } = (await loadEventSetup(door, id))!;
      expect(draft.hostMemberIds).toEqual([]);
      expect(draft.audience.groupIds).toEqual([]);
      expect(draft.sessions[0].speaker).toEqual({ kind: "none" });
      expect(draft.recapPhotos).toEqual([]);
      const own = await uploadEventPicture(door, { kind: "photo", file: png(), uploadedByUserId: userId });
      await save({ recapPhotos: [own] }, id);
      expect((await loadEventSetup(door, id))!.draft.recapPhotos).toEqual([own]);
      void site;
    });

    it("refuses any change to partners while Event partners is off", async () => {
      const { site, door, save, userId } = await world();
      const partner = { id: "partner01", name: "Acme", website: "acme.com", logo: null, about: "", level: "presenting" as const, role: "sponsor" as const };
      expect((await refusal(save({ partners: [partner] }))).message).toBe("Partners are not switched on for your site, so they cannot be changed.");

      await switchOn(site.id, "event_partners");
      const id = await save({ partners: [partner] }, null, true);
      expect((await loadEventSetup(door, id))!.draft.partners).toHaveLength(1);

      // Switched off again: what is there stays, but it cannot change.
      await refusal(save({ partners: [] }, id, false));
      await save({ partners: [partner], name: "Renamed" }, id, false);
      expect((await loadEventSetup(door, id))!.draft).toMatchObject({ name: "Renamed", partners: [partner] });
      void userId;
    });
  });

  describe("signing up", () => {
    it("registers at once, puts the person on the board, and emails them and the hosts", async () => {
      const { site, published, host } = await world();
      await published();
      const result = await submitSignup(host, "10.0.0.1", signupForm("leadership-summit"));
      expect(result).toMatchObject({ status: "sent", place: "confirmed" });

      const board = await loadBoard(site.id);
      expect(board.cards).toHaveLength(1);
      expect(board.cards[0]).toMatchObject({ kind: "event", source: "event", sourceLabel: "Event page · Leadership Summit", name: "Gia Guest" });
      const person = await loadPerson(site.id, board.cards[0].id);
      expect(person).toMatchObject({ email: "gia@example.com", company: "Guest Co" });

      const sent = fakeWorld().sent;
      expect(sent.find((mail) => mail.to === "gia@example.com")?.subject).toBe("You are registered: Leadership Summit");
      expect(sent.filter((mail) => mail.subject === "New event sign-up: Gia Guest").map((mail) => mail.to).sort()).toEqual(["chair@juliet.test", "co@juliet.test"]);

      const page = await loadPublicEvent(site, "leadership-summit");
      expect(page).toMatchObject({ seatsLeft: 1, place: "confirmed", counts: { confirmed: 1, requested: 0, waitlist: 0 } });

      // The same person again adds nothing.
      expect(await submitSignup(host, "10.0.0.1", signupForm("leadership-summit"))).toMatchObject({ status: "sent", place: "confirmed" });
      expect((await loadBoard(site.id)).cards).toHaveLength(1);
    });

    it("takes requests for the hosts to approve, then fills up and opens the waitlist", async () => {
      const { site, door, published, host, userId } = await world();
      const id = await published({ signup: { mode: "request", limitSeats: true, seats: 1, waitlist: true } });
      expect(await submitSignup(host, "10.0.0.1", signupForm("leadership-summit"))).toMatchObject({ place: "requested" });
      expect(fakeWorld().sent.find((mail) => mail.to === "gia@example.com")?.subject).toBe("Request received: Leadership Summit");
      // A request takes no seat until a host approves it.
      expect(await submitSignup(host, "10.0.0.2", signupForm("leadership-summit", { email: "hal@example.com", name: "Hal Two" }))).toMatchObject({ place: "requested" });

      const list = (await listSignups(door, id))!;
      const actor = { userId, name: "Ann Chair" };
      await decideSignup(door, { eventId: id, signupId: list.rows[0].id, decision: "approve", actor });
      expect((await listSignups(door, id))!.rows[0]).toMatchObject({ status: "confirmed", decidedBy: "Ann Chair" });
      // The one seat is taken: the second request cannot be approved, and new people join the waitlist.
      expect((await refusal(decideSignup(door, { eventId: id, signupId: list.rows[1].id, decision: "approve", actor }))).message).toBe(
        "Every seat is taken. Cancel a seat or raise the number of seats first.",
      );
      expect(await submitSignup(host, "10.0.0.3", signupForm("leadership-summit", { email: "ida@example.com", name: "Ida Three" }))).toMatchObject({ place: "waitlist" });
      expect(fakeWorld().sent.find((mail) => mail.to === "ida@example.com")?.subject).toBe("You are on the waitlist: Leadership Summit");

      // Cancel a seat, then move someone from the waitlist into it.
      await decideSignup(door, { eventId: id, signupId: list.rows[0].id, decision: "cancel", actor });
      const waiting = (await listSignups(door, id))!.rows.find((row) => row.status === "waitlist")!;
      await decideSignup(door, { eventId: id, signupId: waiting.id, decision: "seat", actor });
      await decideSignup(door, { eventId: id, signupId: list.rows[1].id, decision: "decline", actor });
      expect((await listSignups(door, id))!.rows.map((row) => [row.name, row.status])).toEqual([
        ["Gia Guest", "cancelled"],
        ["Hal Two", "declined"],
        ["Ida Three", "confirmed"],
      ]);
      // A decision only applies to the state it was made for.
      await refusal(decideSignup(door, { eventId: id, signupId: list.rows[1].id, decision: "approve", actor }));
      void site;
    });

    it("closes when full with no waitlist, when ended, when Events is off, and for a draft", async () => {
      const { site, published, save, host } = await world();
      await published({ signup: { mode: "instant", limitSeats: true, seats: 1, waitlist: false } });
      expect(await submitSignup(host, "10.0.0.1", signupForm("leadership-summit"))).toMatchObject({ place: "confirmed" });
      expect(await submitSignup(host, "10.0.0.2", signupForm("leadership-summit", { email: "b@example.com" }))).toMatchObject({
        status: "error",
        message: "Every seat is taken and this event has no waitlist.",
      });

      await published({ slug: "over", startDate: day(-2), endDate: "" });
      expect(await submitSignup(host, "10.0.0.3", signupForm("over"))).toMatchObject({ status: "error", message: "This event is no longer taking sign-ups." });

      await save({ slug: "drafted" });
      expect(await submitSignup(host, "10.0.0.4", signupForm("drafted"))).toMatchObject({ status: "error" });

      await switchOn(site.id, "events", false);
      expect(await submitSignup(host, "10.0.0.5", signupForm("leadership-summit", { email: "c@example.com" }))).toMatchObject({ status: "error" });
      expect((await loadBoard(site.id)).cards).toHaveLength(1);
    });

    it("checks every field, and tells a robot nothing", async () => {
      const { site, published, host } = await world();
      await published();
      const bad = await submitSignup(host, "10.0.0.1", signupForm("leadership-summit", { email: "nope", consent: "", attendeeType: "Partner invitee" }));
      expect(bad.status).toBe("error");
      expect(Object.keys(bad.errors ?? {}).sort()).toEqual(["attendeeType", "consent", "email"]);
      expect(await submitSignup(host, "10.0.0.2", signupForm("leadership-summit", { website: "spam.example" }))).toMatchObject({ status: "sent" });
      expect((await loadBoard(site.id)).cards).toHaveLength(0);
    });
  });

  describe("speakers", () => {
    it("attaches a speaker page named in a session, and the speaker page lists the event", async () => {
      const { site, door, save, published, userId } = await world();
      const doc = { ...speakerStartingDoc("Sam Speaker", []), role: "Founder", talks: [{ id: "talkone01", title: "Leading", summary: "How to lead.", about: "", takeaways: [], bestFor: "" }] };
      const [speaker] = await platformDb()
        .insert(schema.speakers)
        .values({ siteId: site.id, slug: "sam-speaker", status: "published", draft: doc, published: doc, membersKey: "k".repeat(32), accessSecret: "s".repeat(32) })
        .returning();
      expect((await loadEditorChoices(door)).speakers.map((page) => page.name)).toEqual(["Sam Speaker"]);

      const id = await published({
        sessions: [{ id: "session01", title: "Keynote", day: 1, time: "10:00", about: "", speaker: { kind: "page", speakerId: speaker.id, name: "" } }],
      });
      const attached = await siteDb(site.id, (tx) => attachmentsOf(tx, [speaker.id]));
      expect(attached.map((row) => [row.kind, row.title, row.href])).toEqual([["event", "Leadership Summit", "/events/leadership-summit"]]);
      const cards = await speakersForEvent(site, id, [speaker.id]);
      expect(cards.cards.get(speaker.id)).toMatchObject({ name: "Sam Speaker", href: "/speakers/sam-speaker" });
      expect((await meetingChoices(site.id)).map((choice) => [choice.kind, choice.label.endsWith("Leadership Summit")])).toEqual([["event", true]]);

      // Taken off every session, the speaker is detached.
      await save({ sessions: [] }, id);
      expect(await siteDb(site.id, (tx) => attachmentsOf(tx, [speaker.id]))).toEqual([]);
      // Attached from the Speakers screen instead; twice is refused.
      await attachEvent({ siteId: site.id, speakerId: speaker.id, eventId: id, talkId: null, actorUserId: userId });
      await expect(attachEvent({ siteId: site.id, speakerId: speaker.id, eventId: id, talkId: null, actorUserId: userId })).rejects.toThrow("already attached");
      // With Events off, nothing points at the event.
      await switchOn(site.id, "events", false);
      expect(await siteDb(site.id, (tx) => attachmentsOf(tx, [speaker.id]))).toEqual([]);
    });
  });

  describe("co-hosts from another group", () => {
    async function coHosted() {
      const host = await world();
      const home = await world("kilo");
      const kimViewer = home.chairViewer;
      const eventA = await host.published();
      const eventB = await host.published({ slug: "other-event", name: "Other event" });
      const invited = await inviteCoHost({ siteId: host.site.id, eventId: eventA, email: home.chair.user.email, actorUserId: host.userId });
      return { host, home, kimViewer, eventA, eventB, invited };
    }

    it("invites by email; only that person can accept, and accepting opens that one event", async () => {
      const { host, home, kimViewer, eventA, eventB, invited } = await coHosted();
      // Not yet accepted: no way in.
      expect(await resolveEventAccess(kimViewer, "juliet", eventA)).toBeNull();
      expect((await loadCoHosting(kimViewer)).invitations.map((item) => item.eventName)).toEqual(["Leadership Summit"]);

      const stranger = await makeMember(home.site.id, "assistant", "someone@kilo.test");
      await expect(acceptCoHost(home.viewerOf(stranger.user), invited.hostId)).rejects.toBeInstanceOf(CoHostError);

      await acceptCoHost(kimViewer, invited.hostId);
      const access = await resolveEventAccess(kimViewer, "juliet", eventA);
      expect(access).toMatchObject({ kind: "cohost", isChair: false, eventId: eventA });
      expect(await resolveEventAccess(kimViewer, "juliet", eventB)).toBeNull();
      expect((await loadCoHosting(kimViewer)).events.map((item) => item.eventId)).toEqual([eventA]);

      // Shown under Hosted by, and sent sign-ups.
      expect((await loadPublicEvent(host.site, "leadership-summit"))!.coHosts).toMatchObject([{ homeSiteId: home.site.id }]);
      await submitSignup(host.host, "10.0.0.1", signupForm("leadership-summit"));
      expect(fakeWorld().sent.filter((mail) => mail.to === "chair@kilo.test").map((mail) => mail.subject)).toEqual(["New event sign-up: Gia Guest"]);

      // Events switched off on the host site closes the door.
      await switchOn(host.site.id, "events", false);
      expect(await resolveEventAccess(kimViewer, "juliet", eventA)).toBeNull();
    });

    it("cannot be invited when already part of the site, and the host's chair can take access away", async () => {
      const { host, kimViewer, eventA, invited } = await coHosted();
      await expect(inviteCoHost({ siteId: host.site.id, eventId: eventA, email: "co@juliet.test", actorUserId: host.userId })).rejects.toThrow("already part of your site");
      await acceptCoHost(kimViewer, invited.hostId);
      await removeCoHost({ siteId: host.site.id, eventId: eventA, hostId: invited.hostId, actorUserId: host.userId });
      expect(await resolveEventAccess(kimViewer, "juliet", eventA)).toBeNull();
    });

    it("can leave, or decline", async () => {
      const { host, kimViewer, eventA, eventB, invited } = await coHosted();
      await acceptCoHost(kimViewer, invited.hostId);
      await leaveEvent(coHostDoor(host.site.id, eventA), { eventId: eventA, hostId: invited.hostId, actorUserId: kimViewer.userId });
      expect(await resolveEventAccess(kimViewer, "juliet", eventA)).toBeNull();

      const again = await inviteCoHost({ siteId: host.site.id, eventId: eventB, email: "chair@kilo.test", actorUserId: host.userId });
      await declineCoHost(kimViewer, again.hostId);
      expect(await loadCoHosting(kimViewer)).toEqual({ invitations: [], events: [] });
    });

    it("reads only that event's rows: through every store function and straight through the co-host's door", async () => {
      const { host, kimViewer, eventA, eventB, invited } = await coHosted();
      await acceptCoHost(kimViewer, invited.hostId);
      await submitSignup(host.host, "10.0.0.1", signupForm("other-event"));
      await submitSignup(host.host, "10.0.0.2", signupForm("leadership-summit", { email: "a@example.com", name: "On A" }));
      const door = coHostDoor(host.site.id, eventA);
      const actor = { userId: kimViewer.userId, name: "Kim" };

      // The event they co-host works.
      expect((await loadEventSetup(door, eventA))?.draft.name).toBe("Leadership Summit");
      expect((await listSignups(door, eventA))!.rows.map((row) => row.name)).toEqual(["On A"]);
      await saveEvent(door, { id: eventA, values: host.values({ name: "Renamed by Kim" }), actorUserId: kimViewer.userId, partnersOn: false });
      await publishEvent(door, { id: eventA, actorUserId: kimViewer.userId });
      expect((await loadPublicEvent(host.site, "leadership-summit"))?.doc.name).toBe("Renamed by Kim");
      const choices = await loadEditorChoices(door);
      expect(choices.chairs.map((chair) => chair.role)).toEqual(["chair", "co_chair"]);
      expect(Object.keys(choices.chairs[0]).sort()).toEqual(["memberId", "name", "role"]);

      // Any other event of the site is not there.
      expect(await loadEventSetup(door, eventB)).toBeNull();
      expect(await listSignups(door, eventB)).toBeNull();
      await refusal(saveEvent(door, { id: eventB, values: host.values({ slug: "other-event" }), actorUserId: kimViewer.userId, partnersOn: false }));
      await refusal(publishEvent(door, { id: eventB, actorUserId: kimViewer.userId }));
      const otherSignup = (await listSignups(host.door, eventB))!.rows[0];
      await refusal(decideSignup(door, { eventId: eventB, signupId: otherSignup.id, decision: "cancel", actor }));
      await refusal(decideSignup(door, { eventId: eventA, signupId: otherSignup.id, decision: "cancel", actor }));
      // A co-host cannot make an event.
      await refusal(saveEvent(door, { id: null, values: host.values({ slug: "new-one" }), actorUserId: kimViewer.userId, partnersOn: false }));

      // Straight through the door, without any filter: only event A, and nothing else of the site.
      const seen = await eventDb(host.site.id, eventA, async (tx) => ({
        events: await tx.select({ id: schema.events.id }).from(schema.events),
        signups: await tx.select({ eventId: schema.eventSignups.eventId }).from(schema.eventSignups),
        hosts: await tx.select({ eventId: schema.eventHosts.eventId }).from(schema.eventHosts),
      }));
      expect(seen.events.map((row) => row.id)).toEqual([eventA]);
      expect(new Set(seen.signups.map((row) => row.eventId))).toEqual(new Set([eventA]));
      expect(new Set(seen.hosts.map((row) => row.eventId))).toEqual(new Set([eventA]));
      for (const table of [
        schema.leads,
        schema.leadStages,
        schema.chairProfiles,
        schema.siteMembers,
        schema.users,
        schema.siteFeatures,
        schema.siteEmailSettings,
        schema.siteIntegrations,
        schema.invitations,
        schema.meetingPages,
        schema.speakers,
        schema.groups,
        schema.auditLog,
        schema.sites,
      ]) {
        await expect(eventDb(host.site.id, eventA, (tx) => tx.select().from(table).limit(1)), `a co-host must not read ${String(table)}`).rejects.toThrow();
      }
      // It cannot write to another event either.
      const changed = await eventDb(host.site.id, eventA, (tx) =>
        tx.update(schema.events).set({ slug: "taken-over" }).where(eq(schema.events.id, eventB)).returning({ id: schema.events.id }),
      );
      expect(changed).toEqual([]);
      await expect(eventDb(host.site.id, eventA, (tx) => tx.delete(schema.events).where(eq(schema.events.id, eventA)))).rejects.toThrow();
      await expect(eventDb(host.site.id, eventA, (tx) => tx.insert(schema.events).values({ siteId: host.site.id, slug: "planted", draft: {} }))).rejects.toThrow();
      // And the door opened for one site's event shows nothing of it under another site's id.
      const crossed = await eventDb((await findSiteBySlug("kilo"))!.id, eventA, (tx) => tx.select().from(schema.events));
      expect(crossed).toEqual([]);
    });
  });

  describe("site isolation", () => {
    it("shows each new table only to its own site", async () => {
      const a = await world();
      const b = await world("kilo");
      const eventA = await a.published();
      await inviteCoHost({ siteId: a.site.id, eventId: eventA, email: "lou@example.com", actorUserId: a.userId });
      await submitSignup(a.host, "10.0.0.1", signupForm("leadership-summit"));
      const fromB = await siteDb(b.site.id, async (tx) => ({
        events: await tx.select().from(schema.events),
        hosts: await tx.select().from(schema.eventHosts),
        signups: await tx.select().from(schema.eventSignups),
      }));
      expect(fromB).toEqual({ events: [], hosts: [], signups: [] });
      await expect(
        siteDb(b.site.id, (tx) => tx.insert(schema.eventSignups).values({ siteId: a.site.id, eventId: eventA, name: "Planted", email: "p@example.com", status: "confirmed" })),
      ).rejects.toThrow();
      const updated = await siteDb(b.site.id, (tx) => tx.update(schema.events).set({ slug: "stolen" }).where(eq(schema.events.id, eventA)).returning());
      expect(updated).toEqual([]);
      // Another site's door does not open onto this event.
      expect(await resolveEventAccess(b.chairViewer, "juliet", eventA)).toBeNull();
      expect(await loadEventSetup(siteDoor(b.site.id), eventA)).toBeNull();
      const stillThere = await platformDb().select().from(schema.events).where(and(eq(schema.events.id, eventA), eq(schema.events.slug, "leadership-summit")));
      expect(stillThere).toHaveLength(1);
    });

    it("lets a member in only with Events on and the screen held", async () => {
      const { site, published, chairViewer } = await world("juliet");
      const id = await published();
      expect(await resolveEventAccess(chairViewer, "juliet", id)).toMatchObject({ kind: "member", isChair: true });
      const assistant = await makeMember(site.id, "assistant", "amy@juliet.test");
      const assistantViewer = (capabilities: string[] | null): Viewer => ({
        userId: assistant.user.id,
        email: assistant.user.email,
        name: "Amy",
        isSuperAdmin: false,
        memberships: [{ memberId: assistant.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "assistant", capabilities }],
      });
      expect(await resolveEventAccess(assistantViewer(null), "juliet", id)).toBeNull();
      expect(await resolveEventAccess(assistantViewer(["events.edit"]), "juliet", id)).toMatchObject({ kind: "member", isChair: false });
      await switchOn(site.id, "events", false);
      expect(await resolveEventAccess(chairViewer, "juliet", id)).toBeNull();
    });
  });
});
