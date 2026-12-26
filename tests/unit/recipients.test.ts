import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { siteDoor } from "@/features/events/door";
import { eventSchema, NOBODY_GETS_SIGNUPS, startingDoc as eventStartingDoc, type EventDoc } from "@/features/events/rules";
import { EventError, loadEventSetup, publishEvent, saveEvent } from "@/features/events/store";
import { submitSignup } from "@/features/events/requests";
import { newLeadRecipients } from "@/features/leads/notify";
import { submitGuestRequest } from "@/features/meetings/requests";
import { meetingSchema, NOBODY_GETS_REQUESTS, startingDoc, type MeetingDoc, type Program } from "@/features/meetings/rules";
import { loadMeeting, loadPrograms, loadPublicMeeting, MeetingError, publishMeeting, saveMeeting } from "@/features/meetings/store";
import { goesToLine, joinNames, pageIsTheirs, recipientOffers, type OfferChair, type OfferPage } from "@/features/recipients/rules";
import { answerRecipientOffer, loadRecipientOffers, OfferError } from "@/features/recipients/store";
import { loadRecipientChoices } from "@/features/recipients/team";
import { todayIn } from "@/features/time/zones";
import { claimInvitations } from "@/server/auth/viewer";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { makeGroup, makeMember, makeSite, makeUser, resetDatabase, switchOn, teamMail } from "./helpers";

/**
 * Who gets a meeting page's or an event's requests: the page's own list.
 * The form names the chairs on it and nobody else; an assistant can be on
 * it and is emailed, unnamed; a page with nobody on it cannot be published;
 * and a co-chair who joins after a page was published is asked about, not
 * added behind the chair's back.
 */

/** A date some days from today, as the site's own calendar sees it. */
const day = (offset: number, zone = "America/New_York") => todayIn(zone, new Date(Date.now() + offset * 24 * 60 * 60 * 1000));
const at = (offsetMinutes: number) => new Date(Date.now() + offsetMinutes * 60 * 1000);

async function named(siteId: string, memberId: string, firstName: string, lastName: string) {
  await platformDb().insert(schema.chairProfiles).values({ siteId, memberId, firstName, lastName });
}

async function world(slug = "alpharetta") {
  await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  await switchOn(site.id, "events");
  const chair = await makeMember(site.id, "chair", `clarence@${slug}.test`);
  await named(site.id, chair.member.id, "Clarence", "Williams");
  const programs = await loadPrograms(site.id);
  const CE = programs.find((program) => program.id === "ce")!;
  const TA = programs.find((program) => program.id === "ta")!;
  const userId = chair.user.id;

  const values = (type: Program, changes: Partial<MeetingDoc> = {}) =>
    meetingSchema.parse({ ...startingDoc(type, [chair.member.id]), slug: "january-guest-day", headline: "January guest day", date: day(30), ...changes });
  const saveMeetingPage = (changes: Partial<MeetingDoc> = {}, id: string | null = null, type = CE) =>
    saveMeeting({ siteId: site.id, id, values: values(type, changes), actorUserId: userId });
  const publishMeetingPage = async (changes: Partial<MeetingDoc> = {}, id: string | null = null, type = CE) => {
    const saved = await saveMeetingPage(changes, id, type);
    await publishMeeting({ siteId: site.id, id: saved, actorUserId: userId });
    return saved;
  };

  const door = siteDoor(site.id);
  const eventValues = (changes: Partial<EventDoc> = {}) =>
    eventSchema.parse({ ...eventStartingDoc([chair.member.id]), name: "Leadership summit", slug: "leadership-summit", startDate: day(20), where: "100 Main St", signup: { mode: "instant", limitSeats: false, seats: null, waitlist: true }, ...changes });
  const publishEventPage = async (changes: Partial<EventDoc> = {}) => {
    const id = await saveEvent(door, { id: null, values: eventValues(changes), actorUserId: userId, partnersOn: false });
    await publishEvent(door, { id, actorUserId: userId });
    return id;
  };

  /** A co-chair invited now, who accepts the invitation as they first sign in. */
  const coChairAccepts = async (email = `laird@${slug}.test`) => {
    await platformDb().insert(schema.invitations).values({ siteId: site.id, email, role: "co_chair", invitedByUserId: userId });
    const user = await makeUser(email);
    await claimInvitations({ userId: user.id, email });
    const member = (await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, user.id)))[0];
    await named(site.id, member.id, "Laird", "Carmichael");
    return member;
  };

  return { site, chair, CE, TA, userId, door, saveMeetingPage, publishMeetingPage, eventValues, publishEventPage, coChairAccepts, host: `${slug}.platform.test` };
}

