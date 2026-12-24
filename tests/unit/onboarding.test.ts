import { monthAndYear } from "@/features/addresses/rules";
import { readFileSync } from "node:fs";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Program } from "@/features/meetings/rules";
import type { StepState } from "@/features/onboarding/actions";
import type { TeamContext } from "@/features/team/team";
import type { SiteContext } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import type { SiteRole } from "@/server/db/schema";

/**
 * Get started: a chair's or co-chair's guided first set-up.
 *
 * The rules are checked on their own. Everything else runs against real
 * rows, through the same doors the product uses. The server actions are
 * called as a browser would call them: whoever is signed in is all they
 * know, and a clean save answers by sending the chair on to the next step.
 */
const browser = vi.hoisted(() => {
  class Redirected extends Error {
    constructor(readonly to: string) {
      super(`redirect to ${to}`);
    }
  }
  return { viewer: null as Viewer | null, Redirected };
});
vi.mock("@/server/auth/viewer", async (original) => ({ ...(await original<object>()), getViewer: async () => browser.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new browser.Redirected(to);
  },
  notFound: () => {
    throw new Error("not found");
  },
}));

const { loadChairGroups, loadChairPageSetup, loadPublicChairPage, saveChairGroups } = await import("@/features/chair-page/store");
const { changeFrontPage } = await import("@/features/front-page/edit");
const { loadFrontPage } = await import("@/features/front-page/store");
const { meetingSchema, publishProblems, startingDoc } = await import("@/features/meetings/rules");
const { listMeetings, loadMeeting, publishMeeting, removeMeeting, saveMeeting } = await import("@/features/meetings/store");
const { finishAction, saveAboutAction, saveGroupsAction, saveLogisticsAction, saveWebsiteAction, setAsideAction } = await import(
  "@/features/onboarding/actions"
);
const {
  CADENCE_LABEL,
  CADENCES,
  FIRST_MEETING,
  NO_USUAL_MEETING,
  ORDINALS,
  STEP_INFO,
  STEP_KEYS,
  WEEKDAYS,
  fieldErrors,
  finishNeeds,
  groupsSchema,
  isStepKey,
  listOf,
  logisticsProblems,
  logisticsSchema,
  nextStep,
  previousStep,
  progress,
  readAnswers,
  resumeStep,
  scheduleSentence,
  stepNeeds,
  stepsFor,
  usualFrom,
  venueLine,
  websiteSchema,
} = await import("@/features/onboarding/rules");
const {
  finishOnboarding,
  listedIn,
  loadOnboarding,
  loadOnboardingState,
  loadPublishPlan,
  markStep,
  membershipToSetUp,
  onboardingAccess,
  OnboardingError,
  onboardingStanding,
  saveGroupsStep,
  saveLogisticsStep,
  saveWebsiteStep,
  setAside,
} = await import("@/features/onboarding/store");
const { PROGRAMS } = await import("@/features/programs/programs.data");
const { landingPath } = await import("@/features/settings/landing");
const { profileSchema, saveProfile } = await import("@/features/settings/profile");
const { loadProfile, profileHasName } = await import("@/features/settings/queries");
const { changeRole, invitePerson } = await import("@/features/team/team");
const { formatDay, todayIn } = await import("@/features/time/zones");
const { makeSiteContext, NotAllowedError } = await import("@/server/auth/guards");
const { claimInvitations } = await import("@/server/auth/viewer");
const { ensureFirstSite, ensureReferenceData } = await import("@/server/bootstrap");
const { createChairSite } = await import("@/server/chair-sites");
const { platformDb, schema, siteDb } = await import("@/server/db/client");
const { getSiteFeatures } = await import("@/server/features");
const { createInvitation, ONBOARDING_META } = await import("@/server/invitations");
const { resetFakeWorld } = await import("@/server/services/fake-world");
const { findSiteBySlug, forgetSiteCache } = await import("@/server/tenancy/sites");
const { buildNav } = await import("@/ui/nav");
const { firstScreen, shellForSite } = await import("@/ui/shell");
const { makeMember, makeSite, makeUser, resetDatabase, switchOn } = await import("./helpers");

type Site = Awaited<ReturnType<typeof makeSite>>;
type Person = Awaited<ReturnType<typeof makeMember>>;

const REFUSED = "You do not have access to do that.";
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";
const NOT_FOUND = "Your set-up could not be found.";
const ALL_STEPS = ["about", "groups", "logistics", "website", "review"];
const IDLE: StepState = { ok: true };
const GET_STARTED = "/dashboard/alpha/get-started";

const program = (id: string): Program => {
  const seed = PROGRAMS.find((candidate) => candidate.id === id)!;
  return { ...seed, exploreUrl: seed.url };
};
const CE = program("ce");

/** A date some days from today, as the site's own calendar sees it. "Today" is read once, so every date in a test agrees with the others. */
const STARTED = Date.now();
const day = (offset: number, zone = "America/New_York") => todayIn(zone, new Date(STARTED + offset * 24 * 60 * 60 * 1000));

const blankProfile = { firstName: "", lastName: "", title: "", company: "", phone: "", publicEmail: "", cityState: "", linkedinUrl: "", bookingUrl: "", shortBio: "" };

/** The signed-in person as the sign-in layer hands them over, built from real rows. */
function viewerOf(site: Site, person: Person, options: { superAdmin?: boolean } = {}): Viewer {
  return {
    userId: person.user.id,
    email: person.user.email,
    name: person.user.email,
    isSuperAdmin: options.superAdmin ?? false,
    memberships: [
      { memberId: person.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: person.member.role, capabilities: person.member.capabilities },
    ],
  };
}

/** What that person may do on the site right now: the site and its switches are read again each time. */
async function contextOf(site: Pick<Site, "id" | "slug">, viewer: Viewer): Promise<SiteContext> {
  const fresh = (await findSiteBySlug(site.slug))!;
  return makeSiteContext(viewer, fresh, await getSiteFeatures(site.id))!;
}

/** Starts a person's set-up, as accepting a marked invitation does. */
async function startSetUp(site: Site, person: Person, values: Partial<typeof schema.chairOnboarding.$inferInsert> = {}) {
  await siteDb(site.id, (tx) => tx.insert(schema.chairOnboarding).values({ siteId: site.id, memberId: person.member.id, ...values }));
}

const setUpOf = async (person: Person) =>
  (await platformDb().select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, person.member.id)))[0];
const setUps = () => platformDb().select().from(schema.chairOnboarding);
const record = (action: string) => platformDb().select().from(schema.auditLog).where(eq(schema.auditLog.action, action));

/** Gives a chair the name their profile shows. */
async function named(site: Site, person: Person, firstName: string, lastName: string) {
  await saveProfile({
    siteId: site.id,
    memberId: person.member.id,
    values: profileSchema.parse({ ...blankProfile, firstName, lastName }),
    actorUserId: person.user.id,
  });
}

/** The labels of every link in a menu, in order. */
const labels = (nav: ReturnType<typeof buildNav>) => nav.flatMap((part) => part.links.map((link) => link.label));

/** One group as "Your groups" sends it. */
// The name a chair types for a group here is both what the dashboard calls it and what visitors read.
const group = (name: string, changes: Record<string, unknown> = {}) => ({ internalName: name, publicName: name, programId: "ce", customType: "", description: "", linksTo: "meeting", ...changes });
const groupsInput = (list: Record<string, unknown>[]) => groupsSchema.parse({ groups: list }).groups;

/** What "When and where you meet" sends, with only what a test cares about changed. */
const logisticsSent = (changes: Record<string, unknown> = {}) => ({
  timeZone: "America/New_York",
  cadence: "monthly",
  ordinal: "second",
  weekday: "tuesday",
  note: "",
  startTime: "08:00",
  endTime: "16:00",
  venueName: "The Commerce Club",
  venueAddress: "34 Broad St NW, Atlanta",
  meetings: [],
  ...changes,
});
const logistics = (changes: Record<string, unknown> = {}) => logisticsSchema.parse(logisticsSent(changes));
/** One line of "Your next meeting". */
const dated = (ref: string, date: string, programId = "") => ({ ref, programId, date });
const USUAL = {
  cadence: "monthly",
  ordinal: "second",
  weekday: "tuesday",
  note: "",
  startTime: "08:00",
  endTime: "16:00",
  venueName: "The Commerce Club",
  venueAddress: "34 Broad St NW, Atlanta",
};

/** What "Your website" sends. */
const websiteSent = (changes: Record<string, unknown> = {}) => ({
  template: "modern",
  businessLine: "Alpha CEO Group LLC",
  address: "34 Broad St NW, Atlanta, GA 30303",
  chairPageMode: "own",
  vistageUrl: "",
  ...changes,
});
const website = (changes: Record<string, unknown> = {}) => websiteSchema.parse(websiteSent(changes));

/** What a refused step says, and the fields it marks. */
async function refusal(work: Promise<unknown>): Promise<{ message: string; errors: Record<string, string> }> {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(OnboardingError);
  const refused = error as InstanceType<typeof OnboardingError>;
  return { message: refused.message, errors: refused.errors };
}

/** What the last step would list as going live, as the chair's own screen sends it back with Publish and finish. */
async function shown(context: SiteContext) {
  return listedIn(await loadPublishPlan(context, (await loadOnboarding(context))!));
}

/** A chair site whose chair has begun Get started. */
async function world(slug = "alpha") {
  const site = await makeSite(slug);
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  await startSetUp(site, chair);
  const viewer = viewerOf(site, chair);
  const ids = { siteId: site.id, memberId: chair.member.id, actorUserId: chair.user.id };
  return {
    site,
    chair,
    viewer,
    context: () => contextOf(site, viewer),
    state: async () => (await loadOnboardingState(site.id, chair.member.id))!,
    view: async () => (await loadOnboarding(await contextOf(site, viewer)))!,
    saveGroups: (list: Record<string, unknown>[]) => saveGroupsStep({ ...ids, groups: groupsInput(list), coChairsOn: true }),
    saveLogistics: async (changes: Record<string, unknown> = {}) =>
      saveLogisticsStep({ site: (await findSiteBySlug(slug))!, memberId: chair.member.id, values: logistics(changes), actorUserId: chair.user.id }),
    saveWebsite: (changes: Record<string, unknown> = {}, chairPage = true) =>
      saveWebsiteStep({ editor: { siteId: site.id, userId: chair.user.id, coChairsOn: true, landingPagesOn: false }, memberId: chair.member.id, values: website(changes), chairPage }),
  };
}

/** A date as a page name made by Get started ends: "january-2027". */
const month = (date: string) => monthAndYear(date).replace(" ", "-");

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  browser.viewer = null;
});

describe("Get started rules, on their own", () => {
  const all = stepsFor({ chairPage: true, meetings: true, frontPage: true });
  const short = stepsFor({ chairPage: false, meetings: false, frontPage: true });

  it("shows only the steps whose screens are switched on for the site, in order", () => {
    expect(STEP_KEYS).toEqual(["about", "groups", "logistics", "website", "review"]);
    expect(STEP_KEYS.map((key) => STEP_INFO[key].title)).toEqual(["About you", "Your groups", "When and where you meet", "Your website", "Review and publish"]);
    expect(stepsFor({ chairPage: true, meetings: true, frontPage: true })).toEqual(["about", "groups", "logistics", "website", "review"]);
    // Groups are listed on the chair page, so that step needs Chair page.
    expect(stepsFor({ chairPage: false, meetings: true, frontPage: true })).toEqual(["about", "logistics", "website", "review"]);
    // The time zone and the first meeting pages need Group meeting pages.
    expect(stepsFor({ chairPage: true, meetings: false, frontPage: true })).toEqual(["about", "groups", "website", "review"]);
    expect(stepsFor({ chairPage: false, meetings: false, frontPage: true })).toEqual(["about", "website", "review"]);

    expect(isStepKey("logistics")).toBe(true);
    for (const other of ["billing", "", "About", undefined, null, 3]) expect(isStepKey(other), String(other)).toBe(false);
  });

  it("moves forward and back through the steps a chair has", () => {
    expect(nextStep(all, "about")).toBe("groups");
    expect(nextStep(all, "groups")).toBe("logistics");
    expect(nextStep(all, "website")).toBe("review");
    expect(nextStep(all, "review")).toBeNull();
    expect(nextStep(short, "about")).toBe("website");
    // A step this chair is not shown leads nowhere.
    expect(nextStep(short, "groups")).toBeNull();

    expect(previousStep(all, "about")).toBeNull();
    expect(previousStep(all, "groups")).toBe("about");
    expect(previousStep(all, "review")).toBe("website");
    expect(previousStep(short, "website")).toBe("about");
    expect(previousStep(short, "logistics")).toBeNull();
  });

  it("picks up at the first step not ticked off, and at the last when all are", () => {
    expect(resumeStep(all, [])).toBe("about");
    expect(resumeStep(all, ["about"])).toBe("groups");
    // A step skipped on the way is where they pick up.
    expect(resumeStep(all, ["about", "logistics", "website"])).toBe("groups");
    expect(resumeStep(all, ["about", "groups", "logistics", "website"])).toBe("review");
    expect(resumeStep(all, [...all])).toBe("review");
    // Ticks for steps no longer shown, or for anything else, are passed over.
    expect(resumeStep(short, ["about", "groups", "logistics", "billing"])).toBe("website");
  });

  it("counts progress over the steps shown", () => {
    expect(progress(all, [])).toEqual({ done: 0, total: 5, percent: 0 });
    expect(progress(all, ["about", "groups"])).toEqual({ done: 2, total: 5, percent: 40 });
    expect(progress(all, [...all])).toEqual({ done: 5, total: 5, percent: 100 });
    expect(progress(short, ["about", "groups", "logistics"])).toEqual({ done: 1, total: 3, percent: 33 });
    expect(progress(all, ["about", "about", "billing"])).toEqual({ done: 1, total: 5, percent: 20 });
    expect(progress([], [])).toEqual({ done: 0, total: 0, percent: 100 });
  });

  it("says how a group usually meets in one line", () => {
    // The stored values are the ones Insta Newsletter keeps for the same questions.
    expect(CADENCES).toEqual(["monthly", "six_weeks", "other"]);
    expect(ORDINALS).toEqual(["first", "second", "third", "fourth", "last"]);
    expect(WEEKDAYS).toEqual(["monday", "tuesday", "wednesday", "thursday", "friday"]);
    expect(CADENCES.map((value) => CADENCE_LABEL[value])).toEqual(["Monthly", "Every six weeks", "Other"]);

    expect(scheduleSentence({ cadence: "monthly", ordinal: "second", weekday: "tuesday", note: "" })).toBe("Second Tuesday of each month");
    expect(scheduleSentence({ cadence: "monthly", ordinal: "last", weekday: "friday", note: "ignored" })).toBe("Last Friday of each month");
    expect(scheduleSentence({ cadence: "monthly", ordinal: "", weekday: "tuesday", note: "" })).toBe("Monthly");
    expect(scheduleSentence({ cadence: "monthly", ordinal: "second", weekday: "", note: "" })).toBe("Monthly");
    expect(scheduleSentence({ cadence: "six_weeks", ordinal: "second", weekday: "tuesday", note: "" })).toBe("Every six weeks");
    expect(scheduleSentence({ cadence: "other", ordinal: "", weekday: "", note: "The Thursday after the first Monday" })).toBe("The Thursday after the first Monday");
    expect(scheduleSentence({ cadence: "other", ordinal: "", weekday: "", note: "" })).toBe("");
    expect(scheduleSentence({ cadence: "", ordinal: "second", weekday: "tuesday", note: "A note" })).toBe("");
  });

  it("writes the venue as one line, held to the length of a meeting page's Location", () => {
    expect(venueLine({ venueName: "The Commerce Club", venueAddress: "34 Broad St NW, Atlanta" })).toBe("The Commerce Club, 34 Broad St NW, Atlanta");
    expect(venueLine({ venueName: "  The Commerce Club ", venueAddress: "" })).toBe("The Commerce Club");
    expect(venueLine({ venueName: "", venueAddress: " 34 Broad St NW " })).toBe("34 Broad St NW");
    expect(venueLine({ venueName: " ", venueAddress: "" })).toBe("");
    const long = venueLine({ venueName: "V".repeat(120), venueAddress: "A".repeat(300) });
    expect(long).toHaveLength(300);
    expect(long.startsWith(`${"V".repeat(120)}, A`)).toBe(true);
  });

  it("reads whatever was stored into answers the screens can use", () => {
    const nothing = { usual: NO_USUAL_MEETING, meetings: {} };
    expect(NO_USUAL_MEETING).toEqual({ cadence: "", ordinal: "", weekday: "", note: "", startTime: "", endTime: "", venueName: "", venueAddress: "" });
    for (const rubbish of [null, undefined, "nonsense", 7, true, [], {}, { usual: "monthly", meetings: [1, 2] }, { usual: null, meetings: "none" }]) {
      expect(readAnswers(rubbish), JSON.stringify(rubbish)).toEqual(nothing);
    }

    // The wrong kind of value in a field reads as "not said yet".
    expect(
      readAnswers({ usual: { cadence: "weekly", ordinal: 2, weekday: "saturday", note: 42, startTime: "25:00", endTime: "8am", venueName: ["x"], venueAddress: null } }),
    ).toEqual(nothing);

    const page = "11111111-1111-4111-8111-111111111111";
    const groupId = (n: number) => `2222222${n}-2222-4222-8222-222222222222`;
    const read = readAnswers({
      usual: {
        cadence: "monthly",
        ordinal: "second",
        weekday: "tuesday",
        note: "n".repeat(200),
        startTime: "08:00",
        endTime: "16:00",
        venueName: "v".repeat(150),
        venueAddress: "a".repeat(400),
      },
      meetings: {
        [groupId(1)]: { pageId: page, date: "2026-03-12" },
        first: { pageId: page, date: "2026-04-09" },
        // Not a group: the key is neither a group's id nor "first".
        "someone-elses": { pageId: page, date: "2026-03-12" },
        // Not a date.
        [groupId(2)]: { pageId: page, date: "2026-02-31" },
        [groupId(3)]: { pageId: page, date: 20260312 },
        [groupId(4)]: { pageId: page },
        // Not a page.
        [groupId(5)]: { pageId: "page-7", date: "2026-03-12" },
        [groupId(6)]: "2026-03-12",
      },
      extra: "passed over",
    });
    expect(read.usual).toEqual({
      cadence: "monthly",
      ordinal: "second",
      weekday: "tuesday",
      note: "n".repeat(160),
      startTime: "08:00",
      endTime: "16:00",
      venueName: "v".repeat(120),
      venueAddress: "a".repeat(300),
    });
    expect(read.meetings).toEqual({
      [groupId(1)]: { pageId: page, date: "2026-03-12" },
      first: { pageId: page, date: "2026-04-09" },
    });
    expect(FIRST_MEETING).toBe("first");
  });

  it("stores a week and a day only for a monthly group, and a note only for Other", () => {
    const sent = (changes: Record<string, unknown> = {}) => logistics({ note: "The Thursday after the first Monday", venueName: " The  Commerce Club ", ...changes });
    expect(usualFrom(sent())).toEqual({ ...USUAL, note: "" });
    expect(usualFrom(sent({ cadence: "six_weeks" }))).toEqual({ ...USUAL, cadence: "six_weeks", ordinal: "", weekday: "", note: "" });
    expect(usualFrom(sent({ cadence: "other" }))).toEqual({ ...USUAL, cadence: "other", ordinal: "", weekday: "", note: "The Thursday after the first Monday" });
    expect(usualFrom(sent({ cadence: "" }))).toEqual({ ...USUAL, cadence: "", ordinal: "", weekday: "", note: "" });
  });

  it("needs an end time after the start time, when both are given", () => {
    expect(logisticsProblems({ startTime: "08:00", endTime: "16:00" })).toEqual({});
    expect(logisticsProblems({ startTime: "16:00", endTime: "08:00" })).toEqual({ endTime: "The end time must be after the start time." });
    expect(logisticsProblems({ startTime: "08:00", endTime: "08:00" })).toEqual({ endTime: "The end time must be after the start time." });
    expect(logisticsProblems({ startTime: "", endTime: "08:00" })).toEqual({});
    expect(logisticsProblems({ startTime: "08:00", endTime: "" })).toEqual({});
    expect(logisticsProblems({ startTime: "", endTime: "" })).toEqual({});
  });

  it("names what a step still needs, and that finishing needs only the chair's name", () => {
    const facts = (firstName: string, lastName: string, groupCount = 0) => ({ firstName, lastName, groupCount });
    expect(stepNeeds("about", facts("", ""))).toEqual(["your first name", "your last name"]);
    expect(stepNeeds("about", facts("Ann", " "))).toEqual(["your last name"]);
    expect(stepNeeds("about", facts(" ", "Lee"))).toEqual(["your first name"]);
    expect(stepNeeds("about", facts("Ann", "Lee"))).toEqual([]);
    expect(stepNeeds("groups", facts("Ann", "Lee", 0))).toEqual(["at least one group"]);
    expect(stepNeeds("groups", facts("", "", 2))).toEqual([]);
    for (const step of ["logistics", "website", "review"] as const) expect(stepNeeds(step, facts("", "")), step).toEqual([]);

    expect(finishNeeds(facts("", ""))).toEqual(["your first name", "your last name"]);
    expect(finishNeeds(facts("Ann", ""))).toEqual(["your last name"]);
    // No group, no meeting, no template: a chair can still finish.
    expect(finishNeeds(facts("Ann", "Lee", 0))).toEqual([]);
  });

  it("marks a refused group, or a refused meeting date, on its own row", () => {
    const groups = groupsSchema.safeParse({
      groups: [group("Atlanta CEO Peer Group"), group("  ", { programId: null, customType: "x".repeat(61) }), group("Key Leaders", { linksTo: "nowhere" })],
    });
    expect(groups.success).toBe(false);
    const groupErrors = fieldErrors(groups.error!);
    // A group needs no name: until it has one, pages use the generic wording for its type.
    expect(Object.keys(groupErrors).sort()).toEqual(["groups.1.customType", "groups.2.linksTo"]);
    expect(groupErrors["groups.1.customType"]).toBe("Keep this to 60 characters or fewer.");

    // A problem with the list itself is marked on the list.
    const tooMany = groupsSchema.safeParse({ groups: Array.from({ length: 13 }, (_, index) => group(`Group ${index + 1}`)) });
    expect(fieldErrors(tooMany.error!)).toEqual({ groups: "You can list 12 groups." });

    const someGroup = "22222222-2222-4222-8222-222222222222";
    const meetings = logisticsSchema.safeParse(
      logisticsSent({
        timeZone: "Atlantis/Lost_City",
        startTime: "8am",
        meetings: [dated("first", "2026-03-12", "ce"), dated(someGroup, "2026-02-31"), dated("somebody-else", "2026-03-12")],
      }),
    );
    expect(meetings.success).toBe(false);
    const meetingErrors = fieldErrors(meetings.error!);
    expect(Object.keys(meetingErrors).sort()).toEqual(["meetings.1.date", "meetings.2.ref", "startTime", "timeZone"]);
    expect(meetingErrors["meetings.1.date"]).toBe("Choose a date.");
    expect(meetingErrors.timeZone).toBe("Choose a time zone.");
    expect(meetingErrors.startTime).toBe("Enter a time, such as 8:00 AM.");
  });

  it("joins a list in plain words", () => {
    expect(listOf([])).toBe("");
    expect(listOf(["your first name"])).toBe("your first name");
    expect(listOf(["your first name", "your last name"])).toBe("your first name and your last name");
    expect(listOf(["a name", "a group", "a date"])).toBe("a name, a group and a date");
  });
});

