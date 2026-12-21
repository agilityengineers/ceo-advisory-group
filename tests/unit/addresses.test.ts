import { NextRequest, type NextFetchEvent } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { movedPagePath } from "@/features/addresses/moved";
import {
  internalGroupName,
  internalNameProblem,
  monthAndYear,
  pageAddressAsked,
  previousAfterPublish,
  publicPageName,
  suggestAddress,
} from "@/features/addresses/rules";
import { coHostDoor, siteDoor } from "@/features/events/door";
import { draftProblems as eventProblems, eventSchema, readDoc as readEvent, startingDoc as startingEvent, suggestSlug as eventSlug } from "@/features/events/rules";
import { loadEventSetup, publishEvent, saveEvent } from "@/features/events/store";
import { connectAiKey } from "@/features/landing-pages/keys";
import { draftProblems as landingProblems, editSchema, suggestSlug as landingSlug, type GenerateInput, type LandingDoc } from "@/features/landing-pages/rules";
import { generateLandingPage, isDeletedLandingSlug, loadLandingPage, publishLandingPage, removeLandingPage, saveLandingPage } from "@/features/landing-pages/store";
import {
  draftProblems,
  groupNameFor,
  meetingSchema,
  readDoc,
  startingDoc,
  suggestSlug,
  type MeetingDoc,
  type Program,
} from "@/features/meetings/rules";
import { loadMeeting, loadPublicMeeting, MeetingError, publishMeeting, saveMeeting, takenPageNames, unpublishMeeting } from "@/features/meetings/store";
import { PROGRAMS } from "@/features/programs/programs.data";
import { todayIn } from "@/features/time/zones";
import proxy from "@/proxy";
import { makeSiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { getSiteFeatures } from "@/server/features";
import { resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

const program = (id: string): Program => {
  const seed = PROGRAMS.find((candidate) => candidate.id === id)!;
  return { ...seed, exploreUrl: seed.url };
};
const CE = program("ce");
const TA = program("ta");

const day = (offset: number) => todayIn("America/New_York", new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

describe("page addresses, on their own", () => {
  it("finds an internal Vistage group name or number, however it is written", () => {
    expect(internalGroupName("ce-4321")).toBe("ce-4321");
    expect(internalGroupName("CE 4321 Alpharetta")).toBe("ce-4321");
    expect(internalGroupName("alpharetta-ce4321-guest-day")).toBe("ce4321");
    expect(internalGroupName("KE-567 guest day")).toBe("ke-567");
    expect(internalGroupName("TA 1234")).toBe("ta-1234");
    expect(internalGroupName("Vistage 1234")).toBe("vistage-1234");
    expect(internalGroupName("group-512-guest-day")).toBe("group-512");
    // A month and a year, a year after "group", and words that only start like a code are fine.
    expect(internalGroupName("ceo-peer-group-january-2027")).toBeNull();
    expect(internalGroupName("peer-group-2027")).toBeNull();
    expect(internalGroupName("central-alpharetta-2027")).toBeNull();
    expect(internalGroupName("chief-executive-january-2027")).toBeNull();
    expect(internalGroupName("trusted-advisor")).toBeNull();
  });

  it("leaves an internal name out of a name made into an address, and refuses one typed into an address", () => {
    expect(publicPageName("Alpharetta CE 4321")).toBe("alpharetta");
    expect(publicPageName("CE4321 CEO Peer Group")).toBe("ceo-peer-group");
    expect(publicPageName("CE 4321")).toBe("");
    expect(internalNameProblem("ceo-peer-group-ce-4321")).toMatch(/Leave out "ce-4321"/);
    expect(internalNameProblem("ceo-peer-group-january-2027")).toBeNull();
  });

  it("suggests the name, then the month and year, and keeps the month and year when the name is long", () => {
    expect(monthAndYear("2027-01-19")).toBe("january 2027");
    expect(monthAndYear("")).toBe("");
    expect(suggestAddress("CEO Peer Group", "2027-01-19")).toBe("ceo-peer-group-january-2027");
    expect(suggestAddress("CEO Peer Group", "")).toBe("ceo-peer-group");
    expect(suggestAddress("Alpharetta CE 4321", "2027-03-02")).toBe("alpharetta-march-2027");
    // A name that already says its year is not given a second one.
    expect(suggestAddress("Leadership Summit 2027", "2027-03-02")).toBe("leadership-summit-2027");
    const long = suggestAddress("The North Fulton and Forsyth County Chief Executive Peer Advisory Group", "2027-11-04");
    expect(long.endsWith("-november-2027")).toBe(true);
    expect(long.length).toBeLessThanOrEqual(57);
    expect(long).not.toMatch(/--|-$/);
  });

  it("keeps the address visitors used as an old one when a page moves, and forgets one the page takes back", () => {
    expect(previousAfterPublish([], null, "guest-day")).toEqual([]);
    expect(previousAfterPublish([], "guest-day", "guest-day")).toEqual([]);
    expect(previousAfterPublish([], "trusted-advisor", "chief-executive-january-2027")).toEqual(["trusted-advisor"]);
    expect(previousAfterPublish(["a", "b"], "c", "a")).toEqual(["b", "c"]);
    expect(previousAfterPublish(["a"], "a", "b")).toEqual(["a"]);
  });

  it("knows a page address when one is asked for, and nothing else", () => {
    expect(pageAddressAsked("/meetings/trusted-advisor")).toEqual({ folder: "meetings", slug: "trusted-advisor" });
    expect(pageAddressAsked("/events/summit/")).toEqual({ folder: "events", slug: "summit" });
    expect(pageAddressAsked("/for/makers-north-atlanta")).toEqual({ folder: "for", slug: "makers-north-atlanta" });
    expect(pageAddressAsked("/meetings")).toBeNull();
    expect(pageAddressAsked("/meetings/a/b")).toBeNull();
    expect(pageAddressAsked("/meetings/Not A Name")).toBeNull();
    expect(pageAddressAsked("/speakers/jane")).toBeNull();
  });

  it("names a meeting page after its group, or its type when no group has it, and never after an internal name", () => {
    expect(suggestSlug(CE, "2027-01-19", "CEO Peer Group")).toBe("ceo-peer-group-january-2027");
    expect(suggestSlug(CE, "2027-01-19")).toBe("chief-executive-january-2027");
    expect(suggestSlug(TA, "")).toBe("trusted-advisor");
    expect(suggestSlug(CE, "2027-01-19", "CE 4321")).toBe("chief-executive-january-2027");
    expect(suggestSlug(CE, "2027-01-19", "Alpharetta CE 4321")).toBe("alpharetta-january-2027");

    // A group's name here is its public name: the Vistage name or number (`label`) never makes an address.
    const groups = [
      { id: "g1", name: "Trusted Advisor Circle", label: "TA 01533", programId: "ta", chairMemberIds: ["m1"] },
      { id: "g2", name: "Morning CEO Group", label: "CE 1111", programId: "ce", chairMemberIds: ["m1"] },
      { id: "g3", name: "CEO Peer Group", label: "CE 2222", programId: "ce", chairMemberIds: ["m2"] },
      { id: "g4", name: "", label: "KE 3333", programId: "ke", chairMemberIds: ["m1"] },
    ];
    // The page's own group first; then the group led by a chair the page sends requests to; any group of the type otherwise.
    expect(groupNameFor(groups, { programId: "ce", sendTo: ["m1"], groupId: "g3" })).toBe("CEO Peer Group");
    expect(groupNameFor(groups, { programId: "ce", sendTo: ["m2"], groupId: "" })).toBe("CEO Peer Group");
    expect(groupNameFor(groups, { programId: "ce", sendTo: [], groupId: "" })).toBe("Morning CEO Group");
    expect(groupNameFor(groups, { programId: "sb", sendTo: ["m1"], groupId: "" })).toBe("");
    // A group with no public name gives none: the address says the type.
    expect(groupNameFor(groups, { programId: "ke", sendTo: ["m1"], groupId: "g4" })).toBe("");
  });

  it("follows the type and the date on a new page until the chair types a name, and treats an older page's name as chosen", () => {
    expect(startingDoc(CE, []).slugTyped).toBe(false);
    expect(readDoc({ slug: "trusted-advisor" }).slugTyped).toBe(true);
    expect(readDoc({ slug: "x", slugTyped: false }).slugTyped).toBe(false);
    expect(meetingSchema.parse({ ...startingDoc(CE, []), slugTyped: undefined }).slugTyped).toBe(true);
  });

  it("refuses an internal group name in the address of a meeting page, an event and a landing page", () => {
    expect(draftProblems({ ...startingDoc(CE, []), slug: "ce-4321-guest-day" }).slug).toMatch(/internal Vistage group/);
    expect(draftProblems({ ...startingDoc(CE, []), slug: "ceo-peer-group-january-2027" }).slug).toBeUndefined();
    expect(eventProblems({ ...startingEvent([]), name: "Summit", slug: "vistage-1234-summit" }).slug).toMatch(/internal Vistage group/);
    expect(eventProblems({ ...startingEvent([]), name: "Summit", slug: "summit-march-2027" }).slug).toBeUndefined();
    const landing = { slug: "ta-1234-makers", copy: { challenges: [], faqs: [] }, articles: { on: false } } as unknown as LandingDoc;
    expect(landingProblems(landing).slug).toMatch(/internal Vistage group/);
  });

  it("names an event after its name and the month it starts, and a landing page without an internal name", () => {
    expect(eventSlug("Leadership Summit", "2027-03-02")).toBe("leadership-summit-march-2027");
    expect(eventSlug("Leadership Summit 2027", "2027-03-02")).toBe("leadership-summit-2027");
    expect(eventSlug("Leadership Summit")).toBe("leadership-summit");
    expect(eventSlug("")).toBe("event");
    expect(eventSlug("CE 4321")).toBe("event");
    expect(startingEvent([]).slugTyped).toBe(false);
    expect(readEvent({ slug: "summit" }).slugTyped).toBe(true);
    expect(landingSlug("Manufacturing", "North Atlanta CE 4321", new Set())).toBe("manufacturing-north-atlanta");
  });
});

/** What the request proxy answers for an address on a host. */
async function visit(host: string, path: string, headers: Record<string, string> = {}) {
  const request = new NextRequest(`http://${host}${path}`, { headers: { host, ...headers } });
  const response = (await proxy(request, {} as NextFetchEvent))!;
  return { status: response.status, location: response.headers.get("location") };
}

describe("old addresses lead to the page", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  async function meetingWorld(slug = "alpharetta") {
    await makeSite(slug);
    const site = (await findSiteBySlug(slug))!;
    const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
    const values = (type: Program, changes: Partial<MeetingDoc> = {}) =>
      meetingSchema.parse({ ...startingDoc(type, [chair.member.id]), date: "2027-01-19", startTime: "08:00", endTime: "16:00", ...changes });
    const save = (type: Program, changes: Partial<MeetingDoc>, id: string | null = null) =>
      saveMeeting({ siteId: site.id, id, values: values(type, changes), actorUserId: chair.user.id });
    const publish = (id: string) => publishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
    return { site, chair, save, publish, host: `${slug}.platform.test` };
  }

  it("keeps following on a saved draft, and stops once the chair types a name or the page is published", async () => {
    const { site, save, publish } = await meetingWorld();
    // Trusted Advisor first, saved with its suggested name.
    const id = await save(TA, { slug: suggestSlug(TA, "2027-01-19"), slugTyped: false });
    const draft = (await loadMeeting(site.id, id))!.draft;
    expect(draft).toMatchObject({ slug: "trusted-advisor-january-2027", slugTyped: false });

    // Back on the page, Chief Executive: the screen gives it the new type's name, which the draft keeps.
    await save(CE, { slug: suggestSlug(CE, draft.date), slugTyped: false }, id);
    expect((await loadMeeting(site.id, id))!.draft).toMatchObject({ programId: "ce", slug: "chief-executive-january-2027", slugTyped: false });

    await publish(id);
    expect((await loadMeeting(site.id, id))!.draft.slugTyped).toBe(true);
    expect((await loadPublicMeeting(site, "chief-executive-january-2027"))!.doc.slugTyped).toBe(true);
  });

  it("answers a published meeting page's old address with a permanent redirect, keeping the query", async () => {
    const { site, save, publish, host } = await meetingWorld();
    await switchOn(site.id, "meetings");
    const id = await save(CE, { slug: "trusted-advisor" });
    await publish(id);
    expect(await visit(host, "/meetings/trusted-advisor")).toMatchObject({ status: 200, location: null });

    // The chair chooses a new address and publishes: the old one now leads to it.
    await save(CE, { slug: "ceo-peer-group-january-2027" }, id);
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBeNull();
    await publish(id);
    expect(await loadPublicMeeting(site, "trusted-advisor")).toBeNull();
    expect(await loadPublicMeeting(site, "ceo-peer-group-january-2027")).not.toBeNull();
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBe("/meetings/ceo-peer-group-january-2027");
    expect(await visit(host, "/meetings/trusted-advisor?from=email")).toEqual({ status: 301, location: "http://alpharetta.platform.test/meetings/ceo-peer-group-january-2027?from=email" });
    expect(await visit(host, "/meetings/ceo-peer-group-january-2027")).toMatchObject({ status: 200 });
    // Through the Cloudflare Worker, on a chair's own domain: the same address, over https.
    expect(await visit("origin.example", "/meetings/trusted-advisor", { "x-site-host": host, "x-edge-secret": "edge-secret-for-tests" })).toEqual({
      status: 301,
      location: "https://alpharetta.platform.test/meetings/ceo-peer-group-january-2027",
    });

    // A second move: both old addresses lead to the page as it is today, in one step.
    await save(CE, { slug: "guest-day-january-2027" }, id);
    await publish(id);
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBe("/meetings/guest-day-january-2027");
    expect(await movedPagePath(host, "/meetings/ceo-peer-group-january-2027")).toBe("/meetings/guest-day-january-2027");

    // The audit log says where the page moved from.
    const logged = await platformDb().select().from(schema.auditLog);
    expect(logged.filter((row) => row.action === "meeting.published").map((row) => (row.metadata as { movedFrom?: string }).movedFrom)).toEqual([
      undefined,
      "trusted-advisor",
      "ceo-peer-group-january-2027",
    ]);
  });

  it("gives an old address to no other page, lets the page take it back, and leads nowhere while the page is down or switched off", async () => {
    const { site, save, publish, chair, host } = await meetingWorld();
    await switchOn(site.id, "meetings");
    const id = await save(CE, { slug: "trusted-advisor" });
    await publish(id);
    await save(CE, { slug: "chief-executive-january-2027" }, id);
    await publish(id);

    // Another page may not take the old address: links to it still lead to the first page.
    expect(await takenPageNames(site.id, null)).toContain("trusted-advisor");
    const refused = await save(TA, { slug: "trusted-advisor" }).then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(MeetingError);
    expect((refused as MeetingError).errors.slug).toMatch(/used that page name before/);

    // Taken down: the old address leads nowhere, as the new one does.
    await unpublishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBeNull();
    await publish(id);
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBe("/meetings/chief-executive-january-2027");

    // Switched off: no working address, old or new.
    await switchOn(site.id, "meetings", false);
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBeNull();
    await switchOn(site.id, "meetings");

    // The page takes its old address back: it is no longer an old one.
    await save(CE, { slug: "trusted-advisor" }, id);
    await publish(id);
    expect(await movedPagePath(host, "/meetings/trusted-advisor")).toBeNull();
    expect(await movedPagePath(host, "/meetings/chief-executive-january-2027")).toBe("/meetings/trusted-advisor");
  });

  it("never sends one site's visitors to another site's page", async () => {
    const a = await meetingWorld("alpharetta");
    const b = await meetingWorld("bravo");
    await switchOn(a.site.id, "meetings");
    await switchOn(b.site.id, "meetings");
    const id = await a.save(CE, { slug: "trusted-advisor" });
    await a.publish(id);
    await a.save(CE, { slug: "chief-executive-january-2027" }, id);
    await a.publish(id);
    expect(await movedPagePath(b.host, "/meetings/trusted-advisor")).toBeNull();
    expect(await visit(b.host, "/meetings/trusted-advisor")).toMatchObject({ status: 200, location: null });
    // Dashboards are not chair sites.
    expect(await movedPagePath("app.platform.test", "/meetings/trusted-advisor")).toBeNull();
  });

  it("does the same for an event", async () => {
    await makeSite("juliet");
    const site = (await findSiteBySlug("juliet"))!;
    await switchOn(site.id, "events");
    const chair = await makeMember(site.id, "chair", "chair@juliet.test");
    const door = siteDoor(site.id);
    const values = (changes: Record<string, unknown>) =>
      eventSchema.parse({ ...startingEvent([chair.member.id]), name: "Leadership Summit",
        startDate: day(30),
        where: "100 Main St",
        signup: { mode: "instant", limitSeats: true, seats: 20, waitlist: true },
        ...changes,
      });
    const id = await saveEvent(door, { id: null, values: values({ slug: "summit" }), actorUserId: chair.user.id, partnersOn: false });
    await publishEvent(door, { id, actorUserId: chair.user.id });
    expect((await loadEventSetup(door, id))!.draft.slugTyped).toBe(true);

    await saveEvent(door, { id, values: values({ slug: "leadership-summit-2027" }), actorUserId: chair.user.id, partnersOn: false });
    await publishEvent(door, { id, actorUserId: chair.user.id });
    const host = "juliet.platform.test";
    expect(await visit(host, "/events/summit")).toEqual({ status: 301, location: "http://juliet.platform.test/events/leadership-summit-2027" });

    // No other event may take the old address.
    const other = saveEvent(door, { id: null, values: values({ slug: "summit" }), actorUserId: chair.user.id, partnersOn: false });
    await expect(other).rejects.toMatchObject({ errors: { slug: expect.stringMatching(/used that address before/) } });

    // A co-host from another group works through the event's own door, and a move they publish is kept the same way.
    const coHost = coHostDoor(site.id, id);
    await saveEvent(coHost, { id, values: values({ slug: "spring-summit-2027" }), actorUserId: chair.user.id, partnersOn: false });
    await publishEvent(coHost, { id, actorUserId: chair.user.id });
    expect(await movedPagePath(host, "/events/summit")).toBe("/events/spring-summit-2027");
    expect(await movedPagePath(host, "/events/leadership-summit-2027")).toBe("/events/spring-summit-2027");
  });

  it("does the same for a landing page", async () => {
    await makeSite("lima");
    const site = (await findSiteBySlug("lima"))!;
    await switchOn(site.id, "ai_landing_pages");
    const chair = await makeMember(site.id, "chair", "chair@lima.test");
    const viewer = {
      userId: chair.user.id,
      email: chair.user.email,
      name: chair.user.email,
      isSuperAdmin: false,
      memberships: [{ memberId: chair.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair" as const, capabilities: null }],
    };
    const context = makeSiteContext(viewer, site, await getSiteFeatures(site.id))!;
    await connectAiKey(context, "anthropic", "sk-ant-test-key-for-addresses-Z1y2");
    const input: GenerateInput = {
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
    };
    const id = await generateLandingPage(context, input);
    const actor = { siteId: site.id, id, actorUserId: chair.user.id };
    await publishLandingPage(actor);
    const first = (await loadLandingPage(site.id, id))!.draft;
    expect(first.slug).toBe("manufacturing-north-atlanta");

    const edit = (doc: LandingDoc, slug: string) =>
      editSchema.parse({ slug, meeting: doc.meeting, sections: doc.sections, memberVideos: doc.memberVideos, copy: doc.copy, chairs: doc.chairs, articles: doc.articles });
    await saveLandingPage({ ...actor, values: edit(first, "makers-north-atlanta") });
    await publishLandingPage(actor);
    expect(await visit("lima.platform.test", "/for/manufacturing-north-atlanta?utm_source=mail")).toEqual({
      status: 301,
      location: "http://lima.platform.test/for/makers-north-atlanta?utm_source=mail",
    });

    // No other landing page may take the old address.
    const second = await generateLandingPage(context, { ...input, area: "Buckhead" });
    const other = (await loadLandingPage(site.id, second))!.draft;
    await expect(saveLandingPage({ ...actor, id: second, values: edit(other, "manufacturing-north-atlanta") })).rejects.toMatchObject({
      errors: { slug: expect.stringMatching(/used that page name before/) },
    });

    // Deleted, the page's addresses old and new lead to the site's front page instead.
    await removeLandingPage(actor);
    expect(await movedPagePath("lima.platform.test", "/for/manufacturing-north-atlanta")).toBeNull();
    expect(await isDeletedLandingSlug(site.id, "manufacturing-north-atlanta")).toBe(true);
    expect(await isDeletedLandingSlug(site.id, "makers-north-atlanta")).toBe(true);
  });
});