/** A guest request, as the public form sends it. */
function guestForm(slug: string): FormData {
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
    message: "",
    consent: "yes",
    website: "",
  };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

async function meetingRefusal(work: Promise<unknown>): Promise<Record<string, string>> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(MeetingError);
  return (error as MeetingError).errors;
}

describe("who gets a page's requests, on its own", () => {
  it("joins names as a sentence does", () => {
    expect(joinNames([], "and")).toBe("");
    expect(joinNames(["Ann Lee"], "and")).toBe("Ann Lee");
    expect(joinNames(["Ann Lee", "Ben Ray"], "or")).toBe("Ann Lee or Ben Ray");
    expect(joinNames(["Ann Lee", "Ben Ray", "Cy Fox"], "and")).toBe("Ann Lee, Ben Ray and Cy Fox");
  });

  it("tells the chair what the form will say, naming chairs and never an assistant", () => {
    const people = [
      { memberId: "c1", name: "Clarence Williams", role: "chair" as const },
      { memberId: "c2", name: "Laird Carmichael", role: "co_chair" as const },
      { memberId: "a1", name: "Abeera Kay", role: "assistant" as const },
    ];
    expect(goesToLine(people, [])).toBe("");
    expect(goesToLine(people, ["c1", "c2"])).toBe("The form tells guests their request goes to Clarence Williams and Laird Carmichael.");
    expect(goesToLine(people, ["c1", "a1"])).toBe(
      "The form tells guests their request goes to Clarence Williams. Abeera Kay gets the email too, and is not named on the page.",
    );
    expect(goesToLine(people, ["a1"])).toBe(
      "No chair is ticked, so the form gives your site's name instead of a person's. Abeera Kay gets the email too, and is not named on the page.",
    );
  });

  it("asks about a chair only for upcoming pages that were made before they took their role and are theirs", () => {
    const joined = new Date("2026-12-10T12:00:00Z");
    const laird: OfferChair = { memberId: "laird", name: "Laird Carmichael", role: "co_chair", roleSince: joined, programIds: [] };
    const page = (id: string, changes: Partial<OfferPage> = {}): OfferPage => ({
      id,
      title: id,
      date: "2027-01-19",
      programId: "ce",
      createdAt: new Date("2026-12-01T12:00:00Z"),
      upcoming: true,
      recipients: ["clarence"],
      ...changes,
    });
    const pages = [
      page("before"),
      page("after", { createdAt: new Date("2026-12-11T12:00:00Z") }),
      page("over", { upcoming: false }),
      page("has-him", { recipients: ["clarence", "laird"] }),
      page("answered"),
      page("earlier", { date: "2027-01-05" }),
    ];
    const answers = [{ memberId: "laird", pageId: "answered", answeredAt: new Date("2026-12-12T12:00:00Z") }];
    expect(recipientOffers({ chairs: [laird], pages, answers })).toEqual([
      {
        memberId: "laird",
        name: "Laird Carmichael",
        role: "co_chair",
        pages: [
          { id: "earlier", title: "earlier", date: "2027-01-05" },
          { id: "before", title: "before", date: "2027-01-19" },
        ],
      },
    ]);

    // An answer from before they last took a role is asked again.
    const old = [{ memberId: "laird", pageId: "before", answeredAt: new Date("2026-12-09T12:00:00Z") }];
    expect(recipientOffers({ chairs: [laird], pages: [page("before")], answers: old })[0]?.pages).toHaveLength(1);

    // The groups a chair leads decide: a page of another program is not theirs. A page no group owns is everyone's.
    expect(pageIsTheirs({ programId: "ce" }, { programIds: [] })).toBe(true);
    expect(pageIsTheirs({ programId: "ce" }, { programIds: ["ce"] })).toBe(true);
    expect(pageIsTheirs({ programId: "ce" }, { programIds: ["ta"] })).toBe(false);
    expect(pageIsTheirs({ programId: null }, { programIds: ["ta"] })).toBe(true);
  });
});