describe("the mark on a chair's invitation", () => {
  const metaOf = async (id: string) => (await platformDb().select().from(schema.invitations).where(eq(schema.invitations.id, id)))[0].meta;

  it("is put on a chair's and a co-chair's invitation, and on nobody else's", async () => {
    const site = await makeSite("alpha");
    const invite = async (role: SiteRole, email: string, meta?: Record<string, unknown>) =>
      metaOf((await createInvitation({ siteId: site.id, email, role, invitedByUserId: null, ...(meta ? { meta } : {}) })).id);

    expect(ONBOARDING_META).toBe("onboarding");
    expect(await invite("chair", "chair@alpha.test")).toEqual({ onboarding: true });
    expect(await invite("co_chair", "co@alpha.test")).toEqual({ onboarding: true });
    expect(await invite("assistant", "helper@alpha.test")).toEqual({});
    expect(await invite("advisor", "advisor@firm.example")).toEqual({});

    // What the invitation already carried stays beside the mark.
    expect(await invite("chair", "pat@alpha.test", { profile: { firstName: "Pat", lastName: "Prospect" } })).toEqual({
      onboarding: true,
      profile: { firstName: "Pat", lastName: "Prospect" },
    });
    expect(await invite("assistant", "zoe@alpha.test", { capabilities: ["leads.work"] })).toEqual({ capabilities: ["leads.work"] });
    // Whoever invites a chair can say they do not need it.
    expect(await invite("chair", "old-hand@alpha.test", { onboarding: false })).toEqual({ onboarding: false });
  });

  it("is on the invitation each door makes: a new chair site, and a co-chair from Team & access", async () => {
    const made = await createChairSite({ siteName: "Alpha CEO Group", slug: "alpha", chairName: "Cal Chair", chairEmail: "cal@vistage.test", createdByUserId: null });
    expect(await metaOf(made.invitationId)).toEqual({ onboarding: true });
    // A chair who made their own site from a join link came with their name.
    const joined = await createChairSite({
      siteName: "Pat's CEO Group",
      slug: "patgroup",
      chairName: "Pat Prospect",
      chairEmail: "pat@prospect.test",
      createdByUserId: null,
      profile: { firstName: "Pat", lastName: "Prospect" },
    });
    expect(await metaOf(joined.invitationId)).toEqual({ onboarding: true, profile: { firstName: "Pat", lastName: "Prospect" } });

    const cal = await makeUser("cal@vistage.test");
    await claimInvitations({ userId: cal.id, email: cal.email });
    const [member] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, cal.id));
    const team: TeamContext = {
      site: { id: made.site.id, name: made.site.name },
      actor: { userId: cal.id, name: "Cal Chair", isSuperAdmin: false, isChair: true, memberId: member.id },
      coChairsOn: true,
    };
    await invitePerson(team, { email: "cora@vistage.test", role: "co_chair" });
    await invitePerson(team, { email: "zoe@example.com", role: "assistant" });
    const waiting = await platformDb()
      .select()
      .from(schema.invitations)
      .where(and(eq(schema.invitations.siteId, made.site.id), eq(schema.invitations.status, "pending")));
    const byEmail = Object.fromEntries(waiting.map((invitation) => [invitation.email, invitation.meta]));
    expect(byEmail["cora@vistage.test"]).toEqual({ onboarding: true });
    expect(byEmail["zoe@example.com"]).not.toHaveProperty("onboarding");

    // The co-chair begins with it too, on their own row.
    const cora = await makeUser("cora@vistage.test");
    const zoe = await makeUser("zoe@example.com");
    await claimInvitations({ userId: cora.id, email: cora.email });
    await claimInvitations({ userId: zoe.id, email: zoe.email });
    const [coChair] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, cora.id));
    expect((await setUps()).map((row) => row.memberId).sort()).toEqual([member.id, coChair.id].sort());
  });

  it("follows a waiting invitation whose role is changed on Team & access", async () => {
    const made = await createChairSite({ siteName: "Alpha CEO Group", slug: "alpha", chairName: "Cal Chair", chairEmail: "cal@vistage.test", createdByUserId: null });
    const cal = await makeUser("cal@vistage.test");
    await claimInvitations({ userId: cal.id, email: cal.email });
    const [member] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, cal.id));
    // The super admin may change any waiting invitation either way.
    const team: TeamContext = {
      site: { id: made.site.id, name: made.site.name },
      actor: { userId: cal.id, name: "Cal Chair", isSuperAdmin: true, isChair: true, memberId: member.id },
      coChairsOn: true,
    };
    await invitePerson(team, { email: "zoe@example.com", role: "assistant" });
    await invitePerson(team, { email: "cora@vistage.test", role: "co_chair" });
    const waiting = async (email: string) => (await platformDb().select().from(schema.invitations).where(and(eq(schema.invitations.email, email), eq(schema.invitations.status, "pending"))))[0];

    // An assistant's invitation made a co-chair's now asks for the guided set-up, as one sent to a co-chair does.
    await changeRole(team, "invitation", (await waiting("zoe@example.com")).id, "co_chair");
    expect(await waiting("zoe@example.com")).toMatchObject({ role: "co_chair", meta: { onboarding: true } });
    // A co-chair's made an assistant's no longer does; changed back, it does again.
    await changeRole(team, "invitation", (await waiting("cora@vistage.test")).id, "assistant");
    expect(await waiting("cora@vistage.test")).toMatchObject({ role: "assistant", meta: {} });
    await changeRole(team, "invitation", (await waiting("cora@vistage.test")).id, "co_chair");
    expect(await waiting("cora@vistage.test")).toMatchObject({ role: "co_chair", meta: { onboarding: true } });

    for (const email of ["zoe@example.com", "cora@vistage.test"]) {
      const user = await makeUser(email);
      await claimInvitations({ userId: user.id, email: user.email });
    }
    // Cal's own, and one for each co-chair.
    expect(await setUps()).toHaveLength(3);
  });

  it("starts a set-up when the invitation is accepted, and only ever one", async () => {
    const made = await createChairSite({ siteName: "Alpha CEO Group", slug: "alpha", chairName: "Cal Chair", chairEmail: "cal@vistage.test", createdByUserId: null });
    expect(await setUps()).toEqual([]);

    const cal = await makeUser("cal@vistage.test");
    expect(await claimInvitations({ userId: cal.id, email: cal.email })).toBe(1);
    const [member] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, cal.id));
    expect(await setUps()).toMatchObject([{ siteId: made.site.id, memberId: member.id, status: "in_progress", completedSteps: [], answers: {}, completedAt: null }]);

    // So their first screen is Get started.
    const viewer: Viewer = {
      userId: cal.id,
      email: cal.email,
      name: "Cal Chair",
      isSuperAdmin: false,
      memberships: [{ memberId: member.id, siteId: made.site.id, siteSlug: "alpha", siteName: made.site.name, role: "chair", capabilities: null }],
    };
    expect(await landingPath(await contextOf(made.site, viewer))).toBe(GET_STARTED);

    // Nothing is waiting any more: signing in again starts nothing.
    expect(await claimInvitations({ userId: cal.id, email: cal.email })).toBe(0);
    expect(await setUps()).toHaveLength(1);

    // Invited again after finishing (taken off the site, then brought back): their place is kept, not started over.
    await platformDb().update(schema.chairOnboarding).set({ status: "completed", completedSteps: ["about", "review"], completedAt: new Date() });
    await createInvitation({ siteId: made.site.id, email: "cal@vistage.test", role: "chair", invitedByUserId: null });
    expect(await claimInvitations({ userId: cal.id, email: cal.email })).toBe(1);
    expect(await setUps()).toMatchObject([{ memberId: member.id, status: "completed", completedSteps: ["about", "review"] }]);
    expect(await landingPath(await contextOf(made.site, viewer))).toBe("/dashboard/alpha/profile");
  });

  it("starts nothing for an invitation that does not carry it", async () => {
    const site = await makeSite("alpha");
    const waiting: [string, SiteRole, Record<string, unknown>][] = [
      // Made by hand, as a seed makes them.
      ["seeded@alpha.test", "chair", {}],
      ["said-no@alpha.test", "chair", { onboarding: false }],
      // Only the mark itself counts.
      ["not-quite@alpha.test", "co_chair", { onboarding: "true" }],
      // The mark means nothing on anyone else's invitation.
      ["helper@alpha.test", "assistant", { onboarding: true }],
      ["advisor@firm.example", "advisor", { onboarding: true }],
    ];
    for (const [email, role, meta] of waiting) {
      await platformDb().insert(schema.invitations).values({ siteId: site.id, email, role, meta });
      const user = await makeUser(email);
      expect(await claimInvitations({ userId: user.id, email }), email).toBe(1);
    }
    expect(await platformDb().select().from(schema.siteMembers)).toHaveLength(5);
    expect(await setUps()).toEqual([]);
  });

  it("leaves the owner alone on the platform's first site", async () => {
    const first = await ensureFirstSite({ slug: "clarence-williams", name: "CEO Advisory Group" });
    const [invitation] = await platformDb().select().from(schema.invitations).where(eq(schema.invitations.siteId, first.id));
    expect(invitation).toMatchObject({ email: "owner@platform.test", role: "chair", status: "pending" });
    expect(invitation.meta).not.toHaveProperty("onboarding");

    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    expect(await claimInvitations({ userId: owner.id, email: owner.email })).toBe(1);
    expect(await setUps()).toEqual([]);
  });

  it("is added by the migration to chairs invited before, who have not signed in, and to nobody else", async () => {
    const site = await makeSite("alpha");
    type Status = "pending" | "accepted" | "revoked" | "expired";
    const before: [string, SiteRole, Status, Record<string, unknown>][] = [
      ["waiting@alpha.test", "chair", "pending", {}],
      ["named@alpha.test", "chair", "pending", { profile: { firstName: "Pat", lastName: "Prospect" } }],
      ["lapsed@alpha.test", "co_chair", "expired", {}],
      ["here-already@alpha.test", "chair", "accepted", {}],
      ["taken-back@alpha.test", "co_chair", "revoked", {}],
      ["helper@alpha.test", "assistant", "pending", { capabilities: ["leads.work"] }],
      ["advisor@firm.example", "advisor", "pending", { profession: "Attorney" }],
      ["said-no@alpha.test", "chair", "pending", { onboarding: false }],
      ["marked@alpha.test", "co_chair", "expired", { onboarding: true, profile: { firstName: "Cora" } }],
    ];
    // Each was sent by somebody: the super admin, or a chair inviting their co-chair.
    const sender = await makeUser("owner@platform.test", { superAdmin: true });
    await platformDb()
      .insert(schema.invitations)
      .values(before.map(([email, role, status, meta]) => ({ siteId: site.id, email, role, status, meta, invitedByUserId: sender.id })));
    // One nobody sent: the invitation the platform itself makes for the owner on the first chair site.
    await platformDb().insert(schema.invitations).values({ siteId: site.id, email: "second-owner@platform.test", role: "chair" });

    const migration = readFileSync("drizzle/0028_step17_onboarding_rls.sql", "utf8");
    const backfill = migration.split("--> statement-breakpoint").find((statement) => /update\s+invitations/i.test(statement));
    expect(backfill).toBeDefined();

    const after = async () => {
      const rows = await platformDb().select({ email: schema.invitations.email, meta: schema.invitations.meta }).from(schema.invitations);
      return Object.fromEntries(rows.map((row) => [row.email, row.meta]));
    };
    const expected = {
      "waiting@alpha.test": { onboarding: true },
      "named@alpha.test": { onboarding: true, profile: { firstName: "Pat", lastName: "Prospect" } },
      "lapsed@alpha.test": { onboarding: true },
      // Already a member: no row is made for them, so nothing sends them to Get started.
      "here-already@alpha.test": {},
      "taken-back@alpha.test": {},
      "helper@alpha.test": { capabilities: ["leads.work"] },
      "advisor@firm.example": { profession: "Attorney" },
      // Whatever an invitation already said is left as it was.
      "said-no@alpha.test": { onboarding: false },
      "marked@alpha.test": { onboarding: true, profile: { firstName: "Cora" } },
      // The first chair site is set up by hand, so its own invitations start without the guided set-up.
      "second-owner@platform.test": {},
    };
    await platformDb().execute(sql.raw(backfill!));
    expect(await after()).toEqual(expected);
    // Running it a second time changes nothing.
    await platformDb().execute(sql.raw(backfill!));
    expect(await after()).toEqual(expected);

    // A chair it marked begins with Get started when they do sign in.
    const user = await makeUser("waiting@alpha.test");
    await claimInvitations({ userId: user.id, email: user.email });
    expect(await setUps()).toMatchObject([{ siteId: site.id, status: "in_progress" }]);
  });
});

describe("who Get started is for", () => {
  /** Where they land, whether the menu has the link, and what the screen itself is given. */
  async function standing(site: Site, viewer: Viewer) {
    const context = await contextOf(site, viewer);
    const { open, sendThere } = await onboardingStanding(context);
    return {
      open,
      sendThere,
      lands: await landingPath(context),
      link: labels(shellForSite(context, open).nav).includes("Get started"),
      screen: (await loadOnboarding(context)) !== null,
    };
  }
  const NOT_FOR_THEM = { open: false, sendThere: false, link: false, screen: false };

  it("sends a chair with an open set-up there, and puts its link first in the menu", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair);
    const viewer = viewerOf(site, chair);
    const context = await contextOf(site, viewer);

    expect(onboardingAccess(context)).toEqual({ memberId: chair.member.id, steps: ALL_STEPS });
    expect(await standing(site, viewer)).toEqual({ open: true, sendThere: true, lands: GET_STARTED, link: true, screen: true });
    const { nav } = shellForSite(context, true);
    expect(nav[0].label).toBe("Set up your site");
    expect(nav[0].links[0]).toEqual({ href: GET_STARTED, label: "Get started" });
    expect(labels(nav).slice(0, 5)).toEqual(["Get started", "Profile & integrations", "Front page", "Chair page", "Team & access"]);

    // It comes before the profile rule and before the site's chosen start page.
    await named(site, chair, "Ann", "Lee");
    await platformDb().update(schema.sites).set({ dashboardPrefs: { startPage: "leads" } }).where(eq(schema.sites.id, site.id));
    expect((await standing(site, viewer)).lands).toBe(GET_STARTED);
  });

  it("keeps the link but lands as before once the set-up is put aside", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair, { status: "skipped" });
    const viewer = viewerOf(site, chair);

    expect(await standing(site, viewer)).toEqual({ open: true, sendThere: false, lands: "/dashboard/alpha/profile", link: true, screen: true });
    await named(site, chair, "Ann", "Lee");
    expect((await standing(site, viewer)).lands).toBe("/dashboard/alpha/front-page");
    await platformDb().update(schema.sites).set({ dashboardPrefs: { startPage: "leads" } }).where(eq(schema.sites.id, site.id));
    expect((await standing(site, viewer)).lands).toBe("/dashboard/alpha/leads");
    expect(labels(shellForSite(await contextOf(site, viewer), true).nav)[0]).toBe("Get started");
  });

  it("has neither the link nor the redirect once the set-up is finished", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair, { status: "completed", completedSteps: ALL_STEPS, completedAt: new Date() });
    const viewer = viewerOf(site, chair);

    // The screen still opens, to say "You are set up".
    expect(await standing(site, viewer)).toEqual({ open: false, sendThere: false, lands: "/dashboard/alpha/profile", link: false, screen: true });
    await named(site, chair, "Ann", "Lee");
    expect((await standing(site, viewer)).lands).toBe("/dashboard/alpha/front-page");
    // The menu is the one every chair of a new site has.
    expect(labels(shellForSite(await contextOf(site, viewer)).nav)).toEqual([
      "Profile & integrations",
      "Front page",
      "Chair page",
      "Team & access",
      "Group meeting pages",
      "Speakers",
      "Guests & leads",
      "Trusted Advisors",
      "Add-ons",
    ]);
  });

  it("leaves alone a chair whose invitation never asked for it", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    const viewer = viewerOf(site, chair);
    // They could use it, had it been started for them: nothing was.
    expect(onboardingAccess(await contextOf(site, viewer))).toMatchObject({ memberId: chair.member.id });
    expect(await standing(site, viewer)).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/alpha/profile" });
    await named(site, chair, "Ann", "Lee");
    expect(await standing(site, viewer)).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/alpha/front-page" });
  });

  it("is closed to everyone on a site whose switch is off", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair);
    const viewer = viewerOf(site, chair);
    expect((await standing(site, viewer)).lands).toBe(GET_STARTED);

    await switchOn(site.id, "onboarding", false);
    expect(onboardingAccess(await contextOf(site, viewer))).toBeNull();
    expect(await standing(site, viewer)).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/alpha/profile" });

    // Switched back on, they are where they left off.
    await switchOn(site.id, "onboarding", true);
    expect(await standing(site, viewer)).toEqual({ open: true, sendThere: true, lands: GET_STARTED, link: true, screen: true });
  });

  it("is not for an assistant, whatever screens they hold", async () => {
    const site = await makeSite("alpha");
    const usual = await makeMember(site.id, "assistant", "amy@alpha.test");
    const trusted = await makeMember(site.id, "assistant", "tess@alpha.test", ["site.settings", "front_page.edit", "chair_page.edit", "site.team", "meetings.edit", "leads.work"]);
    // Even with a row of their own, as someone who used to be a co-chair would have.
    await startSetUp(site, usual);
    await startSetUp(site, trusted);

    for (const [person, first] of [
      [usual, "/dashboard/alpha/meetings"],
      [trusted, "/dashboard/alpha/profile"],
    ] as const) {
      const viewer = viewerOf(site, person);
      const context = await contextOf(site, viewer);
      expect(onboardingAccess(context)).toBeNull();
      expect(await standing(site, viewer)).toEqual({ ...NOT_FOR_THEM, lands: first });
      // Their first screen is the one it always was.
      expect(firstScreen(context)).toBe(first);
    }
    expect(labels(shellForSite(await contextOf(site, viewerOf(site, trusted))).nav)).toEqual([
      "Profile & integrations",
      "Front page",
      "Chair page",
      "Team & access",
      "Group meeting pages",
      "Guests & leads",
    ]);
  });

  it("is not for the super admin on a site they do not chair, but is theirs on a site they do", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair);
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const visiting: Viewer = { userId: owner.id, email: owner.email, name: "Owner", isSuperAdmin: true, memberships: [] };

    const context = await contextOf(site, visiting);
    expect(context).toMatchObject({ actingAsSuperAdmin: true, isChair: true, memberId: null });
    expect(onboardingAccess(context)).toBeNull();
    expect(await standing(site, visiting)).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/alpha/profile" });
    // The chair's own set-up is still theirs, and still open.
    expect(await standing(site, viewerOf(site, chair))).toMatchObject({ open: true, sendThere: true, lands: GET_STARTED });

    // A super admin who is a chair somewhere has a set-up there like any chair.
    const own = await makeSite("bravo");
    const [member] = await platformDb().insert(schema.siteMembers).values({ siteId: own.id, userId: owner.id, role: "chair" }).returning();
    await startSetUp(own, { user: owner, member });
    const atHome: Viewer = { ...visiting, memberships: [{ memberId: member.id, siteId: own.id, siteSlug: "bravo", siteName: own.name, role: "chair", capabilities: null }] };
    expect(await standing(own, atHome)).toMatchObject({ open: true, sendThere: true, lands: "/dashboard/bravo/get-started", link: true });
    expect(await standing(site, atHome)).toMatchObject(NOT_FOR_THEM);
  });

  it("never opens on the platform's own site", async () => {
    const made = await makeSite("main");
    const [main] = await platformDb().update(schema.sites).set({ kind: "main" }).where(eq(schema.sites.id, made.id)).returning();
    // A main site made before this screen existed has no row for the switch, so it reads as on.
    expect((await getSiteFeatures(main.id)).isOn("onboarding")).toBe(true);
    const chair = await makeMember(main.id, "chair", "someone@platform.test");
    await startSetUp(main, chair);
    await named(main, chair, "Ann", "Lee");
    const viewer = viewerOf(main, chair);

    expect(onboardingAccess(await contextOf(main, viewer))).toBeNull();
    expect(await standing(main, viewer)).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/main/front-page" });
  });

  it("judges a co-chair by their own set-up, not the chair's", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    await startSetUp(site, chair);

    expect(await standing(site, viewerOf(site, chair))).toMatchObject({ open: true, sendThere: true, lands: GET_STARTED });
    expect(await standing(site, viewerOf(site, coChair))).toEqual({ ...NOT_FOR_THEM, lands: "/dashboard/alpha/profile" });

    // The other way round: the chair has finished, the co-chair has just arrived.
    await platformDb().update(schema.chairOnboarding).set({ status: "completed" }).where(eq(schema.chairOnboarding.memberId, chair.member.id));
    await startSetUp(site, coChair);
    expect(onboardingAccess(await contextOf(site, viewerOf(site, coChair)))).toMatchObject({ memberId: coChair.member.id });
    expect(await standing(site, viewerOf(site, coChair))).toMatchObject({ open: true, sendThere: true, lands: GET_STARTED, link: true });
    expect(await standing(site, viewerOf(site, chair))).toMatchObject({ open: false, sendThere: false, link: false });
  });

  it("places the link first in both menu groupings, and nowhere while the set-up is not open", async () => {
    const menu = (grouping: "original" | "by_area" | undefined, gettingStarted: boolean | undefined, can = true) =>
      buildNav({ siteSlug: "alpha", can: () => can, managesAdvisors: can, trustedAdvisorsOn: true, taVerified: true, isSuperAdmin: true, grouping, gettingStarted });
    const link = { href: GET_STARTED, label: "Get started" };

    // As drawn: first in "Set up your site".
    const original = menu("original", true);
    expect(original.map((part) => part.label)).toEqual(["Set up your site", "Meetings & events", "Grow your group", "Super admin only"]);
    expect(original[0].links.map((item) => item.label)).toEqual(["Get started", "Profile & integrations", "Front page", "Chair page", "Team & access"]);
    expect(original[0].links[0]).toEqual(link);
    expect(menu(undefined, true)).toEqual(original);

    // By work area has no "Set up your site": the link gets a heading of its own, first.
    const byArea = menu("by_area", true);
    expect(byArea.map((part) => part.label)).toEqual(["Start here", "Website & pages", "Meetings & events", "Guests & add-ons", "Settings", "Super admin"]);
    expect(byArea[0]).toEqual({ label: "Start here", links: [link] });

    for (const grouping of ["original", "by_area"] as const) {
      for (const closed of [false, undefined]) {
        const without = menu(grouping, closed);
        expect(labels(without)).not.toContain("Get started");
        expect(without.map((part) => part.label)).not.toContain("Start here");
        expect(labels(without)).toEqual(labels(menu(grouping, true)).filter((label) => label !== "Get started"));
      }
    }

    // It does not depend on any other screen being open to them.
    expect(menu("original", true, false)[0]).toEqual({ label: "Set up your site", links: [link] });

    // And through the shell, for a site set to the other grouping.
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "chair@alpha.test");
    await startSetUp(site, chair);
    await platformDb().update(schema.sites).set({ dashboardPrefs: { menuGrouping: "by_area" } }).where(eq(schema.sites.id, site.id));
    const context = await contextOf(site, viewerOf(site, chair));
    const shell = shellForSite(context, (await onboardingStanding(context)).open);
    expect(shell.nav[0]).toEqual({ label: "Start here", links: [link] });
    expect(shellForSite(context).nav[0].label).toBe("Website & pages");
    expect(await landingPath(context)).toBe(GET_STARTED);
  });
});

describe("a person with more than one site", () => {
  it("is sent first to the site whose set-up is waiting for them, whichever they joined first", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const charlie = await makeSite("charlie");
    // One person: a chair of alpha from long ago, an assistant on bravo, and newly a co-chair of charlie.
    const first = await makeMember(alpha.id, "chair", "pat@vistage.test");
    const member = async (site: Site, role: SiteRole) => {
      const [row] = await platformDb().insert(schema.siteMembers).values({ siteId: site.id, userId: first.user.id, role }).returning();
      return { user: first.user, member: row };
    };
    const helping = await member(bravo, "assistant");
    const joining = await member(charlie, "co_chair");
    const memberships = [
      { memberId: first.member.id, siteId: alpha.id, siteSlug: "alpha", role: "chair" as SiteRole },
      { memberId: helping.member.id, siteId: bravo.id, siteSlug: "bravo", role: "assistant" as SiteRole },
      { memberId: joining.member.id, siteId: charlie.id, siteSlug: "charlie", role: "co_chair" as SiteRole },
    ];

    // Nothing waiting anywhere: the first site, as before.
    expect(await membershipToSetUp(memberships)).toBeNull();
    // An assistant has no set-up, even with a row to their name.
    await startSetUp(bravo, helping);
    expect(await membershipToSetUp(memberships)).toBeNull();

    await startSetUp(charlie, joining);
    expect(await membershipToSetUp(memberships)).toMatchObject({ siteSlug: "charlie" });
    // Put aside or finished, it no longer leads; nor does a site that is suspended.
    await setAside({ siteId: charlie.id, memberId: joining.member.id, actorUserId: first.user.id });
    expect(await membershipToSetUp(memberships)).toBeNull();
    await platformDb().update(schema.chairOnboarding).set({ status: "in_progress" }).where(eq(schema.chairOnboarding.memberId, joining.member.id));
    await platformDb().update(schema.sites).set({ status: "suspended" }).where(eq(schema.sites.id, charlie.id));
    expect(await membershipToSetUp(memberships)).toBeNull();
  });
});

describe("the README's way to start a set-up again", () => {
  it("gives a chair who has none a set-up, and starts a finished one again from its first step", async () => {
    const readme = readFileSync("README.md", "utf8");
    const statement = /```sql\n(insert into chair_onboarding[\s\S]*?)```/.exec(readme)?.[1];
    expect(statement).toBeDefined();
    const run = () => platformDb().execute(sql.raw(statement!.replace("chair@example.com", "ann@alpha.test").replace("their-site", "alpha")));

    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "ann@alpha.test");
    const helper = await makeMember(site.id, "assistant", "amy@alpha.test");
    const elsewhere = await makeMember((await makeSite("bravo")).id, "chair", "bob@bravo.test");

    // A chair who was here before the screen existed has none: this gives them one, and nobody else.
    await run();
    expect(await setUps()).toMatchObject([{ memberId: chair.member.id, status: "in_progress", completedSteps: [] }]);

    // Finished, with every step ticked: run again, it begins again from the first step and sends them there.
    await platformDb()
      .update(schema.chairOnboarding)
      .set({ status: "completed", completedSteps: [...STEP_KEYS], completedAt: new Date() })
      .where(eq(schema.chairOnboarding.memberId, chair.member.id));
    await run();
    expect(await setUps()).toMatchObject([{ memberId: chair.member.id, status: "in_progress", completedSteps: [], completedAt: null }]);
    expect(await landingPath(await contextOf(site, viewerOf(site, chair)))).toBe("/dashboard/alpha/get-started");
    expect([helper.member.id, elsewhere.member.id]).not.toContain((await setUps())[0].memberId);
  });
});

describe("a chair's place in their set-up", () => {
  it("ticks a step off, and back on to the list of steps still to do", async () => {
    const { site, chair } = await world();
    const tick = (step: "about" | "groups" | "logistics", done: boolean) => markStep({ siteId: site.id, memberId: chair.member.id, step, done });

    await tick("about", true);
    expect((await setUpOf(chair)).completedSteps).toEqual(["about"]);
    // Saving a step twice ticks it once.
    await tick("about", true);
    await tick("logistics", true);
    expect((await setUpOf(chair)).completedSteps).toEqual(["about", "logistics"]);
    await tick("about", false);
    expect((await setUpOf(chair)).completedSteps).toEqual(["logistics"]);
    await tick("groups", false);
    expect((await setUpOf(chair)).completedSteps).toEqual(["logistics"]);
    expect(await setUpOf(chair)).toMatchObject({ status: "in_progress", completedAt: null });
  });

  it("has nothing to tick for a chair with no set-up, or from another site", async () => {
    const { site, chair } = await world();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const other = await world("bravo");

    expect(await refusal(markStep({ siteId: site.id, memberId: coChair.member.id, step: "about", done: true }))).toEqual({ message: NOT_FOUND, errors: {} });
    // Site bravo cannot reach alpha's chair, even by their id.
    expect(await refusal(markStep({ siteId: other.site.id, memberId: chair.member.id, step: "about", done: true }))).toEqual({ message: NOT_FOUND, errors: {} });
    expect(await loadOnboardingState(other.site.id, chair.member.id)).toBeNull();
    expect((await setUpOf(chair)).completedSteps).toEqual([]);
    expect((await setUpOf(other.chair)).completedSteps).toEqual([]);
  });

  it("is put aside only while it is open, and the record says who did", async () => {
    const { site, chair } = await world();
    await markStep({ siteId: site.id, memberId: chair.member.id, step: "about", done: true });
    const aside = () => setAside({ siteId: site.id, memberId: chair.member.id, actorUserId: chair.user.id });

    await aside();
    expect(await setUpOf(chair)).toMatchObject({ status: "skipped", completedSteps: ["about"], completedAt: null });
    expect(await record("onboarding.set_aside")).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id, targetType: "member", targetId: chair.member.id }]);

    // Already put aside: nothing more to do, and nothing more to record.
    await aside();
    expect(await record("onboarding.set_aside")).toHaveLength(1);

    // A finished set-up stays finished.
    await platformDb().update(schema.chairOnboarding).set({ status: "completed" }).where(eq(schema.chairOnboarding.memberId, chair.member.id));
    await aside();
    expect((await setUpOf(chair)).status).toBe("completed");
    expect(await record("onboarding.set_aside")).toHaveLength(1);
  });

  it("is kept out of every other site's reach", async () => {
    const alpha = await world("alpha");
    const bravo = await world("bravo");

    expect((await siteDb(alpha.site.id, (tx) => tx.select().from(schema.chairOnboarding))).map((row) => row.memberId)).toEqual([alpha.chair.member.id]);
    // Asked for by id, another site's row is not there.
    expect(
      await siteDb(bravo.site.id, (tx) => tx.select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, alpha.chair.member.id))),
    ).toEqual([]);

    // A change with no site filter reaches only the site's own row.
    const changed = await siteDb(bravo.site.id, (tx) => tx.update(schema.chairOnboarding).set({ status: "completed" }).returning());
    expect(changed.map((row) => row.memberId)).toEqual([bravo.chair.member.id]);
    expect((await setUpOf(alpha.chair)).status).toBe("in_progress");

    // Nor can a site file a row under another site's name, or remove one.
    const coChair = await makeMember(alpha.site.id, "co_chair", "co@alpha.test");
    await expect(
      siteDb(bravo.site.id, (tx) => tx.insert(schema.chairOnboarding).values({ siteId: alpha.site.id, memberId: coChair.member.id })),
    ).rejects.toThrow();
    await siteDb(bravo.site.id, (tx) => tx.delete(schema.chairOnboarding));
    expect((await setUps()).map((row) => row.memberId)).toEqual([alpha.chair.member.id]);
  });
});