describe("who gets a page's requests", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  it("names on the form exactly the chairs ticked on the page", async () => {
    const w = await world();
    const laird = await makeMember(w.site.id, "co_chair", "laird@alpharetta.test");
    await named(w.site.id, laird.member.id, "Laird", "Carmichael");

    const id = await w.publishMeetingPage({ sendTo: [w.chair.member.id, laird.member.id] });
    expect((await loadPublicMeeting(w.site, "january-guest-day"))?.requestsGoTo).toEqual(["Clarence Williams", "Laird Carmichael"]);

    // Unticking the co-chair takes his name off the form once the page is published again.
    await w.saveMeetingPage({ sendTo: [w.chair.member.id] }, id);
    expect((await loadPublicMeeting(w.site, "january-guest-day"))?.requestsGoTo).toEqual(["Clarence Williams", "Laird Carmichael"]);
    await publishMeeting({ siteId: w.site.id, id, actorUserId: w.userId });
    expect((await loadPublicMeeting(w.site, "january-guest-day"))?.requestsGoTo).toEqual(["Clarence Williams"]);

    // A co-chair who is on the site but not ticked is not named, which is what went wrong before.
    const request = await submitGuestRequest(w.host, "203.0.113.5", guestForm("january-guest-day"));
    expect(request.status).toBe("sent");
    expect(teamMail().map((mail) => mail.to)).toEqual(["clarence@alpharetta.test"]);
    // The guest is told who will be in touch: the chair the form named, and nobody else.
    expect(fakeWorld().sent.find((mail) => mail.subject === "We have your request for a guest seat")?.text).toContain("Clarence Williams will be in touch to confirm your seat.");
  });

  it("lets an assistant be ticked: they are emailed each request and never named on the page", async () => {
    const w = await world();
    const abeera = await makeMember(w.site.id, "assistant", "abeera@alpharetta.test");
    await named(w.site.id, abeera.member.id, "Abeera", "Kay");
    const pagesOnly = await makeMember(w.site.id, "assistant", "pages@alpharetta.test", ["meetings.edit"]);

    // Offered after the chairs; an assistant who cannot open Guests & leads is not offered.
    const choices = await loadRecipientChoices(w.site.id);
    expect(choices.map((person) => [person.memberId, person.role, person.startsTicked])).toEqual([
      [w.chair.member.id, "chair", true],
      [abeera.member.id, "assistant", true],
    ]);
    expect(choices.some((person) => person.memberId === pagesOnly.member.id)).toBe(false);

    await w.publishMeetingPage({ sendTo: [w.chair.member.id, abeera.member.id] });
    const live = await loadPublicMeeting(w.site, "january-guest-day");
    expect(live?.doc.sendTo).toEqual([w.chair.member.id, abeera.member.id]);
    expect(live?.requestsGoTo).toEqual(["Clarence Williams"]);

    await submitGuestRequest(w.host, "203.0.113.6", guestForm("january-guest-day"));
    expect(teamMail().map((mail) => mail.to).sort()).toEqual(["abeera@alpharetta.test", "clarence@alpharetta.test"]);
    // An assistant is never named to the guest either.
    const thanks = fakeWorld().sent.find((mail) => mail.subject === "We have your request for a guest seat")!;
    expect(thanks.text).toContain("Clarence Williams will be in touch");
    expect(thanks.text).not.toContain("Abeera");
  });

  it("lets a page's list decide for assistants too: one left off the page is not emailed its requests", async () => {
    const w = await world();
    const abeera = await makeMember(w.site.id, "assistant", "abeera@alpharetta.test");
    // The board would tell her about everything...
    expect((await newLeadRecipients(w.site.id)).sort()).toEqual(["abeera@alpharetta.test", "clarence@alpharetta.test"]);
    // ...but this page's list has only the chair.
    expect(await newLeadRecipients(w.site.id, { sendTo: [w.chair.member.id] })).toEqual(["clarence@alpharetta.test"]);
    expect(await newLeadRecipients(w.site.id, { sendTo: [abeera.member.id] })).toEqual(["abeera@alpharetta.test"]);
    // Nobody on the list is still on the team: the board decides, so a request is never sent to nobody.
    expect((await newLeadRecipients(w.site.id, { sendTo: [crypto.randomUUID()] })).sort()).toEqual(["abeera@alpharetta.test", "clarence@alpharetta.test"]);
  });

  it("will not publish a page whose list is empty, or whose people have all left the team", async () => {
    const w = await world();
    expect(await meetingRefusal(w.publishMeetingPage({ sendTo: [] }))).toEqual({ sendTo: NOBODY_GETS_REQUESTS });

    const laird = await makeMember(w.site.id, "co_chair", "laird@alpharetta.test");
    const id = await w.saveMeetingPage({ slug: "february-guest-day", sendTo: [laird.member.id] });
    await platformDb().update(schema.siteMembers).set({ status: "removed", removedAt: new Date() }).where(eq(schema.siteMembers.id, laird.member.id));
    expect(await meetingRefusal(publishMeeting({ siteId: w.site.id, id, actorUserId: w.userId }))).toEqual({ sendTo: NOBODY_GETS_REQUESTS });
    expect((await loadMeeting(w.site.id, id))?.status).toBe("draft");
  });

  it("will not publish an event that would send its sign-ups to nobody, and lets an assistant get them unnamed", async () => {
    const w = await world();
    const refused = await w.publishEventPage({ hostMemberIds: [], alsoSendTo: [] }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(EventError);
    expect((refused as EventError).errors).toEqual({ hosts: NOBODY_GETS_SIGNUPS });

    const abeera = await makeMember(w.site.id, "assistant", "abeera@alpharetta.test");
    const id = await w.publishEventPage({ slug: "breakfast", hostMemberIds: [w.chair.member.id], alsoSendTo: [abeera.member.id, crypto.randomUUID()] });
    expect((await loadEventSetup(w.door, id))?.draft.alsoSendTo).toEqual([abeera.member.id]);

    const form = new FormData();
    for (const [name, value] of Object.entries({
      event: "breakfast",
      name: "Gia Guest",
      email: "gia@example.com",
      phone: "(404) 555-0100",
      company: "Guest Co",
      title: "CEO",
      attendeeType: "Guest",
      groupName: "I am not a member yet",
      consent: "yes",
      website: "",
    }))
      form.set(name, value);
    expect((await submitSignup(w.host, "203.0.113.7", form)).status).toBe("sent");
    const told = fakeWorld()
      .sent.filter((mail) => mail.subject.startsWith("New event sign-up"))
      .map((mail) => mail.to)
      .sort();
    expect(told).toEqual(["abeera@alpharetta.test", "clarence@alpharetta.test"]);
  });

  describe("a co-chair who joins after a page was published", () => {
    it("is not added behind the chair's back: the chair is asked, and one click adds them to the published page", async () => {
      const w = await world();
      const id = await w.publishMeetingPage();
      const laird = await w.coChairAccepts();

      // Nothing changed on its own.
      const before = await loadPublicMeeting(w.site, "january-guest-day");
      expect(before?.doc.sendTo).toEqual([w.chair.member.id]);
      expect(before?.requestsGoTo).toEqual(["Clarence Williams"]);

      const offers = await loadRecipientOffers(w.site, "meeting");
      expect(offers).toEqual([
        { memberId: laird.id, name: "Laird Carmichael", role: "co_chair", pages: [{ id, title: "January guest day", date: day(30) }] },
      ]);

      await answerRecipientOffer({ site: w.site, kind: "meeting", memberId: laird.id, pageIds: [id], answer: "added", actorUserId: w.userId });
      const after = await loadPublicMeeting(w.site, "january-guest-day");
      expect(after?.doc.sendTo).toEqual([w.chair.member.id, laird.id]);
      expect(after?.requestsGoTo).toEqual(["Clarence Williams", "Laird Carmichael"]);
      // The draft has him too, so the next Publish keeps him, and the page shows no unpublished changes.
      expect((await loadMeeting(w.site.id, id))?.draft.sendTo).toEqual([w.chair.member.id, laird.id]);
      expect((await loadMeeting(w.site.id, id))?.hasChanges).toBe(false);
      expect(await loadRecipientOffers(w.site, "meeting")).toEqual([]);

      const audit = await platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, "meeting.recipient_added"));
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ actorUserId: w.userId, targetId: id, metadata: { memberId: laird.id } });
    });

    it("leaves the page as it is when the chair says so, and does not ask again", async () => {
      const w = await world();
      const id = await w.publishMeetingPage();
      const laird = await w.coChairAccepts();
      await answerRecipientOffer({ site: w.site, kind: "meeting", memberId: laird.id, pageIds: [id], answer: "left", actorUserId: w.userId });
      expect((await loadPublicMeeting(w.site, "january-guest-day"))?.doc.sendTo).toEqual([w.chair.member.id]);
      expect(await loadRecipientOffers(w.site, "meeting")).toEqual([]);
      await expect(
        answerRecipientOffer({ site: w.site, kind: "meeting", memberId: laird.id, pageIds: [id], answer: "added", actorUserId: w.userId }),
      ).rejects.toBeInstanceOf(OfferError);
    });

    it("asks only about the upcoming published pages of the groups they lead, and not about pages made after they joined", async () => {
      const w = await world();
      const ceFirst = await w.publishMeetingPage();
      const taPage = await w.publishMeetingPage({ slug: "advisors-day", headline: "Advisors day" }, null, w.TA);
      const past = await w.publishMeetingPage({ slug: "last-month", headline: "Last month", date: day(-20) });
      await w.saveMeetingPage({ slug: "still-a-draft", headline: "Still a draft" });
      const laird = await w.coChairAccepts();
      const later = await w.publishMeetingPage({ slug: "february-guest-day", headline: "February guest day", date: day(60) });

      const offered = async () => (await loadRecipientOffers(w.site, "meeting"))[0]?.pages.map((page) => page.id) ?? [];
      // He leads no group yet, so every upcoming published page made before he joined is his.
      expect((await offered()).sort()).toEqual([ceFirst, taPage].sort());
      expect(await offered()).not.toContain(past);
      expect(await offered()).not.toContain(later);

      // Once he leads a Trusted Advisor group, only that program's page is his.
      await makeGroup(w.site.id, { programId: "ta", internalName: "TA 01533", chairIds: [laird.id] });
      expect(await offered()).toEqual([taPage]);
    });

    it("is asked about again after being removed and invited back", async () => {
      const w = await world();
      const id = await w.publishMeetingPage();
      const laird = await w.coChairAccepts();
      await answerRecipientOffer({ site: w.site, kind: "meeting", memberId: laird.id, pageIds: [id], answer: "left", actorUserId: w.userId, now: at(-1) });
      await platformDb().update(schema.siteMembers).set({ status: "removed", removedAt: new Date() }).where(eq(schema.siteMembers.id, laird.id));
      expect(await loadRecipientOffers(w.site, "meeting")).toEqual([]);

      await platformDb().insert(schema.invitations).values({ siteId: w.site.id, email: "laird@alpharetta.test", role: "co_chair", invitedByUserId: w.userId });
      const user = (await platformDb().select().from(schema.users).where(eq(schema.users.email, "laird@alpharetta.test")))[0];
      await claimInvitations({ userId: user.id, email: user.email });
      expect((await loadRecipientOffers(w.site, "meeting"))[0]?.pages.map((page) => page.id)).toEqual([id]);
    });

    it("on an event, one click makes them a host", async () => {
      const w = await world();
      const id = await w.publishEventPage();
      const laird = await w.coChairAccepts();
      const offers = await loadRecipientOffers(w.site, "event");
      expect(offers.map((offer) => [offer.memberId, offer.pages.map((page) => page.id)])).toEqual([[laird.id, [id]]]);
      // A meeting page's question does not include events.
      expect(await loadRecipientOffers(w.site, "meeting")).toEqual([]);

      await answerRecipientOffer({ site: w.site, kind: "event", memberId: laird.id, pageIds: [id], answer: "added", actorUserId: w.userId });
      const setup = await loadEventSetup(w.door, id);
      expect(setup?.draft.hostMemberIds).toEqual([w.chair.member.id, laird.id]);
      expect(setup?.hasChanges).toBe(false);
      expect(await loadRecipientOffers(w.site, "event")).toEqual([]);
    });

    it("never reaches another site's pages", async () => {
      const w = await world();
      const other = await world("roswell");
      const theirs = await other.publishMeetingPage();
      await w.publishMeetingPage();
      const laird = await w.coChairAccepts();
      expect(await loadRecipientOffers(w.site, "meeting")).toHaveLength(1);
      await expect(
        answerRecipientOffer({ site: w.site, kind: "meeting", memberId: laird.id, pageIds: [theirs], answer: "added", actorUserId: w.userId }),
      ).rejects.toBeInstanceOf(OfferError);
      expect((await loadPublicMeeting(other.site, "january-guest-day"))?.doc.sendTo).toEqual([other.chair.member.id]);
    });
  });
});