describe("Your groups", () => {
  it("saves a chair's groups in order, and makes the stored list match the one sent", async () => {
    const { site, chair, saveGroups } = await world();
    const first = await saveGroups([
      group("Atlanta CEO Peer Group"),
      group("Key Leaders", { programId: "ke", description: "Second Tuesday of each month." }),
      group("Founders Forum", { programId: null, customType: "Founders" }),
      group("Trusted Advisors", { programId: "ta", linksTo: "advisors" }),
    ]);
    expect(first.map((made) => [made.internalName, made.programId, made.type, made.description, made.linksTo])).toEqual([
      ["Atlanta CEO Peer Group", "ce", "Chief Executive", "", "meeting"],
      ["Key Leaders", "ke", "Key Executive", "Second Tuesday of each month.", "meeting"],
      ["Founders Forum", null, "Founders", "", "meeting"],
      ["Trusted Advisors", "ta", "Trusted Advisor", "", "advisors"],
    ]);
    expect(await record("chair_groups.saved")).toMatchObject([
      { siteId: site.id, actorUserId: chair.user.id, targetType: "member", targetId: chair.member.id, metadata: { groups: 4 } },
    ]);

    // Reordered, one renamed, one given another type, one removed.
    const second = await saveGroups([
      { ...group("Founders Forum", { programId: "sb" }), id: first[2].id },
      { ...group("Atlanta CEOs"), id: first[0].id },
      { ...group("Trusted Advisors", { programId: "ta", linksTo: "advisors" }), id: first[3].id },
    ]);
    expect(second.map((made) => [made.id, made.internalName, made.type])).toEqual([
      [first[2].id, "Founders Forum", "Small Business"],
      [first[0].id, "Atlanta CEOs", "Chief Executive"],
      [first[3].id, "Trusted Advisors", "Trusted Advisor"],
    ]);
    expect(await loadChairGroups(site.id, chair.member.id)).toEqual(second);
    expect(await platformDb().select().from(schema.groups)).toHaveLength(3);

    // No chair page was made on the way: only the list.
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect((await loadChairPageSetup(site.id, chair.member.id))!.saved).toBe(false);
  });

  it("refuses a group with no type, and saves none of the list", async () => {
    const { site, chair, saveGroups } = await world();
    const [kept] = await saveGroups([group("Atlanta CEO Peer Group")]);

    expect(await refusal(saveGroups([group("Renamed"), group("Mystery", { programId: null, customType: "" })]))).toEqual({
      message: "Nothing was saved yet. Check the groups marked below.",
      errors: { "groups.1": "Choose a type for Mystery." },
    });
    // A type nobody offered, and "Custom event", which is a meeting type and not a group's.
    expect((await refusal(saveGroups([group("Odd", { programId: "zz" }), group("Custom", { programId: "custom" })]))).errors).toEqual({
      "groups.0": "Choose a type for Odd.",
      "groups.1": "Choose a type for Custom.",
    });
    expect((await loadChairGroups(site.id, chair.member.id)).map((made) => [made.id, made.internalName])).toEqual([[kept.id, "Atlanta CEO Peer Group"]]);
    expect(await record("chair_groups.saved")).toHaveLength(1);
  });

  it("shares a group with the chairs who lead it, and never touches another site's", async () => {
    const alpha = await world("alpha");
    const coChair = await makeMember(alpha.site.id, "co_chair", "co@alpha.test");
    const bravo = await world("bravo");
    // A group the co-chair leads alone, and one of another site.
    const [theirs] = await saveChairGroups({
      siteId: alpha.site.id,
      memberId: coChair.member.id,
      groups: groupsInput([group("Co-chair's group", { programId: "ke", chairIds: [coChair.member.id] })]),
      actorUserId: coChair.user.id,
      coChairsOn: true,
    });
    const [far] = await bravo.saveGroups([group("Bravo's group")]);

    // The chair sends both ids. The site's group is the site's, so it changes; it stays led by the co-chair alone.
    // Another site's matches nothing here, and a new group is made instead, led by every chair of this site.
    const mine = await alpha.saveGroups([{ ...group("Taken over"), id: theirs.id }, { ...group("Taken over too"), id: far.id }]);
    expect(mine.map((made) => made.internalName)).toEqual(["Taken over too"]);
    expect(mine.map((made) => made.id)).not.toContain(far.id);
    expect(await loadChairGroups(alpha.site.id, coChair.member.id)).toMatchObject([
      { id: theirs.id, internalName: "Taken over", type: "Chief Executive", chairMemberIds: [coChair.member.id] },
      { internalName: "Taken over too" },
    ]);
    expect(await loadChairGroups(bravo.site.id, bravo.chair.member.id)).toMatchObject([{ id: far.id, internalName: "Bravo's group" }]);

    // An empty list takes the chair off their groups. One the co-chair still leads stays, and another site's is untouched.
    expect(await alpha.saveGroups([])).toEqual([]);
    expect(await loadChairGroups(alpha.site.id, coChair.member.id)).toHaveLength(2);
    expect(await loadChairGroups(bravo.site.id, bravo.chair.member.id)).toHaveLength(1);

    // Nobody saves a list for a chair of another site, or for an assistant.
    const helper = await makeMember(alpha.site.id, "assistant", "helper@alpha.test");
    for (const memberId of [bravo.chair.member.id, helper.member.id]) {
      const refused = await refusal(saveGroupsStep({ siteId: alpha.site.id, memberId, groups: groupsInput([group("Not theirs")]), actorUserId: alpha.chair.user.id, coChairsOn: true }));
      expect(refused.message).toBe("That chair is not part of this site.");
    }
    expect(await platformDb().select().from(schema.groups)).toHaveLength(3);
  });
});

describe("When and where you meet", () => {
  it("sets the site's time zone and keeps how the group usually meets", async () => {
    const { site, chair, saveLogistics, state } = await world();
    expect((await state()).answers.usual).toEqual(NO_USUAL_MEETING);

    expect(await saveLogistics({ timeZone: "America/Chicago" })).toEqual({ made: 0 });
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/Chicago");
    expect(await record("site.time_zone_set")).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id, metadata: { timeZone: "America/Chicago" } }]);
    expect((await state()).answers).toEqual({ usual: USUAL, meetings: {} });

    // The same zone again is not a change.
    await saveLogistics({ timeZone: "America/Chicago", cadence: "other", note: "The Thursday after the first Monday", startTime: "", endTime: "", venueName: "", venueAddress: "" });
    expect(await record("site.time_zone_set")).toHaveLength(1);
    expect((await state()).answers.usual).toEqual({ ...NO_USUAL_MEETING, cadence: "other", note: "The Thursday after the first Monday" });

    // With no date given, no meeting page is made.
    expect(await listMeetings(site.id)).toEqual([]);
  });

  it("drafts one meeting page for each group's next date, from the type's own wording and the usual meeting", async () => {
    const { site, chair, saveGroups, saveLogistics, state } = await world();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    await makeMember(site.id, "assistant", "helper@alpha.test");
    const [ceos, leaders, undated] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" }), group("Small Business Circle", { programId: "sb" })]);
    const [first, second] = [day(21), day(28)];

    expect(await saveLogistics({ meetings: [dated(ceos.id, first), dated(leaders.id, second), dated(undated.id, "")] })).toEqual({ made: 2 });

    const pages = await listMeetings(site.id);
    expect(pages.map((page) => [page.type, page.date, page.slug, page.status])).toEqual([
      ["Chief Executive", first, `atlanta-ceo-peer-group-${month(first)}`, "draft"],
      ["Key Executive", second, `key-leaders-${month(second)}`, "draft"],
    ]);
    const page = (await loadMeeting(site.id, pages[0].id))!;
    // The page a chair would get from "New meeting page", with the date, the usual times and the usual place filled in.
    // The page belongs to the group it was asked for, and its requests go to that group's chairs.
    expect(page.draft).toEqual({
      ...startingDoc(CE, [chair.member.id, coChair.member.id], ceos.id),
      slug: `atlanta-ceo-peer-group-${month(first)}`,
      date: first,
      startTime: "08:00",
      endTime: "16:00",
      where: "The Commerce Club, 34 Broad St NW, Atlanta",
    });
    expect(page.draft).toMatchObject({
      programId: "ce",
      headline: "Join us as a guest at our next Chief Executive group meeting",
      lead: CE.lead,
      who: CE.who,
      format: CE.format,
      // Every chair of the site is told about a guest request; an assistant is not a chair.
      sendTo: [chair.member.id, coChair.member.id],
    });
    // The place is kept on the page, and shown only if the chair switches Location on.
    expect(page.draft.sections.location).toBe(false);
    // Nothing more is needed before it can be published, and nothing was published.
    expect(publishProblems(page.draft)).toEqual({});
    expect(await record("meeting.published")).toEqual([]);
    expect(await record("meeting.created")).toHaveLength(2);

    expect((await state()).answers.meetings).toEqual({
      [ceos.id]: { pageId: pages[0].id, date: first },
      [leaders.id]: { pageId: pages[1].id, date: second },
    });
  });

  it("makes nothing new when the step is saved again with the same dates", async () => {
    const { site, saveGroups, saveLogistics, state } = await world();
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    const date = day(21);
    expect(await saveLogistics({ meetings: [dated(ceos.id, date)] })).toEqual({ made: 1 });
    const [page] = await listMeetings(site.id);
    const made = (await state()).answers.meetings;

    expect(await saveLogistics({ meetings: [dated(ceos.id, date)] })).toEqual({ made: 0 });
    // A line left empty the second time takes nothing away either.
    expect(await saveLogistics({ meetings: [dated(ceos.id, "")] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((listed) => [listed.id, listed.date, listed.slug])).toEqual([[page.id, date, `atlanta-ceo-peer-group-${month(date)}`]]);
    expect((await state()).answers.meetings).toEqual(made);
    expect(await record("meeting.created")).toHaveLength(1);
  });

  it("moves the same page when a date changes, and its page name with it", async () => {
    const { site, saveGroups, saveLogistics, state } = await world();
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    const [first, moved] = [day(21), day(35)];
    await saveLogistics({ meetings: [dated(ceos.id, first)] });
    const [page] = await listMeetings(site.id);

    expect(await saveLogistics({ meetings: [dated(ceos.id, moved)] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((listed) => [listed.id, listed.date, listed.slug, listed.status])).toEqual([
      [page.id, moved, `atlanta-ceo-peer-group-${month(moved)}`, "draft"],
    ]);
    expect((await loadMeeting(site.id, page.id))!.draft).toMatchObject({ date: moved, slug: `atlanta-ceo-peer-group-${month(moved)}` });
    expect((await state()).answers.meetings).toEqual({ [ceos.id]: { pageId: page.id, date: moved } });
  });

  it("keeps a page name the chair chose, and the address of a page visitors already have", async () => {
    const { site, chair, saveGroups, saveLogistics } = await world();
    const [ceos, leaders] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" })]);
    const [first, second, moved, later] = [day(21), day(28), day(35), day(42)];
    await saveLogistics({ meetings: [dated(ceos.id, first), dated(leaders.id, second)] });
    const [renamed, live] = await listMeetings(site.id);

    // On Group meeting pages the chair gives the first page a name of their own, and publishes the second.
    const draft = (await loadMeeting(site.id, renamed.id))!.draft;
    // Typed on the screen, a page name is marked as the chair's.
    await saveMeeting({ siteId: site.id, id: renamed.id, values: meetingSchema.parse({ ...draft, slug: "spring-guest-day", slugTyped: true }), actorUserId: chair.user.id });
    await publishMeeting({ siteId: site.id, id: live.id, actorUserId: chair.user.id });

    expect(await saveLogistics({ meetings: [dated(ceos.id, moved), dated(leaders.id, later)] })).toEqual({ made: 0 });
    expect(await loadMeeting(site.id, renamed.id)).toMatchObject({ status: "draft", liveSlug: "spring-guest-day", draft: { date: moved, slug: "spring-guest-day" } });
    // A page visitors can already see is not moved from here at all: not its address, and not its date behind their backs.
    // It is moved on Group meeting pages, where the change is published.
    expect(await loadMeeting(site.id, live.id)).toMatchObject({
      status: "published",
      liveSlug: `key-leaders-${month(second)}`,
      hasChanges: false,
      draft: { date: second, slug: `key-leaders-${month(second)}` },
    });
    expect(await listMeetings(site.id)).toHaveLength(2);
  });

  it("leaves alone a page name that only begins like the one it would have suggested", async () => {
    const { site, chair, saveGroups, saveLogistics } = await world();
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21))] });
    const [page] = await listMeetings(site.id);
    const own = `${page.slug}-guest-day`;
    const draft = (await loadMeeting(site.id, page.id))!.draft;
    await saveMeeting({ siteId: site.id, id: page.id, values: meetingSchema.parse({ ...draft, slug: own, slugTyped: true }), actorUserId: chair.user.id });

    await saveLogistics({ meetings: [dated(ceos.id, day(28))] });
    expect(await loadMeeting(site.id, page.id)).toMatchObject({ draft: { date: day(28), slug: own } });
  });

  it("carries a corrected time or place to the drafts that still hold the old one, and to no other page", async () => {
    const { site, chair, saveGroups, saveLogistics } = await world();
    const [ceos, leaders, small] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" }), group("Small Business Circle", { programId: "sb" })]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21)), dated(leaders.id, day(28)), dated(small.id, day(35))] });
    const [untouched, edited, live] = await listMeetings(site.id);
    // On Group meeting pages the chair gives the second page a start of its own, and publishes the third.
    const draft = (await loadMeeting(site.id, edited.id))!.draft;
    await saveMeeting({ siteId: site.id, id: edited.id, values: meetingSchema.parse({ ...draft, startTime: "10:00" }), actorUserId: chair.user.id });
    await publishMeeting({ siteId: site.id, id: live.id, actorUserId: chair.user.id });

    // Back on the step, the chair corrects the usual start and the venue.
    const dates = [dated(ceos.id, day(21)), dated(leaders.id, day(28))];
    expect(await saveLogistics({ startTime: "09:00", venueName: "The Capital City Club", meetings: dates })).toEqual({ made: 0 });
    expect((await loadMeeting(site.id, untouched.id))!.draft).toMatchObject({ startTime: "09:00", endTime: "16:00", where: "The Capital City Club, 34 Broad St NW, Atlanta" });
    // A page given times of its own keeps them, and its place with them.
    expect((await loadMeeting(site.id, edited.id))!.draft).toMatchObject({ startTime: "10:00", where: "The Commerce Club, 34 Broad St NW, Atlanta" });
    // What visitors already see is never changed from here.
    expect(await loadMeeting(site.id, live.id)).toMatchObject({ hasChanges: false, draft: { startTime: "08:00", where: "The Commerce Club, 34 Broad St NW, Atlanta" } });

    // The same again changes nothing: there is no old value left to match.
    expect(await saveLogistics({ startTime: "09:00", venueName: "The Capital City Club", meetings: dates })).toEqual({ made: 0 });
    expect((await loadMeeting(site.id, untouched.id))!.draft.startTime).toBe("09:00");
  });

  it("gives two groups of one type on one date a single page", async () => {
    const { site, saveGroups, saveLogistics, state, view } = await world();
    const [morning, afternoon] = await saveGroups([group("CEO Group One"), group("CEO Group Two")]);
    const date = day(21);

    expect(await saveLogistics({ meetings: [dated(morning.id, date), dated(afternoon.id, date)] })).toEqual({ made: 1 });
    const pages = await listMeetings(site.id);
    expect(pages.map((page) => [page.type, page.date])).toEqual([["Chief Executive", date]]);
    expect((await state()).answers.meetings).toEqual({ [morning.id]: { pageId: pages[0].id, date } });
    // The second group is shown the page that is already there.
    expect((await view()).meetingRows).toMatchObject([
      { ref: morning.id, date, page: { id: pages[0].id, status: "draft" }, elsewhere: null },
      { ref: afternoon.id, date: "", page: null, elsewhere: { id: pages[0].id, date, status: "draft" } },
    ]);

    expect(await saveLogistics({ meetings: [dated(morning.id, date), dated(afternoon.id, date)] })).toEqual({ made: 0 });
    expect(await listMeetings(site.id)).toHaveLength(1);

    // On another date the second group has a meeting of its own.
    const other = day(28);
    expect(await saveLogistics({ meetings: [dated(morning.id, date), dated(afternoon.id, other)] })).toEqual({ made: 1 });
    expect((await listMeetings(site.id)).map((page) => [page.date, page.slug])).toEqual([
      [date, `ceo-group-one-${month(date)}`],
      [other, `ceo-group-two-${month(other)}`],
    ]);
  });

  it("gives a group whose type the chair typed a custom event page", async () => {
    const { site, saveGroups, saveLogistics } = await world();
    const [founders] = await saveGroups([group("Founders Forum", { programId: null, customType: "Founders" })]);
    const date = day(21);
    expect(await saveLogistics({ meetings: [dated(founders.id, date)] })).toEqual({ made: 1 });

    const [page] = await listMeetings(site.id);
    expect(page).toMatchObject({ type: "Custom event", date, slug: `founders-forum-${month(date)}`, status: "draft" });
    expect((await loadMeeting(site.id, page.id))!.draft).toMatchObject({ programId: "custom", headline: "Join us at our next event", lead: "", who: "", format: "" });
  });

  it("gives a chair with no group one line, and the meeting type they choose", async () => {
    const { site, saveGroups, saveLogistics, state, view } = await world();
    const date = day(21);
    expect((await view()).meetingRows).toEqual([{ ref: "first", group: "", type: "", programId: "ce", date: "", page: null, elsewhere: null }]);

    expect(await saveLogistics({ meetings: [dated("first", date, "sb")] })).toEqual({ made: 1 });
    const [page] = await listMeetings(site.id);
    expect(page).toMatchObject({ type: "Small Business", date, slug: `small-business-${month(date)}`, status: "draft" });
    expect((await state()).answers.meetings).toEqual({ first: { pageId: page.id, date } });
    // Once the page exists its type is settled, and the line says which it is.
    expect((await view()).meetingRows).toEqual([
      { ref: "first", group: "", type: "Small Business", programId: "sb", date, page: { id: page.id, status: "draft", slug: `small-business-${month(date)}`, liveDate: "" }, elsewhere: null },
    ]);
    // Choosing another type on the line now changes nothing: the page keeps the type it was made with.
    expect(await saveLogistics({ meetings: [dated("first", day(22), "ke")] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((listed) => [listed.type, listed.date])).toEqual([["Small Business", day(22)]]);
    expect(await saveLogistics({ meetings: [dated("first", date, "sb")] })).toEqual({ made: 0 });

    // Once they have a group, meetings are asked for by group: the single line is no longer read.
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    expect(await saveLogistics({ meetings: [dated("first", day(49), "ke")] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((listed) => [listed.id, listed.date, listed.slug])).toEqual([[page.id, date, `small-business-${month(date)}`]]);
    expect((await view()).meetingRows.map((row) => row.ref)).toEqual([ceos.id]);
  });

  it("marks a line whose meeting type does not exist, and keeps the rest", async () => {
    const { site, saveLogistics, state } = await world();
    expect(await refusal(saveLogistics({ timeZone: "America/Denver", meetings: [dated("first", day(21), "zz")] }))).toEqual({
      message: "Your usual meeting was saved. Check the dates marked below.",
      // Named by the line itself, so the message stays with it however the list has changed since.
      errors: { "meetings.first.programId": "Choose a meeting type." },
    });
    expect(await listMeetings(site.id)).toEqual([]);
    expect((await state()).answers).toEqual({ usual: USUAL, meetings: {} });
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/Denver");
  });

  it("passes over a line that names a group the chair does not lead", async () => {
    const alpha = await world("alpha");
    const coChair = await makeMember(alpha.site.id, "co_chair", "co@alpha.test");
    const bravo = await world("bravo");
    const [mine] = await alpha.saveGroups([group("Atlanta CEO Peer Group")]);
    // A group the co-chair leads alone: the chair does not lead it.
    const [theirs] = await saveChairGroups({
      siteId: alpha.site.id,
      memberId: coChair.member.id,
      groups: groupsInput([group("Co-chair's group", { programId: "ke", chairIds: [coChair.member.id] })]),
      actorUserId: coChair.user.id,
      coChairsOn: true,
    });
    const [far] = await bravo.saveGroups([group("Bravo's group", { programId: "sb" })]);
    const date = day(21);

    expect(
      await alpha.saveLogistics({ meetings: [dated(theirs.id, date), dated(far.id, date), dated("99999999-9999-4999-8999-999999999999", date), dated("first", date, "al")] }),
    ).toEqual({ made: 0 });
    expect(await listMeetings(alpha.site.id)).toEqual([]);
    expect(await listMeetings(bravo.site.id)).toEqual([]);
    expect((await alpha.state()).answers.meetings).toEqual({});

    // Their own group's line, in the same form, still makes its page.
    expect(await alpha.saveLogistics({ meetings: [dated(theirs.id, date), dated(mine.id, date)] })).toEqual({ made: 1 });
    expect((await listMeetings(alpha.site.id)).map((page) => page.type)).toEqual(["Chief Executive"]);
    expect(Object.keys((await alpha.state()).answers.meetings)).toEqual([mine.id]);
  });

  it("refuses a next meeting date that has passed, and makes no page for it", async () => {
    const { site, saveGroups, saveLogistics, state } = await world();
    const [ceos, leaders] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" })]);

    expect(await refusal(saveLogistics({ meetings: [dated(ceos.id, day(-10)), dated(leaders.id, day(21))] }))).toEqual({
      message: "Your usual meeting was saved. Check the dates marked below.",
      errors: { [`meetings.${ceos.id}.date`]: "Choose a date from today on." },
    });
    // The line that could be used was: one page, for the date still to come.
    expect((await listMeetings(site.id)).map((page) => [page.type, page.date])).toEqual([["Key Executive", day(21)]]);
    expect(Object.keys((await state()).answers.meetings)).toEqual([leaders.id]);
    expect((await state()).answers.usual).toEqual(USUAL);

    // Today is still to come.
    expect(await saveLogistics({ meetings: [dated(ceos.id, day(0)), dated(leaders.id, day(21))] })).toEqual({ made: 1 });
  });

  it("never moves a page whose day has passed: the line is free again, and the next date makes a new page", async () => {
    const { site, chair, saveGroups, saveLogistics, state, view } = await world();
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21))] });
    const [page] = await listMeetings(site.id);
    // Time passes: the meeting was ten days ago, and guests asked for seats on its page.
    const draft = (await loadMeeting(site.id, page.id))!.draft;
    await saveMeeting({ siteId: site.id, id: page.id, values: meetingSchema.parse({ ...draft, date: day(-10) }), actorUserId: chair.user.id });

    // The line no longer follows it: it asks for the next date, and is not offered a page that is over.
    expect((await view()).meetingRows).toMatchObject([{ ref: ceos.id, date: "", page: null, elsewhere: null }]);
    expect((await view()).madeDrafts).toEqual([]);
    // A day gone by is refused as it would be for any line.
    expect(await refusal(saveLogistics({ meetings: [dated(ceos.id, day(-3))] }))).toMatchObject({ errors: { [`meetings.${ceos.id}.date`]: "Choose a date from today on." } });

    // The next date makes a page of its own. Last month's page, and whoever asked about it, stay as they were.
    expect(await saveLogistics({ meetings: [dated(ceos.id, day(18))] })).toEqual({ made: 1 });
    const pages = await listMeetings(site.id);
    expect(pages.map((listed) => listed.date)).toEqual([day(-10), day(18)]);
    expect(pages[0].id).toBe(page.id);
    expect((await state()).answers.meetings[ceos.id]).toEqual({ pageId: pages[1].id, date: day(18) });
  });

  it("forgets a page that was removed on Group meeting pages, and makes a new one when asked again", async () => {
    const { site, chair, saveGroups, saveLogistics, state } = await world();
    const [ceos, leaders] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" })]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21)), dated(leaders.id, day(28))] });
    const [first] = await listMeetings(site.id);
    await removeMeeting({ siteId: site.id, id: first.id, actorUserId: chair.user.id });

    // The next save of the step drops what is gone, whether or not that line has a date.
    await saveLogistics({ meetings: [dated(leaders.id, day(28))] });
    expect(Object.keys((await state()).answers.meetings)).toEqual([leaders.id]);
    expect(await saveLogistics({ meetings: [dated(ceos.id, day(35)), dated(leaders.id, day(28))] })).toEqual({ made: 1 });
    expect((await listMeetings(site.id)).map((page) => page.date)).toEqual([day(28), day(35)]);
  });

  it("hands the page made on the single line to the chair's first group of its type, to move like any other", async () => {
    const { site, saveGroups, saveLogistics, state, view } = await world();
    await saveLogistics({ meetings: [dated("first", day(21), "ke")] });
    const [page] = await listMeetings(site.id);
    const [ceos, leaders, more] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" }), group("More Key Leaders", { programId: "ke" })]);

    // The Key Executive group follows it; the Chief Executive group has none; the second Key Executive group sees it as already set up.
    expect((await view()).meetingRows).toMatchObject([
      { ref: ceos.id, date: "", page: null, elsewhere: null },
      { ref: leaders.id, date: day(21), page: { id: page.id, status: "draft" }, elsewhere: null },
      { ref: more.id, date: "", page: null, elsewhere: { id: page.id } },
    ]);

    // A changed date moves that same page, and it is kept under the group from then on.
    expect(await saveLogistics({ meetings: [dated(leaders.id, day(28))] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((listed) => [listed.id, listed.date, listed.slug])).toEqual([[page.id, day(28), `key-leaders-${month(day(28))}`]]);
    expect((await state()).answers.meetings).toEqual({ [leaders.id]: { pageId: page.id, date: day(28) } });
  });

  it("makes no second page for a meeting somebody already set up, and does not publish theirs", async () => {
    const { site, chair, saveGroups, saveLogistics, state, view, context } = await world();
    await named(site, chair, "Ann", "Lee");
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    const date = day(21);
    // The co-chair made this meeting's page on Group meeting pages.
    const theirs = await saveMeeting({
      siteId: site.id,
      id: null,
      values: meetingSchema.parse({ ...startingDoc(CE, [coChair.member.id]), slug: "june-guest-day", date }),
      actorUserId: coChair.user.id,
    });

    expect(await saveLogistics({ meetings: [dated(ceos.id, date)] })).toEqual({ made: 0 });
    expect((await listMeetings(site.id)).map((page) => [page.id, page.slug])).toEqual([[theirs, "june-guest-day"]]);
    expect((await state()).answers.meetings).toEqual({});
    expect((await view()).meetingRows).toMatchObject([{ ref: ceos.id, date: "", page: null, elsewhere: { id: theirs, date, status: "draft" } }]);

    // It is theirs to publish: finishing Get started leaves it a draft.
    expect((await loadPublishPlan(await context(), await view())).meetings).toEqual([]);
    expect(await finishOnboarding({ context: await context(), publish: await shown(await context()) })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });
    expect((await loadMeeting(site.id, theirs))!.status).toBe("draft");
    expect(await record("meeting.published")).toEqual([]);
  });
});

describe("Your website", () => {
  it("puts the template and the footer in the front page's draft, and leaves what visitors see alone", async () => {
    const { site, chair, saveWebsite } = await world();
    await named(site, chair, "Ann", "Lee");
    const before = await loadFrontPage(site.id);
    expect(before).toMatchObject({ hasChanges: false, published: { template: "classic" } });

    await saveWebsite({ template: "midnight", businessLine: "  an Alpha  Advisory, LLC Brand ", address: "34 Broad St NW, Atlanta, GA 30303" });
    const after = await loadFrontPage(site.id);
    expect(after.draft.template).toBe("midnight");
    expect(after.draft.footer).toEqual({ businessLine: "an Alpha Advisory, LLC Brand", address: "34 Broad St NW, Atlanta, GA 30303" });
    expect(after.draft).toEqual({ ...before.draft, template: "midnight", footer: after.draft.footer });
    expect(after.published).toEqual(before.published);
    expect(after.hasChanges).toBe(true);
    expect(await record("front_page.published")).toEqual([]);
  });

  it("makes the chair's own page, live at once, named after them, with their groups kept", async () => {
    const { site, chair, saveGroups, saveWebsite } = await world();
    await named(site, chair, "Ann", "Lee");
    const groups = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" })]);
    expect(await loadPublicChairPage(site.id, "ann-lee")).toBeNull();

    await saveWebsite({ chairPageMode: "own" });
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({ saved: true, mode: "own", slug: "ann-lee", name: "Ann Lee", groups });
    // A chair page has no draft: it is there for visitors now.
    const live = (await loadPublicChairPage(site.id, "ann-lee"))!;
    expect(live).toMatchObject({ memberId: chair.member.id, name: "Ann Lee", slug: "ann-lee" });
    expect(live.groups.map((made) => made.id)).toEqual(groups.map((made) => made.id));
    expect(await record("chair_page.saved")).toMatchObject([{ actorUserId: chair.user.id, targetId: chair.member.id, metadata: { mode: "own", slug: "ann-lee" } }]);
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "Ann", lastName: "Lee" });

    // Saved again, the page, its name and its groups are as they were.
    await saveWebsite({ chairPageMode: "own", template: "classic" });
    expect(await loadChairPageSetup(site.id, chair.member.id)).toMatchObject({ saved: true, mode: "own", slug: "ann-lee", groups });
    expect(await platformDb().select().from(schema.chairPages)).toHaveLength(1);
  });

  it("needs the link before it sends people to the page Vistage provides", async () => {
    const { site, chair, saveGroups, saveWebsite } = await world();
    await named(site, chair, "Ann", "Lee");
    const groups = await saveGroups([group("Atlanta CEO Peer Group")]);

    expect(await refusal(saveWebsite({ chairPageMode: "vistage", vistageUrl: "" }))).toEqual({
      message: "Your design and footer were saved. Check the field marked below.",
      errors: { vistageUrl: "Enter the link to your page on vistage.com, or choose a page on your own site." },
    });
    // The choice was not saved. The design chosen with it was, into the draft only.
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, draft: { template: "modern" }, published: { template: "classic" } });

    await saveWebsite({ chairPageMode: "vistage", vistageUrl: "vistage.com/chairs/ann-lee" });
    const setup = (await loadChairPageSetup(site.id, chair.member.id))!;
    expect(setup).toMatchObject({ saved: true, mode: "vistage", vistageUrl: "https://vistage.com/chairs/ann-lee" });
    // No page of their own on the site, and their groups are as they were.
    expect(await loadPublicChairPage(site.id, setup.slug)).toBeNull();
    expect(await loadChairGroups(site.id, chair.member.id)).toEqual(groups);
    expect((await loadFrontPage(site.id)).draft.template).toBe("modern");
  });

  it("keeps the Vistage link as the box has it: it starts from the one already given, and emptied it is taken away", async () => {
    const { site, chair, saveWebsite, view } = await world();
    await platformDb()
      .insert(schema.chairProfiles)
      .values({ siteId: site.id, memberId: chair.member.id, firstName: "Ann", lastName: "Lee", vistageUrl: "https://www.vistage.com/chairs/ann-lee" });
    const stored = async () => (await platformDb().select().from(schema.chairProfiles).where(eq(schema.chairProfiles.memberId, chair.member.id)))[0].vistageUrl;
    const shows = async () => (await loadChairPageSetup(site.id, chair.member.id))!.showVistageLink;

    // The box starts from the link already given, so sending it back changes nothing.
    expect((await view()).website.chairPage).toMatchObject({ vistageUrl: "https://www.vistage.com/chairs/ann-lee" });
    await saveWebsite({ chairPageMode: "own", vistageUrl: "https://www.vistage.com/chairs/ann-lee" });
    expect(await stored()).toBe("https://www.vistage.com/chairs/ann-lee");

    // On Chair page the chair switches "Also link to my Vistage page" off. Saving this step again leaves it off.
    await platformDb().update(schema.chairPages).set({ showVistageLink: false }).where(eq(schema.chairPages.memberId, chair.member.id));
    await saveWebsite({ chairPageMode: "own", vistageUrl: "https://www.vistage.com/chairs/ann-lee" });
    expect(await shows()).toBe(false);

    // A link typed here replaces it.
    await saveWebsite({ chairPageMode: "vistage", vistageUrl: "https://www.vistage.com/chairs/ann" });
    expect(await stored()).toBe("https://www.vistage.com/chairs/ann");

    // Emptied, the link is taken away, and a page on their own site no longer points at it.
    await saveWebsite({ chairPageMode: "own", vistageUrl: "" });
    expect(await stored()).toBeNull();
    expect(await shows()).toBe(false);
    // "The page Vistage provides" cannot be chosen with the box empty, even though a link was once known.
    expect(await refusal(saveWebsite({ chairPageMode: "vistage", vistageUrl: "" }))).toMatchObject({ errors: { vistageUrl: expect.any(String) } });
    // Given again, for the first time since it was taken away, it shows.
    await saveWebsite({ chairPageMode: "own", vistageUrl: "vistage.com/chairs/ann-lee" });
    expect(await shows()).toBe(true);
  });

  it("needs the chair's name before it can make a page of their own", async () => {
    const { site, chair, saveWebsite } = await world();

    expect(await refusal(saveWebsite({ chairPageMode: "own" }))).toEqual({
      message: "Your design and footer were saved. Your chair page needs your name: add it on About you, then save this step again.",
      errors: { chairPageMode: "Add your name on About you first: it is the heading of your chair page." },
    });
    // No page was made. The design is not lost with it: it waits in the draft.
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, draft: { template: "modern" }, published: { template: "classic" } });

    await named(site, chair, "Ann", "Lee");
    await saveWebsite({ chairPageMode: "own" });
    expect((await loadChairPageSetup(site.id, chair.member.id))!.slug).toBe("ann-lee");
  });

  it("saves only the front page while Chair page is off for the site", async () => {
    const { site, saveWebsite } = await world();
    // Neither a name nor a link is asked for: the chair page part is not read.
    await saveWebsite({ chairPageMode: "vistage", vistageUrl: "" }, false);
    await saveWebsite({ chairPageMode: "own", template: "midnight" }, false);
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect(await record("chair_page.saved")).toEqual([]);
    expect((await loadFrontPage(site.id)).draft.template).toBe("midnight");
  });
});

describe("what the Get started screen is given", () => {
  it("is given nothing for the people it is not for", async () => {
    const { site, chair, viewer } = await world();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const helper = await makeMember(site.id, "assistant", "helper@alpha.test", ["site.settings", "front_page.edit"]);
    await startSetUp(site, helper);
    const owner = await makeUser("owner@platform.test", { superAdmin: true });

    expect(await loadOnboarding(await contextOf(site, viewer))).toMatchObject({ status: "in_progress" });
    // A chair with no set-up, an assistant, and the super admin looking in.
    expect(await loadOnboarding(await contextOf(site, viewerOf(site, coChair)))).toBeNull();
    expect(await loadOnboarding(await contextOf(site, viewerOf(site, helper)))).toBeNull();
    expect(await loadOnboarding(await contextOf(site, { userId: owner.id, email: owner.email, name: "Owner", isSuperAdmin: true, memberships: [] }))).toBeNull();
    // The switch off.
    await switchOn(site.id, "onboarding", false);
    expect(await loadOnboarding(await contextOf(site, viewer))).toBeNull();
    expect((await setUpOf(chair)).status).toBe("in_progress");
  });

  it("starts with the site as it is: every step, nothing ticked, the usual defaults", async () => {
    const { chair, view } = await world();
    const shown = await view();
    expect(shown).toMatchObject({
      status: "in_progress",
      steps: ALL_STEPS,
      completedSteps: [],
      facts: { firstName: "", lastName: "", groupCount: 0 },
      address: "alpha.platform.test",
      origin: "https://alpha.platform.test",
      profile: { ...blankProfile, memberId: chair.member.id, photoUrl: null },
      groups: [],
      timeZone: "America/New_York",
      usual: NO_USUAL_MEETING,
      website: { template: "classic", businessLine: "", address: "", waiting: "none", changed: { design: false, footer: false }, chairPage: { mode: "own", vistageUrl: "", saved: false } },
    });
    // A group's type is one of the Vistage programs; a meeting can also be a custom event.
    expect(shown.groupTypes).toEqual(PROGRAMS.filter((type) => type.hasProgram).map((type) => ({ id: type.id, short: type.short })));
    expect(shown.groupTypes[0]).toEqual({ id: "ce", short: "Chief Executive" });
    expect(shown.groupTypes.map((type) => type.id)).not.toContain("custom");
    expect(shown.meetingTypes).toEqual(PROGRAMS.map((type) => ({ id: type.id, short: type.short })));
    expect(shown.meetingTypes.at(-1)).toEqual({ id: "custom", short: "Custom event" });
  });

  it("leaves out the steps, and what they would list, for screens switched off", async () => {
    const { site, chair, saveGroups, saveLogistics, view } = await world();
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21))] });
    await platformDb().update(schema.chairOnboarding).set({ completedSteps: ["about", "groups", "logistics", "billing"] }).where(eq(schema.chairOnboarding.memberId, chair.member.id));
    expect(await view()).toMatchObject({ steps: ALL_STEPS, completedSteps: ["about", "groups", "logistics"] });

    await switchOn(site.id, "chair_page", false);
    const noChairPage = await view();
    expect(noChairPage).toMatchObject({ steps: ["about", "logistics", "website", "review"], completedSteps: ["about", "logistics"], groupTypes: [], website: { chairPage: null } });
    // The groups are still read: their meetings are asked for by group.
    expect(noChairPage.meetingRows.map((row) => row.ref)).toEqual([ceos.id]);

    await switchOn(site.id, "meetings", false);
    expect(await view()).toMatchObject({ steps: ["about", "website", "review"], completedSteps: ["about"], meetingTypes: [], meetingRows: [] });
  });

  it("starts the name from the one they signed up with, only until their profile has one", async () => {
    const { site, chair, view } = await world();
    await platformDb().update(schema.users).set({ firstName: "Ann", lastName: "Lee" }).where(eq(schema.users.id, chair.user.id));

    const first = await view();
    expect(first.profile).toMatchObject({ firstName: "Ann", lastName: "Lee" });
    // It is an offer on the screen, not a saved answer: the step is still theirs to save.
    expect(first.facts).toEqual({ firstName: "", lastName: "", groupCount: 0 });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "", lastName: "" });
    expect(await profileHasName(site.id, chair.member.id)).toBe(false);

    // Once the profile has a name, even half of one, the profile is what is shown.
    await named(site, chair, "Anna", "");
    expect(await view()).toMatchObject({ profile: { firstName: "Anna", lastName: "" }, facts: { firstName: "Anna", lastName: "" } });
    await named(site, chair, "Anna", "Li");
    expect(await view()).toMatchObject({ profile: { firstName: "Anna", lastName: "Li" }, facts: { firstName: "Anna", lastName: "Li" } });
  });

  it("starts each name from its own field: a first name of two words stays whole", async () => {
    const { chair, view } = await world();
    await platformDb().update(schema.users).set({ firstName: "Mary Ann", lastName: "Smith" }).where(eq(schema.users.id, chair.user.id));
    expect((await view()).profile).toMatchObject({ firstName: "Mary Ann", lastName: "Smith" });

    await platformDb().update(schema.users).set({ firstName: null, lastName: "Smith" }).where(eq(schema.users.id, chair.user.id));
    expect((await view()).profile).toMatchObject({ firstName: "", lastName: "Smith" });
  });

  it("always asks a chair with no group for a date, whatever pages are already coming up", async () => {
    const { site, chair, view } = await world();
    // A co-chair has a Chief Executive meeting set up for next month.
    await saveMeeting({
      siteId: site.id,
      id: null,
      values: meetingSchema.parse({ ...startingDoc(CE, [chair.member.id]), slug: "next-month", date: day(30) }),
      actorUserId: chair.user.id,
    });
    // The single line chooses its own meeting type, so it is never "already set up".
    expect((await view()).meetingRows).toEqual([{ ref: "first", group: "", type: "", programId: "ce", date: "", page: null, elsewhere: null }]);
    expect((await view()).madeDrafts).toEqual([]);
  });

  it("shows a made page's date as it stands today, and pages made elsewhere", async () => {
    const { site, chair, saveGroups, saveLogistics, view } = await world();
    const [ceos, leaders, small] = await saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" }), group("Small Business Circle", { programId: "sb" })]);
    const [first, moved, theirs] = [day(21), day(24), day(30)];
    await saveLogistics({ meetings: [dated(ceos.id, first)] });
    const [made] = await listMeetings(site.id);

    // On Group meeting pages the chair moves that meeting, and sets up one for Key Leaders.
    const draft = (await loadMeeting(site.id, made.id))!.draft;
    await saveMeeting({ siteId: site.id, id: made.id, values: meetingSchema.parse({ ...draft, date: moved }), actorUserId: chair.user.id });
    const other = await saveMeeting({
      siteId: site.id,
      id: null,
      values: meetingSchema.parse({ ...startingDoc(program("ke"), [chair.member.id]), slug: "key-leaders-day", date: theirs }),
      actorUserId: chair.user.id,
    });
    // A Small Business meeting that has been and gone is not one "coming up".
    await saveMeeting({
      siteId: site.id,
      id: null,
      values: meetingSchema.parse({ ...startingDoc(program("sb"), [chair.member.id]), slug: "last-month", date: day(-14) }),
      actorUserId: chair.user.id,
    });

    expect((await view()).meetingRows).toEqual([
      { ref: ceos.id, group: "Atlanta CEO Peer Group", type: "Chief Executive", programId: "ce", date: moved, page: { id: made.id, status: "draft", slug: `atlanta-ceo-peer-group-${month(first)}`, liveDate: "" }, elsewhere: null },
      { ref: leaders.id, group: "Key Leaders", type: "Key Executive", programId: "ke", date: "", page: null, elsewhere: { id: other, date: theirs, status: "draft" } },
      { ref: small.id, group: "Small Business Circle", type: "Small Business", programId: "sb", date: "", page: null, elsewhere: null },
    ]);

    // Published elsewhere, each says so.
    await publishMeeting({ siteId: site.id, id: made.id, actorUserId: chair.user.id });
    await publishMeeting({ siteId: site.id, id: other, actorUserId: chair.user.id });
    // The line's own page now carries the date visitors see, which is what the screen prints for it.
    expect((await view()).meetingRows).toMatchObject([{ page: { id: made.id, status: "published", liveDate: moved } }, { elsewhere: { id: other, status: "published" } }, {}]);

    // Removed elsewhere, the line asks for a date again.
    await removeMeeting({ siteId: site.id, id: made.id, actorUserId: chair.user.id });
    expect((await view()).meetingRows[0]).toMatchObject({ ref: ceos.id, date: "", page: null, elsewhere: null });
  });
});

describe("Review and publish", () => {
  /** A chair who has been through every step: named, two dated groups, and a template waiting in the draft. */
  async function ready(slug = "alpha") {
    const made = await world(slug);
    await named(made.site, made.chair, "Ann", "Lee");
    const [ceos, leaders] = await made.saveGroups([group("Atlanta CEO Peer Group"), group("Key Leaders", { programId: "ke" })]);
    const dates = [day(21), day(28)] as const;
    await made.saveLogistics({ meetings: [dated(ceos.id, dates[0]), dated(leaders.id, dates[1])] });
    await made.saveWebsite({ template: "modern" });
    const [first, second] = await listMeetings(made.site.id);
    for (const step of ["about", "groups", "logistics", "website"] as const) {
      await markStep({ siteId: made.site.id, memberId: made.chair.member.id, step, done: true });
    }
    return { ...made, dates, pages: [first.id, second.id] as const };
  }
  const LOCATION = "Enter the venue address or Zoom link, or switch Location off.";

  /** Location switched on with no place given: a page that cannot be published yet. */
  async function unready(site: Site, chair: Person, id: string) {
    const draft = (await loadMeeting(site.id, id))!.draft;
    await saveMeeting({
      siteId: site.id,
      id,
      values: meetingSchema.parse({ ...draft, where: "", sections: { ...draft.sections, location: true } }),
      actorUserId: chair.user.id,
    });
  }

  it("says what publishing would do: the front page, and each meeting page Get started made that is still a draft", async () => {
    const { site, chair, context, view, dates, pages } = await ready();
    await unready(site, chair, pages[1]);

    expect(await loadPublishPlan(await context(), await view())).toEqual({
      frontPage: "yours",
      meetings: [
        { id: pages[0], type: "Chief Executive", date: dates[0], day: formatDay(dates[0]), slug: `/meetings/atlanta-ceo-peer-group-${month(dates[0])}`, problem: null },
        { id: pages[1], type: "Key Executive", date: dates[1], day: formatDay(dates[1]), slug: `/meetings/key-leaders-${month(dates[1])}`, problem: LOCATION },
      ],
    });

    // What the screen sends back with Publish and finish: the front page, and only the page that is ready.
    expect(await shown(await context())).toEqual({ frontPage: true, meetings: [pages[0]] });

    // A page the chair already published is no longer waiting.
    await publishMeeting({ siteId: site.id, id: pages[0], actorUserId: chair.user.id });
    expect((await loadPublishPlan(await context(), await view())).meetings.map((meeting) => meeting.id)).toEqual([pages[1]]);
  });

  it("leaves the front page for its own screen when other changes are waiting there, such as another chair's unfinished work", async () => {
    const { site, chair, context, view } = await ready();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    await startSetUp(site, coChair);
    await named(site, coChair, "Cora", "Co");
    const coViewer = viewerOf(site, coChair);
    // The chair is half way through new wording at the top of the page.
    await changeFrontPage({ siteId: site.id, userId: chair.user.id, coChairsOn: true, landingPagesOn: false }, { kind: "heroCopy", label: "", heading: "A headline not finished ye", intro: "" });

    for (const who of [await context(), await contextOf(site, coViewer)]) {
      const plan = await loadPublishPlan(who, (await loadOnboarding(who))!);
      expect(plan.frontPage).toBe("others");
      expect(listedIn(plan).frontPage).toBe(false);
    }
    expect((await view()).website.waiting).toBe("others");
    // The design chosen here is among what waits, and the review can still say which part it is.
    expect((await view()).website.changed.design).toBe(true);

    // The co-chair finishes with Publish and finish. Even a screen that claimed the front page would not get it published.
    const coContext = await contextOf(site, coViewer);
    expect(await finishOnboarding({ context: coContext, publish: { frontPage: true, meetings: [] } })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" }, draft: { template: "modern" } });
    expect(await record("front_page.published")).toEqual([]);
    // Nor are the chair's drafted meeting pages the co-chair's to publish: they are not on the co-chair's list.
    expect((await listMeetings(site.id)).map((page) => page.status)).toEqual(["draft", "draft"]);
    expect((await setUpOf(coChair)).status).toBe("completed");
  });

  it("publishes only what the screen listed: nothing that began to wait after it was read", async () => {
    const { site, chair, context, pages } = await ready();
    // The screen was read while only the first meeting page was ready.
    await unready(site, chair, pages[1]);
    const listed = await shown(await context());
    expect(listed).toEqual({ frontPage: true, meetings: [pages[0]] });
    // Before the button is pressed the second page is made ready on its own screen, in another window.
    const draft = (await loadMeeting(site.id, pages[1]))!.draft;
    await saveMeeting({ siteId: site.id, id: pages[1], values: meetingSchema.parse({ ...draft, where: "The Commerce Club" }), actorUserId: chair.user.id });

    expect(await finishOnboarding({ context: await context(), publish: listed })).toEqual({ publishedFrontPage: true, publishedMeetings: 1, leftAsDrafts: [] });
    expect((await loadMeeting(site.id, pages[0]))!.status).toBe("published");
    expect((await loadMeeting(site.id, pages[1]))!.status).toBe("draft");
  });

  it("publishes the front page and the meeting pages that are ready, and leaves the rest as drafts with the reason", async () => {
    const { site, chair, context, dates, pages } = await ready();
    await unready(site, chair, pages[1]);
    expect((await loadFrontPage(site.id)).published.template).toBe("classic");

    // The screen listed both pages as ready; by the time the button is pressed, the second no longer is.
    expect(await finishOnboarding({ context: await context(), publish: { frontPage: true, meetings: [pages[0], pages[1]] } })).toEqual({
      publishedFrontPage: true,
      publishedMeetings: 1,
      leftAsDrafts: [LOCATION],
    });

    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: false, published: { template: "modern", footer: { businessLine: "Alpha CEO Group LLC" } } });
    expect(await loadMeeting(site.id, pages[0])).toMatchObject({ status: "published", liveSlug: `atlanta-ceo-peer-group-${month(dates[0])}`, hasChanges: false });
    expect(await loadMeeting(site.id, pages[1])).toMatchObject({ status: "draft" });
    expect(await record("front_page.published")).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id }]);
    expect(await record("meeting.published")).toMatchObject([{ targetId: pages[0], actorUserId: chair.user.id }]);

    const done = await setUpOf(chair);
    expect(done).toMatchObject({ status: "completed", completedSteps: ALL_STEPS });
    expect(done.completedAt).toBeInstanceOf(Date);
    expect(await record("onboarding.completed")).toMatchObject([
      {
        siteId: site.id,
        actorUserId: chair.user.id,
        targetType: "member",
        targetId: chair.member.id,
        metadata: { published: true, frontPage: true, meetings: 1 },
      },
    ]);

    // From here on they are a chair like any other.
    const after = await context();
    expect(await onboardingStanding(after)).toEqual({ open: false, sendThere: false });
    expect(await landingPath(after)).toBe("/dashboard/alpha/front-page");
    expect(labels(shellForSite(after, false).nav)).not.toContain("Get started");
  });

  it("publishes nothing when the chair finishes without publishing", async () => {
    const { site, chair, context, pages } = await ready();

    expect(await finishOnboarding({ context: await context(), publish: null })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });

    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" }, draft: { template: "modern" } });
    expect((await listMeetings(site.id)).map((page) => [page.id, page.status])).toEqual([
      [pages[0], "draft"],
      [pages[1], "draft"],
    ]);
    expect(await record("front_page.published")).toEqual([]);
    expect(await record("meeting.published")).toEqual([]);
    expect(await setUpOf(chair)).toMatchObject({ status: "completed", completedSteps: ALL_STEPS });
    expect(await record("onboarding.completed")).toMatchObject([{ actorUserId: chair.user.id, metadata: { published: false, frontPage: false, meetings: 0 } }]);
  });

  it("finishes a set-up that was put aside, with nothing to publish, and keeps the steps already ticked", async () => {
    const { site, chair, context } = await world();
    await named(site, chair, "Ann", "Lee");
    await markStep({ siteId: site.id, memberId: chair.member.id, step: "about", done: true });
    await setAside({ siteId: site.id, memberId: chair.member.id, actorUserId: chair.user.id });

    expect(await loadPublishPlan(await context(), (await loadOnboarding(await context()))!)).toEqual({ frontPage: "none", meetings: [] });
    expect(await finishOnboarding({ context: await context(), publish: await shown(await context()) })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });
    expect(await setUpOf(chair)).toMatchObject({ status: "completed", completedSteps: ["about", "review"] });
    expect(await record("front_page.published")).toEqual([]);
  });

  it("still publishes the page made from the single line once the chair has added their first group", async () => {
    const { site, chair, saveGroups, saveLogistics, context, view } = await world();
    await named(site, chair, "Ann", "Lee");
    // They skipped "Your groups", gave a date for their next meeting, then went back and added the group.
    expect(await saveLogistics({ meetings: [dated("first", day(21), "ce")] })).toEqual({ made: 1 });
    const [page] = await listMeetings(site.id);
    await saveGroups([group("Atlanta CEO Peer Group")]);

    // Get started made this page, so it is still on the list of what publishing does.
    expect((await loadPublishPlan(await context(), await view())).meetings.map((meeting) => meeting.id)).toEqual([page.id]);
    expect(await finishOnboarding({ context: await context(), publish: await shown(await context()) })).toMatchObject({ publishedMeetings: 1, leftAsDrafts: [] });
    expect((await loadMeeting(site.id, page.id))!.status).toBe("published");
  });

  it("publishes the page made from the single line even when the chair's group is of another type", async () => {
    const { site, chair, saveGroups, saveLogistics, context, view } = await world();
    await named(site, chair, "Ann", "Lee");
    await saveLogistics({ meetings: [dated("first", day(21), "sb")] });
    const [page] = await listMeetings(site.id);
    await saveGroups([group("Atlanta CEO Peer Group")]);

    // No line follows it, and it is still one Get started made: it is listed, and published.
    expect((await view()).meetingRows).toMatchObject([{ page: null, elsewhere: null }]);
    expect((await view()).madeDrafts).toEqual([page.id]);
    expect((await loadPublishPlan(await context(), await view())).meetings).toMatchObject([{ id: page.id, type: "Small Business", problem: null }]);
    expect(await finishOnboarding({ context: await context(), publish: await shown(await context()) })).toMatchObject({ publishedMeetings: 1 });
    expect((await loadMeeting(site.id, page.id))!.status).toBe("published");
  });

  it("does nothing the second time: no second line in the record, and nothing drafted since is published", async () => {
    const { site, chair, context, pages } = await ready();
    expect(await finishOnboarding({ context: await context(), publish: null })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });
    const finishedAt = (await setUpOf(chair)).completedAt;

    // An old window still showing the last step presses Publish and finish.
    expect(await finishOnboarding({ context: await context(), publish: await shown(await context()) })).toEqual({ publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" } });
    expect((await loadMeeting(site.id, pages[0]))!.status).toBe("draft");
    expect(await record("onboarding.completed")).toHaveLength(1);
    expect((await setUpOf(chair)).completedAt).toEqual(finishedAt);
  });

  it("cannot be finished by anyone it is not for", async () => {
    const { site, chair, pages } = await ready();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const helper = await makeMember(site.id, "assistant", "helper@alpha.test", ["site.settings", "front_page.edit", "meetings.edit"]);
    await startSetUp(site, helper);
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const others: Viewer[] = [viewerOf(site, coChair), viewerOf(site, helper), { userId: owner.id, email: owner.email, name: "Owner", isSuperAdmin: true, memberships: [] }];

    for (const viewer of others) {
      expect(await refusal(finishOnboarding({ context: await contextOf(site, viewer), publish: { frontPage: true, meetings: [] } })), viewer.email).toEqual({ message: NOT_FOUND, errors: {} });
    }
    expect((await setUpOf(chair)).status).toBe("in_progress");
    expect((await setUpOf(helper)).status).toBe("in_progress");
    expect((await loadFrontPage(site.id)).hasChanges).toBe(true);
    expect((await loadMeeting(site.id, pages[0]))!.status).toBe("draft");
    expect(await record("onboarding.completed")).toEqual([]);
  });
});

describe("the Get started address", () => {
  /** Opens /dashboard/<site>/get-started as whoever is signed in. Answers with what the screen is handed, or with why it did not open. */
  async function open(slug: string, step?: string): Promise<{ step: string | null; status: string; plan: boolean } | string> {
    // Read here, not at the top: the page brings the whole screen with it, and only these tests need it.
    const { default: GetStartedPage } = await import("@/app/(app)/dashboard/[site]/get-started/page");
    try {
      const page = await GetStartedPage({ params: Promise.resolve({ site: slug }), searchParams: Promise.resolve(step ? { step } : {}) });
      const props = page.props as { step: string | null; plan: unknown; view: { status: string } };
      return { step: props.step, status: props.view.status, plan: props.plan !== null };
    } catch (error) {
      if (error instanceof browser.Redirected) return `sent to ${error.to}`;
      if (error instanceof Error && error.message === "not found") return "not found";
      throw error;
    }
  }

  it("gives the page the title of the step that is shown, behind the same check as the page", async () => {
    const { generateMetadata } = await import("@/app/(app)/dashboard/[site]/get-started/page");
    const title = async (slug: string, step?: string) => {
      try {
        return (await generateMetadata({ params: Promise.resolve({ site: slug }), searchParams: Promise.resolve(step ? { step } : {}) })).title;
      } catch (error) {
        if (error instanceof browser.Redirected) return `sent to ${error.to}`;
        if (error instanceof Error && error.message === "not found") return "not found";
        throw error;
      }
    };
    const { site, chair, viewer, context } = await world();
    const bravo = await world("bravo");

    // Nobody signed in learns nothing, and neither does a chair of another site.
    expect(await title("alpha", "groups")).toBe("sent to /sign-in");
    browser.viewer = bravo.viewer;
    expect(await title("alpha", "groups")).toBe("not found");

    browser.viewer = viewer;
    // With no step asked for, the title is that of the step they are shown: the first one not done.
    expect(await title("alpha")).toBe("Get started: About you");
    await markStep({ siteId: site.id, memberId: chair.member.id, step: "about", done: true });
    expect(await title("alpha")).toBe("Get started: Your groups");
    expect(await title("alpha", "logistics")).toBe("Get started: When and where you meet");
    expect(await title("alpha", "no-such-step")).toBe("Get started: Your groups");
    // A step the chair does not have is not shown, so it is not named.
    await switchOn(site.id, "meetings", false);
    expect(await title("alpha", "logistics")).toBe("Get started: Your groups");
    // Once finished, the screen says so whatever step is asked for, and so does the title.
    await named(site, chair, "Ann", "Lee");
    await finishOnboarding({ context: await context(), publish: null });
    expect(await title("alpha", "review")).toBe("Get started");
  });

  it("is not found for anyone the set-up is not for", async () => {
    const { site, viewer } = await world();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const usual = await makeMember(site.id, "assistant", "amy@alpha.test");
    const trusted = await makeMember(site.id, "assistant", "tess@alpha.test", ["site.settings", "front_page.edit", "meetings.edit"]);
    await startSetUp(site, trusted);
    const bravo = await world("bravo");
    const owner = await makeUser("owner@platform.test", { superAdmin: true });

    expect(await open("alpha")).toBe("sent to /sign-in");
    browser.viewer = viewer;
    expect(await open("alpha")).toMatchObject({ step: "about", status: "in_progress" });

    const others: Viewer[] = [
      viewerOf(site, coChair),
      viewerOf(site, usual),
      viewerOf(site, trusted),
      bravo.viewer,
      { userId: owner.id, email: owner.email, name: "Owner", isSuperAdmin: true, memberships: [] },
    ];
    for (const other of others) {
      browser.viewer = other;
      expect(await open("alpha"), other.email).toBe("not found");
      expect(await open("alpha", "review"), other.email).toBe("not found");
    }

    // And for the chair too, while the switch is off.
    await switchOn(site.id, "onboarding", false);
    browser.viewer = viewer;
    expect(await open("alpha")).toBe("not found");
  });

  it("opens at the step asked for, else at the first one not ticked off, and says so once set-up is finished", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;

    expect(await open("alpha")).toEqual({ step: "about", status: "in_progress", plan: false });
    expect(await open("alpha", "website")).toMatchObject({ step: "website" });
    // What publishing would do is worked out for the last step only.
    expect(await open("alpha", "review")).toEqual({ step: "review", status: "in_progress", plan: true });
    expect(await open("alpha", "billing")).toMatchObject({ step: "about" });

    await markStep({ siteId: site.id, memberId: chair.member.id, step: "about", done: true });
    await markStep({ siteId: site.id, memberId: chair.member.id, step: "logistics", done: true });
    expect(await open("alpha")).toMatchObject({ step: "groups" });
    // A step whose screen is switched off is not opened, even when asked for by name.
    await switchOn(site.id, "chair_page", false);
    expect(await open("alpha", "groups")).toMatchObject({ step: "website" });

    // Put aside, it still opens from the menu.
    await setAside({ siteId: site.id, memberId: chair.member.id, actorUserId: chair.user.id });
    expect(await open("alpha")).toMatchObject({ step: "website", status: "skipped" });

    // Finished, it says so whatever step is asked for.
    await platformDb().update(schema.chairOnboarding).set({ status: "completed" }).where(eq(schema.chairOnboarding.memberId, chair.member.id));
    for (const asked of [undefined, "about", "review", "billing"]) {
      expect(await open("alpha", asked), String(asked)).toEqual({ step: null, status: "completed", plan: false });
    }
  });
});

describe("Get started actions", () => {
  const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
  };
  /** A step that sends its answers as one piece. */
  const data = (value: unknown) => form({ data: JSON.stringify(value) });
  /** "Publish and finish", as the last step sends it: the button's word, and what the screen listed as going live. */
  const publishing = async (site: Site, viewer: Viewer) => {
    const listed = await shown(await contextOf(site, viewer));
    return form({ intent: "publish", frontPage: listed.frontPage ? "yes" : "", meetings: listed.meetings.join(",") });
  };
  const about = (changes: Record<string, string> = {}) =>
    form({
      firstName: "Ann",
      lastName: "Lee",
      title: "Vistage Chair",
      company: "Lee Advisory",
      phone: "(404) 555-0100",
      publicEmail: "Ann@Lee.example",
      cityState: "Atlanta, GA",
      linkedinUrl: "linkedin.com/in/annlee",
      bookingUrl: "https://cal.example/ann",
      shortBio: "Twenty years leading manufacturers.",
      ...changes,
    });
  const step = (name: string | null, slug = "alpha") => `/dashboard/${slug}/get-started${name ? `?step=${name}` : ""}`;

  /** Sends a step's form. Answers with where the chair was sent on to, or with what the screen was told. */
  async function press(sending: Promise<StepState>): Promise<StepState | { to: string }> {
    try {
      // A refusal says when it was made, so that the same words twice are heard twice. The time is not part of what it says.
      const { at, ...answer } = await sending;
      if (!answer.ok) expect(at, "a refusal carries the time it was made").toEqual(expect.any(Number));
      return answer;
    } catch (error) {
      if (error instanceof browser.Redirected) return { to: error.to };
      throw error;
    }
  }
  /** Presses "Finish later". Answers with where the chair was sent. */
  const finishLater = (slug = "alpha") =>
    setAsideAction(slug).then(
      () => null,
      (error: unknown) => (error instanceof browser.Redirected ? error.to : Promise.reject(error)),
    );

  /** Every form of the screen, sent to site alpha one after another. */
  const everyStep = () => [
    () => saveAboutAction("alpha", IDLE, about()),
    () => saveGroupsAction("alpha", IDLE, data({ groups: [group("Atlanta CEO Peer Group")] })),
    () => saveLogisticsAction("alpha", IDLE, data(logisticsSent({ timeZone: "America/Chicago", meetings: [dated("first", day(21), "ce")] }))),
    () => saveWebsiteAction("alpha", IDLE, data(websiteSent({ chairPageMode: "vistage", vistageUrl: "https://www.vistage.com/chairs/someone" }))),
    () => finishAction("alpha", IDLE, form({ intent: "publish" })),
  ];

  /** Nothing any step writes has been written on site alpha. */
  async function untouched(site: Site) {
    expect(await platformDb().select().from(schema.chairProfiles).where(eq(schema.chairProfiles.siteId, site.id))).toEqual([]);
    expect(await platformDb().select().from(schema.groups).where(eq(schema.groups.siteId, site.id))).toEqual([]);
    expect(await platformDb().select().from(schema.meetingPages).where(eq(schema.meetingPages.siteId, site.id))).toEqual([]);
    expect(await platformDb().select().from(schema.chairPages).where(eq(schema.chairPages.siteId, site.id))).toEqual([]);
    expect((await findSiteBySlug(site.slug))!.timeZone).toBe("America/New_York");
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: false, published: { template: "classic" } });
  }

  it("refuse anyone the set-up is not for, and change nothing", async () => {
    const { site, chair } = await world("alpha");
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    const helper = await makeMember(site.id, "assistant", "helper@alpha.test", ["site.settings", "front_page.edit", "chair_page.edit", "meetings.edit", "leads.work"]);
    await startSetUp(site, helper);
    const bravo = await world("bravo");
    const owner = await makeUser("owner@platform.test", { superAdmin: true });

    const callers: [string, Viewer | null, string][] = [
      ["nobody signed in", null, "Sign in to continue."],
      ["a chair of another site, part-way through their own", bravo.viewer, REFUSED],
      ["an assistant given Profile & integrations and more", viewerOf(site, helper), REFUSED],
      ["a co-chair whose invitation started no set-up", viewerOf(site, coChair), REFUSED],
      ["the super admin, who is not a chair here", { userId: owner.id, email: owner.email, name: "Owner", isSuperAdmin: true, memberships: [] }, REFUSED],
    ];
    for (const [who, viewer, message] of callers) {
      browser.viewer = viewer;
      for (const send of everyStep()) expect(await press(send()), who).toEqual({ ok: false, message });
      await expect(setAsideAction("alpha"), who).rejects.toThrow(message);
      await expect(setAsideAction("alpha"), who).rejects.toBeInstanceOf(NotAllowedError);
    }

    await untouched(site);
    expect(await setUpOf(chair)).toMatchObject({ status: "in_progress", completedSteps: [], answers: {} });
    expect(await setUpOf(helper)).toMatchObject({ status: "in_progress", completedSteps: [] });
    expect(await setUpOf(bravo.chair)).toMatchObject({ status: "in_progress", completedSteps: [] });
    await untouched(bravo.site);
    expect(await record("onboarding.set_aside")).toEqual([]);
    expect(await record("onboarding.completed")).toEqual([]);
  });

  it("refuse the chair too while the switch is off for their site, and on the platform's own site", async () => {
    const { site, chair, viewer } = await world("alpha");
    await switchOn(site.id, "onboarding", false);
    browser.viewer = viewer;
    for (const send of everyStep()) expect(await press(send())).toEqual({ ok: false, message: REFUSED });
    await expect(setAsideAction("alpha")).rejects.toThrow(REFUSED);
    await untouched(site);
    expect(await setUpOf(chair)).toMatchObject({ status: "in_progress", completedSteps: [] });

    // The platform's own site has no chair to set up, whatever rows it holds.
    const made = await makeSite("main");
    const [main] = await platformDb().update(schema.sites).set({ kind: "main" }).where(eq(schema.sites.id, made.id)).returning();
    const someone = await makeMember(main.id, "chair", "someone@platform.test");
    await startSetUp(main, someone);
    browser.viewer = viewerOf(main, someone);
    expect(await press(saveAboutAction("main", IDLE, about()))).toEqual({ ok: false, message: REFUSED });
    expect(await press(finishAction("main", IDLE, form({ intent: "finish" })))).toEqual({ ok: false, message: REFUSED });
    await expect(setAsideAction("main")).rejects.toThrow(REFUSED);
    expect(await setUpOf(someone)).toMatchObject({ status: "in_progress", completedSteps: [] });
    expect(await platformDb().select().from(schema.chairProfiles)).toEqual([]);
  });

  it("About you needs both names, and saves the profile Profile & integrations shows", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;

    expect(await press(saveAboutAction("alpha", IDLE, about({ firstName: "  ", lastName: "" })))).toEqual({
      ok: false,
      message: NOT_SAVED,
      errors: { firstName: "Enter your first name.", lastName: "Enter your last name." },
    });
    expect(await press(saveAboutAction("alpha", IDLE, about({ lastName: "" })))).toEqual({ ok: false, message: NOT_SAVED, errors: { lastName: "Enter your last name." } });
    expect(await press(saveAboutAction("alpha", IDLE, about({ firstName: "" })))).toEqual({ ok: false, message: NOT_SAVED, errors: { firstName: "Enter your first name." } });
    // The other fields are checked as Profile & integrations checks them.
    expect(await press(saveAboutAction("alpha", IDLE, about({ publicEmail: "not an email", bookingUrl: "nonsense" })))).toMatchObject({
      ok: false,
      message: NOT_SAVED,
      errors: { publicEmail: "Enter an email address, such as you@example.com.", bookingUrl: "Enter the full link, such as https://example.com/you." },
    });
    expect(await platformDb().select().from(schema.chairProfiles)).toEqual([]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);

    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("groups") });
    expect(await loadProfile(site.id, chair.member.id)).toEqual({
      memberId: chair.member.id,
      firstName: "Ann",
      lastName: "Lee",
      title: "Vistage Chair",
      company: "Lee Advisory",
      phone: "(404) 555-0100",
      publicEmail: "ann@lee.example",
      cityState: "Atlanta, GA",
      linkedinUrl: "https://linkedin.com/in/annlee",
      bookingUrl: "https://cal.example/ann",
      shortBio: "Twenty years leading manufacturers.",
      photoUrl: null,
    });
    expect((await setUpOf(chair)).completedSteps).toEqual(["about"]);
    expect(await record("profile.saved")).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id, targetId: chair.member.id }]);
    expect(await profileHasName(site.id, chair.member.id)).toBe(true);
  });

  it("About you takes a photo, and says so when the file is not a picture", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;
    const withPhoto = (file: File) => {
      const sent = about();
      sent.set("photo", file);
      return sent;
    };

    const fake = new File([Buffer.from("<script>alert(1)</script>")], "me.png", { type: "image/png" });
    const refused = await press(saveAboutAction("alpha", IDLE, withPhoto(fake)));
    expect(refused).toMatchObject({ ok: false, message: "Nothing was saved yet. Check the photo." });
    expect((refused as StepState).errors?.photo).toMatch(/does not look like/);
    expect(await platformDb().select().from(schema.chairProfiles)).toEqual([]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);

    const png = new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])], "me.png", { type: "image/png" });
    expect(await press(saveAboutAction("alpha", IDLE, withPhoto(png)))).toEqual({ to: step("groups") });
    const [file] = await platformDb().select().from(schema.files);
    expect(file).toMatchObject({ siteId: site.id, purpose: "profile_photo", contentType: "image/png" });
    expect((await loadProfile(site.id, chair.member.id)).photoUrl).toBe(`/files/${file.id}/me.png`);
  });

  it("save a co-chair's own answers, whatever the form says about whose they are", async () => {
    const { site, chair } = await world();
    const coChair = await makeMember(site.id, "co_chair", "co@alpha.test");
    await startSetUp(site, coChair);
    await named(site, chair, "Ann", "Lee");
    browser.viewer = viewerOf(site, coChair);

    expect(await press(saveAboutAction("alpha", IDLE, about({ firstName: "Cora", lastName: "Chen", memberId: chair.member.id })))).toEqual({ to: step("groups") });
    expect(await loadProfile(site.id, coChair.member.id)).toMatchObject({ firstName: "Cora", lastName: "Chen" });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "Ann", lastName: "Lee", title: "" });
    expect(await press(saveGroupsAction("alpha", IDLE, data({ memberId: chair.member.id, groups: [group("Cora's Key Group", { programId: "ke" })] })))).toEqual({ to: step("logistics") });
    expect((await loadChairGroups(site.id, coChair.member.id)).map((made) => made.internalName)).toEqual(["Cora's Key Group"]);
    // A new group is the site's, led by every chair: the chair leads it too, though nothing of theirs was saved.
    expect((await loadChairGroups(site.id, chair.member.id)).map((made) => made.chairMemberIds.sort())).toEqual([[chair.member.id, coChair.member.id].sort()]);

    expect((await setUpOf(coChair)).completedSteps).toEqual(["about", "groups"]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);
  });

  it("work for the super admin viewing as the chair, as that chair", async () => {
    const { site, chair, viewer } = await world();
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    // "View as" is full use: the guards see the chair, with a note of who is really there.
    browser.viewer = { ...viewer, impersonatedBy: { userId: owner.id, email: owner.email, name: "Owner" } };

    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("groups") });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({ firstName: "Ann", lastName: "Lee" });
    expect((await setUpOf(chair)).completedSteps).toEqual(["about"]);
    expect(await record("profile.saved")).toMatchObject([{ actorUserId: chair.user.id }]);
  });

  it("Your groups needs a group, or the step skipped", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;

    expect(await press(saveGroupsAction("alpha", IDLE, data({ groups: [] })))).toEqual({
      ok: false,
      message: "Add at least one group, or choose Skip this step.",
      errors: { groups: "Add at least one group." },
    });
    expect(await press(saveGroupsAction("alpha", IDLE, data({ groups: [group("Atlanta CEO Peer Group"), group("Mystery", { programId: null })] })))).toEqual({
      ok: false,
      message: "Nothing was saved yet. Check the groups marked below.",
      errors: { "groups.1": "Choose a type for Mystery." },
    });
    // A form that was tampered with, or lost on the way, saves nothing.
    expect(await press(saveGroupsAction("alpha", IDLE, form({ data: "not json" })))).toMatchObject({ ok: false, message: NOT_SAVED });
    expect(await press(saveGroupsAction("alpha", IDLE, new FormData()))).toMatchObject({ ok: false, message: NOT_SAVED });
    expect(await loadChairGroups(site.id, chair.member.id)).toEqual([]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);

    expect(
      await press(saveGroupsAction("alpha", IDLE, data({ groups: [group("Atlanta CEO Peer Group"), group("Founders Forum", { programId: null, customType: "Founders" })] }))),
    ).toEqual({ to: step("logistics") });
    expect((await loadChairGroups(site.id, chair.member.id)).map((made) => [made.internalName, made.type])).toEqual([
      ["Atlanta CEO Peer Group", "Chief Executive"],
      ["Founders Forum", "Founders"],
    ]);
    expect((await setUpOf(chair)).completedSteps).toEqual(["groups"]);
  });

  it("When and where you meet refuses an end time before the start, and saves nothing of it", async () => {
    const { site, chair, viewer, saveGroups } = await world();
    browser.viewer = viewer;
    const [ceos] = await saveGroups([group("Atlanta CEO Peer Group")]);
    const date = day(21);
    const sent = (changes: Record<string, unknown> = {}) => data(logisticsSent({ timeZone: "America/Chicago", meetings: [dated(ceos.id, date)], ...changes }));

    expect(await press(saveLogisticsAction("alpha", IDLE, sent({ startTime: "16:00", endTime: "08:00" })))).toEqual({
      ok: false,
      message: NOT_SAVED,
      errors: { endTime: "The end time must be after the start time." },
    });
    expect(await press(saveLogisticsAction("alpha", IDLE, sent({ timeZone: "Atlantis/Lost_City" })))).toEqual({ ok: false, message: NOT_SAVED, errors: { timeZone: "Choose a time zone." } });
    expect(await press(saveLogisticsAction("alpha", IDLE, sent({ meetings: [dated(ceos.id, "2026-02-31")] })))).toEqual({
      ok: false,
      message: NOT_SAVED,
      errors: { "meetings.0.date": "Choose a date." },
    });
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/New_York");
    expect(await listMeetings(site.id)).toEqual([]);
    expect(await setUpOf(chair)).toMatchObject({ completedSteps: [], answers: {} });

    expect(await press(saveLogisticsAction("alpha", IDLE, sent()))).toEqual({ to: step("website") });
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/Chicago");
    expect((await listMeetings(site.id)).map((page) => [page.type, page.date, page.status])).toEqual([["Chief Executive", date, "draft"]]);
    expect((await setUpOf(chair)).completedSteps).toEqual(["logistics"]);
    expect((await loadOnboardingState(site.id, chair.member.id))!.answers.usual).toEqual(USUAL);
  });

  it("When and where you meet says which line it could not use, and does not tick the step", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;
    expect(await press(saveLogisticsAction("alpha", IDLE, data(logisticsSent({ meetings: [dated("first", day(21), "zz")] }))))).toEqual({
      ok: false,
      message: "Your usual meeting was saved. Check the dates marked below.",
      // Named by the line itself, so the message stays with it however the list has changed since.
      errors: { "meetings.first.programId": "Choose a meeting type." },
    });
    expect(await listMeetings(site.id)).toEqual([]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);
    expect((await loadOnboardingState(site.id, chair.member.id))!.answers.usual).toEqual(USUAL);
  });

  it("refuse the groups step while Chair page is off, and the meetings step while Group meeting pages is off", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;
    const [, sendGroups, sendLogistics] = everyStep();

    await switchOn(site.id, "chair_page", false);
    expect(await press(sendGroups())).toEqual({ ok: false, message: REFUSED });
    expect(await platformDb().select().from(schema.groups)).toEqual([]);
    // The steps that are left follow one another.
    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("logistics") });

    await switchOn(site.id, "meetings", false);
    expect(await press(sendLogistics())).toEqual({ ok: false, message: REFUSED });
    expect(await platformDb().select().from(schema.meetingPages)).toEqual([]);
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/New_York");
    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("website") });

    // With Chair page off, "Your website" saves the front page alone and asks for nothing else.
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent({ chairPageMode: "vistage", vistageUrl: "" }))))).toEqual({ to: step("review") });
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect((await loadFrontPage(site.id)).draft.template).toBe("modern");
    expect((await setUpOf(chair)).completedSteps).toEqual(["about", "website"]);

    // Back on, the step works again.
    await switchOn(site.id, "chair_page", true);
    expect(await press(sendGroups())).toEqual({ to: step("website") });
  });

  it("Your website saves the draft and the chair page, and goes on to the last step", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;

    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent({ template: "neon" }))))).toMatchObject({ ok: false, message: NOT_SAVED, errors: { template: expect.any(String) } });
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent({ vistageUrl: "not a link" }))))).toEqual({
      ok: false,
      message: NOT_SAVED,
      errors: { vistageUrl: "Enter the full link, such as https://www.vistage.com/chairs/you." },
    });
    // Nothing the screen sent was readable so far, so nothing has been kept.
    expect((await loadFrontPage(site.id)).hasChanges).toBe(false);
    // No name yet, so no page of their own; no link, so no Vistage page either. The design is kept each time; the step is not ticked.
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent())))).toEqual({
      ok: false,
      message: "Your design and footer were saved. Your chair page needs your name: add it on About you, then save this step again.",
      errors: { chairPageMode: "Add your name on About you first: it is the heading of your chair page." },
    });
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent({ chairPageMode: "vistage" }))))).toEqual({
      ok: false,
      message: "Your design and footer were saved. Check the field marked below.",
      errors: { vistageUrl: "Enter the link to your page on vistage.com, or choose a page on your own site." },
    });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, draft: { template: "modern" }, published: { template: "classic" } });
    expect(await platformDb().select().from(schema.chairPages)).toEqual([]);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);

    await named(site, chair, "Ann", "Lee");
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent({ template: "midnight" }))))).toEqual({ to: step("review") });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, draft: { template: "midnight", footer: { businessLine: "Alpha CEO Group LLC" } }, published: { template: "classic" } });
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ name: "Ann Lee" });
    expect((await setUpOf(chair)).completedSteps).toEqual(["website"]);
  });

  it("Finish needs the chair's name, and says which part is missing", async () => {
    const { site, chair, viewer, saveWebsite } = await world();
    browser.viewer = viewer;
    await saveWebsite({ template: "modern" }, false);

    for (const intent of ["publish", "finish"]) {
      expect(await press(finishAction("alpha", IDLE, form({ intent })))).toMatchObject({
        ok: false,
        message: "Not finished yet. Open About you, check your first name and your last name, and save that step.",
      });
    }
    await named(site, chair, "Ann", "");
    expect(await press(finishAction("alpha", IDLE, form({ intent: "publish" })))).toMatchObject({
      ok: false,
      message: "Not finished yet. Open About you, check your last name, and save that step.",
    });
    // The name on their account is not the name on their profile.
    await platformDb().update(schema.users).set({ firstName: "Ann", lastName: "Lee" }).where(eq(schema.users.id, chair.user.id));
    expect(await press(finishAction("alpha", IDLE, form({ intent: "publish" })))).toMatchObject({ ok: false });

    expect((await setUpOf(chair)).status).toBe("in_progress");
    expect((await loadFrontPage(site.id)).hasChanges).toBe(true);
    expect(await record("onboarding.completed")).toEqual([]);

    await named(site, chair, "Ann", "Lee");
    expect(await press(finishAction("alpha", IDLE, await publishing(site, viewer)))).toEqual({ to: step(null) });
    expect((await setUpOf(chair)).status).toBe("completed");
  });

  it("Finish publishes on Publish and finish, and not on Finish without publishing", async () => {
    /** A named chair with a template waiting in the draft and a drafted meeting page. */
    async function office(slug: string) {
      const made = await world(slug);
      await named(made.site, made.chair, "Ann", "Lee");
      const [ceos] = await made.saveGroups([group("CEO Peer Group")]);
      await made.saveLogistics({ meetings: [dated(ceos.id, day(21))] });
      await made.saveWebsite({ template: "modern" });
      return made;
    }
    const alpha = await office("alpha");
    const bravo = await office("bravo");

    browser.viewer = alpha.viewer;
    expect(await press(finishAction("alpha", IDLE, form({ intent: "finish" })))).toEqual({ to: step(null) });
    expect(await loadFrontPage(alpha.site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" } });
    expect((await listMeetings(alpha.site.id)).map((page) => page.status)).toEqual(["draft"]);
    expect(await setUpOf(alpha.chair)).toMatchObject({ status: "completed", completedSteps: ["review"] });

    browser.viewer = bravo.viewer;
    expect(await press(finishAction("bravo", IDLE, await publishing(bravo.site, bravo.viewer)))).toEqual({ to: step(null, "bravo") });
    expect(await loadFrontPage(bravo.site.id)).toMatchObject({ hasChanges: false, published: { template: "modern" } });
    expect((await listMeetings(bravo.site.id)).map((page) => page.status)).toEqual(["published"]);
    expect(await setUpOf(bravo.chair)).toMatchObject({ status: "completed", completedSteps: ["review"] });

    expect((await record("onboarding.completed")).map((line) => [line.siteId, line.metadata])).toEqual([
      [alpha.site.id, { published: false, frontPage: false, meetings: 0 }],
      [bravo.site.id, { published: true, frontPage: true, meetings: 1 }],
    ]);
    // Each chair's finishing touched only their own site.
    expect(await record("front_page.published")).toMatchObject([{ siteId: bravo.site.id }]);
  });

  it("Finish publishes only on the button that says so: a form with no such word finishes and leaves the drafts", async () => {
    const { site, chair, viewer, saveGroups, saveLogistics, saveWebsite } = await world();
    await named(site, chair, "Ann", "Lee");
    const [ceos] = await saveGroups([group("CEO Peer Group")]);
    await saveLogistics({ meetings: [dated(ceos.id, day(21))] });
    await saveWebsite({ template: "modern" });
    browser.viewer = viewer;

    expect(await press(finishAction("alpha", IDLE, form({})))).toEqual({ to: step(null) });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" } });
    expect((await listMeetings(site.id)).map((page) => page.status)).toEqual(["draft"]);
    expect((await record("onboarding.completed")).map((line) => line.metadata)).toEqual([{ published: false, frontPage: false, meetings: 0 }]);
  });

  it("a step sent with nothing readable in it is refused field by field, and saves nothing", async () => {
    const { site, chair, viewer } = await world();
    browser.viewer = viewer;
    const unreadable = new FormData();
    unreadable.set("data", "not json");

    expect(await press(saveWebsiteAction("alpha", IDLE, unreadable))).toMatchObject({ ok: false, message: NOT_SAVED, errors: { template: expect.any(String) } });
    expect(await press(saveLogisticsAction("alpha", IDLE, new FormData()))).toMatchObject({ ok: false, message: NOT_SAVED, errors: { timeZone: expect.any(String) } });
    expect(await press(saveGroupsAction("alpha", IDLE, unreadable))).toMatchObject({ ok: false, message: NOT_SAVED, errors: { groups: expect.any(String) } });
    expect((await loadFrontPage(site.id)).hasChanges).toBe(false);
    expect((await setUpOf(chair)).completedSteps).toEqual([]);
  });

  it("Finish later puts the set-up aside and sends the chair to their usual first screen", async () => {
    const { site, chair, viewer, context } = await world();
    browser.viewer = viewer;

    expect(await finishLater()).toBe("/dashboard");
    expect((await setUpOf(chair)).status).toBe("skipped");
    expect(await record("onboarding.set_aside")).toMatchObject([{ siteId: site.id, actorUserId: chair.user.id, targetId: chair.member.id }]);
    // "/dashboard" no longer leads back here, and the link stays in the menu.
    expect(await landingPath(await context())).toBe("/dashboard/alpha/profile");
    expect(await onboardingStanding(await context())).toEqual({ open: true, sendThere: false });

    // Pressed again it changes nothing, and the steps are still theirs to save.
    expect(await finishLater()).toBe("/dashboard");
    expect(await record("onboarding.set_aside")).toHaveLength(1);
    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("groups") });
    expect(await setUpOf(chair)).toMatchObject({ status: "skipped", completedSteps: ["about"] });
  });

  it("walk a chair from About you to a published site, one step after another", async () => {
    const { site, chair, viewer, context } = await world();
    browser.viewer = viewer;
    const date = day(21);

    expect(await press(saveAboutAction("alpha", IDLE, about()))).toEqual({ to: step("groups") });
    expect(await press(saveGroupsAction("alpha", IDLE, data({ groups: [group("Atlanta CEO Peer Group")] })))).toEqual({ to: step("logistics") });
    const [ceos] = await loadChairGroups(site.id, chair.member.id);
    expect(await press(saveLogisticsAction("alpha", IDLE, data(logisticsSent({ timeZone: "America/Chicago", meetings: [dated(ceos.id, date)] }))))).toEqual({ to: step("website") });
    expect(await press(saveWebsiteAction("alpha", IDLE, data(websiteSent())))).toEqual({ to: step("review") });
    expect((await setUpOf(chair)).completedSteps).toEqual(["about", "groups", "logistics", "website"]);

    // Until the last step, visitors see the site as it was. Only the chair page is live, as it is from its own screen.
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: true, published: { template: "classic" } });
    expect((await listMeetings(site.id)).map((page) => page.status)).toEqual(["draft"]);
    expect(await landingPath(await context())).toBe(GET_STARTED);

    expect(await press(finishAction("alpha", IDLE, await publishing(site, viewer)))).toEqual({ to: step(null) });
    expect(await setUpOf(chair)).toMatchObject({ status: "completed", completedSteps: ALL_STEPS });
    expect(await loadFrontPage(site.id)).toMatchObject({ hasChanges: false, published: { template: "modern" } });
    expect((await listMeetings(site.id)).map((page) => [page.type, page.date, page.status])).toEqual([["Chief Executive", date, "published"]]);
    // Visitors read the group's public name.
    expect(await loadPublicChairPage(site.id, "ann-lee")).toMatchObject({ name: "Ann Lee", groups: [{ title: "Atlanta CEO Peer Group" }] });
    expect((await findSiteBySlug("alpha"))!.timeZone).toBe("America/Chicago");
    expect(await landingPath(await context())).toBe("/dashboard/alpha/front-page");
    expect(await onboardingStanding(await context())).toEqual({ open: false, sendThere: false });
  });
});
