import "server-only";
import { groupDashboardName } from "@/features/groups/rules";
import { and, eq } from "drizzle-orm";
import { freePageName, suggestPageName, type ChairPageInput, type Mode } from "@/features/chair-page/rules";
import {
  ChairPageError,
  loadChairGroups,
  loadChairPageSetup,
  loadPrograms as loadGroupTypes,
  saveChairGroups,
  saveChairPage,
  type GroupView,
  type ProgramOption,
} from "@/features/chair-page/store";
import { changeFrontPage, publish as publishFrontPage, type Editor } from "@/features/front-page/edit";
import { originMaker, publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPage } from "@/features/front-page/store";
import { sameSettings, type Template } from "@/features/front-page/settings";
import { meetingPath, publishProblems, readDoc, startingDoc, suggestSlug, type MeetingDoc, type Program } from "@/features/meetings/rules";
import { loadMeeting, loadPrograms as loadMeetingTypes, MeetingError, publishMeeting, saveMeeting, setTimeZone, takenPageNames } from "@/features/meetings/store";
import { loadChairs, loadProfile, type ProfileView } from "@/features/settings/queries";
import { formatDay, todayIn } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { isChairRole } from "@/server/auth/permissions";
import { schema, siteDb } from "@/server/db/client";
import type { OnboardingStatus } from "@/server/db/schema";
import { freeAddressFor } from "@/server/free-pages";
import { isMainSite, primaryAddress } from "@/server/tenancy/sites";
import {
  FIRST_MEETING,
  readAnswers,
  stepsFor,
  usualFrom,
  venueLine,
  type LogisticsInput,
  type MadeMeeting,
  type OnboardingAnswers,
  type SetupFacts,
  type StepKey,
  type UsualMeeting,
  type WebsiteInput,
} from "./rules";

/**
 * Get started: one chair's place in their first set-up, and what each
 * step saves.
 *
 * Every step writes through the store function its own screen uses
 * (`saveProfile`, `saveChairGroups`, `saveMeeting`, `changeFrontPage`,
 * `saveChairPage`), so a chair's name, groups, meetings and template are
 * kept once, where the rest of the product reads them. This file keeps
 * only the chair's progress.
 */

export class OnboardingError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "OnboardingError";
    this.errors = errors;
  }
}

export type OnboardingState = {
  status: OnboardingStatus;
  completedSteps: string[];
  answers: OnboardingAnswers;
};

/**
 * Whose set-up this is, and which steps they are shown. Null for anyone
 * Get started is not for: the platform's own site (it has no chair), a
 * site with the switch off, an assistant, and the super admin visiting a
 * site they are not a chair of. The super admin sees a chair's set-up
 * through View as, as that chair.
 */
export function onboardingAccess(context: SiteContext): { memberId: string; steps: StepKey[] } | null {
  if (isMainSite(context.site) || !context.features.isOn("onboarding")) return null;
  const membership = context.viewer.memberships.find((m) => m.siteId === context.site.id && isChairRole(m.role));
  if (!membership) return null;
  return {
    memberId: membership.memberId,
    steps: stepsFor({ chairPage: context.can("chair_page.edit"), meetings: context.can("meetings.edit"), frontPage: context.can("front_page.edit") }),
  };
}

/** The chair's own row, or null when their invitation never asked for a guided set-up. */
export async function loadOnboardingState(siteId: string, memberId: string): Promise<OnboardingState | null> {
  const rows = await siteDb(siteId, (tx) =>
    tx.select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, memberId)).limit(1),
  );
  const row = rows[0];
  return row ? { status: row.status, completedSteps: row.completedSteps, answers: readAnswers(row.answers) } : null;
}

/**
 * What the sidebar and the landing rule need to know: whether this person
 * has a set-up still open, and whether they are sent to it after sign-in.
 */
export async function onboardingStanding(context: SiteContext): Promise<{ open: boolean; sendThere: boolean }> {
  const access = onboardingAccess(context);
  if (!access) return { open: false, sendThere: false };
  const state = await loadOnboardingState(context.site.id, access.memberId);
  if (!state) return { open: false, sendThere: false };
  return { open: state.status !== "completed", sendThere: state.status === "in_progress" };
}

/* ------------------------------------------------------------------ what the screen shows */

/** One line of "Your next meeting": a group, or the single line a chair with no group yet is given. */
export type MeetingRow = {
  /** The group's id, or "first". */
  ref: string;
  /** The group's name, or empty for "first". */
  group: string;
  /** The group's type as shown: "Chief Executive", or what the chair typed. */
  type: string;
  /** The meeting type its page is made for. Chosen on the screen for "first". */
  programId: string;
  /** The date on the page Get started made for this line, or empty. */
  date: string;
  /**
   * The page Get started made for this line, while its meeting is still to
   * come. Once it is published it is moved on Group meeting pages, not
   * here: `liveDate` is the date visitors see.
   */
  page: { id: string; status: "draft" | "published"; slug: string; liveDate: string } | null;
  /** A page of this type already coming up that was made elsewhere: nothing to add here. */
  elsewhere: { id: string; date: string; status: "draft" | "published" } | null;
};

/**
 * What is waiting in the front page's draft. "yours": only the design and
 * footer this step sets. "others": changes made on Front page as well,
 * which may be somebody's unfinished work. "none": nothing.
 */
export type FrontPageWaiting = "none" | "yours" | "others";

export type WebsiteView = {
  template: Template;
  businessLine: string;
  address: string;
  /** What publishing the front page would make live. */
  waiting: FrontPageWaiting;
  /** Which of the two things this step sets differ from what visitors see. */
  changed: { design: boolean; footer: boolean };
  /** Null when Chair page is switched off. */
  chairPage: { mode: Mode; vistageUrl: string; saved: boolean; slug: string } | null;
};

export type OnboardingView = {
  status: OnboardingStatus;
  steps: StepKey[];
  completedSteps: StepKey[];
  facts: SetupFacts;
  /** The site's address, as visitors type it. */
  address: string;
  origin: string;
  /** A free account has one page, on the main domain: where it is, or what it still needs. Null for a full account. */
  freePage: { url: string; shown: string } | { missing: string } | null;
  /** The chair's profile. A name not saved yet starts from the one they signed up with. */
  profile: ProfileView;
  groups: GroupView[];
  groupTypes: ProgramOption[];
  /** Every meeting type, for a chair with no group yet. */
  meetingTypes: { id: string; short: string }[];
  timeZone: string;
  usual: UsualMeeting;
  meetingRows: MeetingRow[];
  /** The meeting pages Get started made that are still drafts and still to come, whichever line they were made on. */
  madeDrafts: string[];
  website: WebsiteView;
};

/** `date` is the draft's, the one the chair is working on; `liveDate` is the published copy's, or empty. */
type PageRow = { id: string; programId: string; status: "draft" | "published"; slug: string; date: string; liveDate: string };

async function meetingPagesOf(siteId: string): Promise<PageRow[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({
        id: schema.meetingPages.id,
        programId: schema.meetingPages.programId,
        status: schema.meetingPages.status,
        slug: schema.meetingPages.slug,
        draft: schema.meetingPages.draft,
        published: schema.meetingPages.published,
      })
      .from(schema.meetingPages),
  );
  return rows.map((row) => ({
    id: row.id,
    programId: row.programId,
    status: row.status,
    slug: row.slug,
    date: readDoc(row.draft).date,
    liveDate: row.status === "published" && row.published ? readDoc(row.published).date : "",
  }));
}

/** "Custom event": the meeting type of a group whose type the chair typed. */
const CUSTOM = "custom";

/** The meeting type a group's page is made for: its program, or "Custom event" for a type the chair typed. */
const programOf = (group: Pick<GroupView, "programId">) => group.programId ?? CUSTOM;

/** A meeting still to come, or one with no date yet. One whose day has passed is no longer anybody's next meeting. */
const stillToCome = (page: Pick<PageRow, "date">, today: string) => !page.date || page.date >= today;

/**
 * The page each line follows: the one its own date made, while that page
 * still exists and its meeting is still to come. Once the day has passed
 * the line is free again, and the next date makes a new page: a page
 * guests asked about is never moved to another meeting. A chair who gave
 * a date before listing any group made their page on the single "first"
 * line; once they have groups, the first group of that page's type with
 * no page of its own takes it over, so the page is still theirs to move
 * and to publish.
 */
function followedPages(lines: { ref: string; programId: string }[], made: Record<string, MadeMeeting>, pages: PageRow[], today: string): Map<string, PageRow> {
  const byId = new Map(pages.filter((page) => stillToCome(page, today)).map((page) => [page.id, page]));
  const followed = new Map<string, PageRow>();
  for (const line of lines) {
    const own = made[line.ref] ? byId.get(made[line.ref].pageId) : undefined;
    if (own) followed.set(line.ref, own);
  }
  const first = made[FIRST_MEETING] ? byId.get(made[FIRST_MEETING].pageId) : undefined;
  if (first && !followed.has(FIRST_MEETING)) {
    const heir = lines.find((line) => line.ref !== FIRST_MEETING && !followed.has(line.ref) && line.programId === first.programId);
    if (heir) followed.set(heir.ref, first);
  }
  return followed;
}

function buildMeetingRows(input: {
  groups: GroupView[];
  made: Record<string, MadeMeeting>;
  pages: PageRow[];
  today: string;
  firstProgramId: string;
  /** A meeting type's short name, for the single line once its page exists. */
  shortOf: (programId: string) => string;
}): MeetingRow[] {
  const { groups, made, pages, today } = input;
  const lines = groups.length
    ? groups.map((group) => ({ ref: group.id, group: groupDashboardName(group), type: group.type, programId: programOf(group) }))
    : [{ ref: FIRST_MEETING, group: "", type: "", programId: input.firstProgramId }];
  const followed = followedPages(lines, made, pages, today);
  return lines.map((line) => {
    const own = followed.get(line.ref) ?? null;
    // A page of the same type, still to come, that this line does not follow: another group's, a co-chair's, or one made on Group meeting pages.
    // The single line of a chair with no group chooses its own type, so it always asks. A type the chair
    // typed shares no pages: every "Custom event" is its own event, so such a group always asks too.
    const other =
      own || line.ref === FIRST_MEETING || line.programId === CUSTOM
        ? null
        : (pages.filter((page) => page.programId === line.programId && page.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null);
    // A line that follows its own page takes that page's type, whatever the group says today.
    const programId = own?.programId ?? line.programId;
    return {
      ...line,
      type: line.ref === FIRST_MEETING && own ? input.shortOf(programId) : line.type,
      programId,
      date: own?.date ?? "",
      page: own ? { id: own.id, status: own.status, slug: own.slug, liveDate: own.liveDate } : null,
      elsewhere: other ? { id: other.id, date: other.date, status: other.status } : null,
    };
  });
}

/** The name on the person's own account, as they gave it when they set their password: each part as they typed it. */
async function accountName(siteId: string, memberId: string): Promise<{ firstName: string; lastName: string }> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ firstName: schema.users.firstName, lastName: schema.users.lastName })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .where(eq(schema.siteMembers.id, memberId))
      .limit(1),
  );
  return { firstName: rows[0]?.firstName?.trim() ?? "", lastName: rows[0]?.lastName?.trim() ?? "" };
}

/** Everything the Get started screen shows, or null when it is not for this person. */
export async function loadOnboarding(context: SiteContext): Promise<OnboardingView | null> {
  const access = onboardingAccess(context);
  if (!access) return null;
  const { site } = context;
  const state = await loadOnboardingState(site.id, access.memberId);
  if (!state) return null;

  const chairPageOn = context.can("chair_page.edit");
  const meetingsOn = context.can("meetings.edit");
  const [profile, groups, groupTypes, meetingTypes, pages, frontPage, chairPage, address, origin] = await Promise.all([
    loadProfile(site.id, access.memberId),
    // A chair's groups are read whatever the Chair page switch says: their meetings are asked for by group.
    loadChairGroups(site.id, access.memberId),
    chairPageOn ? loadGroupTypes(site.id) : [],
    meetingsOn ? loadMeetingTypes(site.id) : [],
    meetingsOn ? meetingPagesOf(site.id) : [],
    loadFrontPage(site.id),
    chairPageOn ? loadChairPageSetup(site.id, access.memberId) : null,
    primaryAddress(site),
    publicOrigin(site),
  ]);
  const free = site.accountLevel === "free" ? await freeAddressFor(site.id) : null;
  const make = free && "path" in free ? await originMaker() : null;

  const draft = frontPage.draft;
  const today = todayIn(site.timeZone);
  const madeIds = new Set(Object.values(state.answers.meetings).map((made) => made.pageId));
  // Set aside the two things this set-up puts in the draft: is anything else waiting there?
  const onlyOurs = sameSettings({ ...draft, template: frontPage.published.template, footer: frontPage.published.footer }, frontPage.published);
  // The name a chair signed up with saves them typing it twice. It is only kept once they save the step.
  const known = profile.firstName || profile.lastName ? null : await accountName(site.id, access.memberId);
  return {
    status: state.status,
    steps: access.steps,
    completedSteps: access.steps.filter((step) => state.completedSteps.includes(step)),
    facts: { firstName: profile.firstName, lastName: profile.lastName, groupCount: groups.length },
    address,
    origin,
    freePage: free ? ("path" in free && make ? { url: `${make(free.host)}${free.path}`, shown: `${free.host}${free.path}` } : "missing" in free ? free : null) : null,
    profile: known ? { ...profile, firstName: known.firstName, lastName: known.lastName } : profile,
    groups,
    groupTypes,
    meetingTypes: meetingTypes.map((type) => ({ id: type.id, short: type.short })),
    timeZone: site.timeZone,
    usual: state.answers.usual,
    meetingRows: meetingsOn
      ? buildMeetingRows({
          groups,
          made: state.answers.meetings,
          pages,
          today,
          firstProgramId: meetingTypes[0]?.id ?? CUSTOM,
          shortOf: (programId) => meetingTypes.find((type) => type.id === programId)?.short ?? "",
        })
      : [],
    // A draft whose day has passed is nobody's next meeting: it is not offered for publishing.
    madeDrafts: meetingsOn ? pages.filter((page) => page.status === "draft" && madeIds.has(page.id) && stillToCome(page, today)).map((page) => page.id) : [],
    website: {
      template: draft.template,
      businessLine: draft.footer.businessLine,
      address: draft.footer.address,
      waiting: !frontPage.hasChanges ? "none" : onlyOurs ? "yours" : "others",
      changed: {
        design: draft.template !== frontPage.published.template,
        footer: draft.footer.businessLine !== frontPage.published.footer.businessLine || draft.footer.address !== frontPage.published.footer.address,
      },
      chairPage: chairPage ? { mode: chairPage.mode, vistageUrl: chairPage.vistageUrl, saved: chairPage.saved, slug: chairPage.slug } : null,
    },
  };
}

/* ------------------------------------------------------------------ the chair's progress */

/** Ticks a step off, or back on to the list of steps still to do. */
export async function markStep(input: { siteId: string; memberId: string; step: StepKey; done: boolean }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = (await tx.select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, input.memberId)).limit(1).for("update"))[0];
    if (!row) throw new OnboardingError("Your set-up could not be found.");
    const without = row.completedSteps.filter((step) => step !== input.step);
    await tx
      .update(schema.chairOnboarding)
      .set({ completedSteps: input.done ? [...without, input.step] : without, updatedAt: new Date() })
      .where(eq(schema.chairOnboarding.id, row.id));
  });
}

async function changeAnswers(siteId: string, memberId: string, change: (answers: OnboardingAnswers) => OnboardingAnswers): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const row = (await tx.select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, memberId)).limit(1).for("update"))[0];
    if (!row) throw new OnboardingError("Your set-up could not be found.");
    await tx
      .update(schema.chairOnboarding)
      .set({ answers: change(readAnswers(row.answers)), updatedAt: new Date() })
      .where(eq(schema.chairOnboarding.id, row.id));
  });
}

/** "Finish later": nothing sends the chair here again, and the link stays in the menu. */
export async function setAside(input: { siteId: string; memberId: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.chairOnboarding)
      .set({ status: "skipped", updatedAt: new Date() })
      .where(and(eq(schema.chairOnboarding.memberId, input.memberId), eq(schema.chairOnboarding.status, "in_progress")))
      .returning({ id: schema.chairOnboarding.id });
    if (updated.length === 0) return;
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "onboarding.set_aside", targetType: "member", targetId: input.memberId }, tx);
  });
}

/* ------------------------------------------------------------------ "Your groups" */

export async function saveGroupsStep(input: {
  siteId: string;
  memberId: string;
  groups: ChairPageInput["groups"];
  actorUserId: string;
  coChairsOn: boolean;
}): Promise<GroupView[]> {
  try {
    return await saveChairGroups(input);
  } catch (error) {
    if (error instanceof ChairPageError) throw new OnboardingError(error.message, error.errors);
    throw error;
  }
}

/* ------------------------------------------------------------------ "When and where you meet" */

/**
 * A page this set-up named before page names followed the group: the type
 * and the full date, "chief-executive-2026-03-12", or that with a number.
 */
function namedTheOldWay(slug: string, short: string, date: string): boolean {
  const old = suggestPageName(date ? `${short} ${date}` : short);
  return Boolean(old) && (slug === old || new RegExp(`^${old}-\\d+$`).test(slug));
}

/** A new meeting page for one date: the type's own wording, the usual times and place, every chair told. */
function draftFor(program: Program, chairIds: string[], date: string, usual: UsualMeeting, slug: string, group: GroupView | null): MeetingDoc {
  // The meeting belongs to the group it was asked for, and its requests go to that group's chairs.
  const leaders = group ? group.chairMemberIds.filter((memberId) => chairIds.includes(memberId)) : [];
  return {
    ...startingDoc(program, leaders.length > 0 ? leaders : chairIds, group?.id ?? ""),
    slug,
    date,
    startTime: usual.startTime,
    endTime: usual.endTime,
    // Kept on the page for when the chair switches Location on. It starts off, as every page does.
    where: venueLine(usual),
  };
}

/**
 * Saves the time zone and how the group usually meets, and gives each
 * next-meeting date a meeting page: a draft, made once and then followed,
 * so a changed date moves the same page. A date that already has a page
 * of that type makes nothing: that page stands. A page that is published
 * is moved on Group meeting pages, never from here. A draft this set-up
 * made that still holds the usual times and place takes the new ones when
 * they are corrected. Nothing is published here. Returns how many pages
 * were made.
 */
export async function saveLogisticsStep(input: {
  site: { id: string; timeZone: string };
  memberId: string;
  values: LogisticsInput;
  actorUserId: string;
}): Promise<{ made: number }> {
  const { site, memberId, values, actorUserId } = input;
  if (values.timeZone !== site.timeZone) await setTimeZone({ siteId: site.id, timeZone: values.timeZone, actorUserId });
  const usual = usualFrom(values);

  const [state, groups, types, chairs] = await Promise.all([
    loadOnboardingState(site.id, memberId),
    loadChairGroups(site.id, memberId),
    loadMeetingTypes(site.id),
    loadChairs(site.id),
  ]);
  if (!state) throw new OnboardingError("Your set-up could not be found.");
  const chairIds = chairs.map((chair) => chair.memberId);
  const typeOf = (id: string) => types.find((type) => type.id === id) ?? null;
  const errors: Record<string, string> = {};
  let created = 0;
  const today = todayIn(values.timeZone);

  // The pages this set-up made that still exist: one that was removed on Group meeting pages is forgotten.
  const before = await meetingPagesOf(site.id);
  const stillThere = new Set(before.map((page) => page.id));
  const made: Record<string, MadeMeeting> = Object.fromEntries(Object.entries(state.answers.meetings).filter(([, entry]) => stillThere.has(entry.pageId)));
  const lines = groups.length ? groups.map((group) => ({ ref: group.id, programId: programOf(group) })) : [{ ref: FIRST_MEETING, programId: "" }];
  const following = followedPages(lines, made, before, today);

  try {
    // A corrected time or place reaches the drafts that still hold the old one. A page the chair has since
    // given times or a place of its own, and a page visitors can already see, are left as they are.
    const was = state.answers.usual;
    if (was.startTime !== usual.startTime || was.endTime !== usual.endTime || venueLine(was) !== venueLine(usual)) {
      for (const page of before) {
        if (page.status !== "draft" || !stillToCome(page, today) || !Object.values(made).some((entry) => entry.pageId === page.id)) continue;
        const drafted = await loadMeeting(site.id, page.id);
        if (!drafted || drafted.draft.startTime !== was.startTime || drafted.draft.endTime !== was.endTime || drafted.draft.where !== venueLine(was)) continue;
        await saveMeeting({
          siteId: site.id,
          id: page.id,
          values: { ...drafted.draft, startTime: usual.startTime, endTime: usual.endTime, where: venueLine(usual) },
          actorUserId,
        });
      }
    }

    for (const row of values.meetings) {
      if (!row.date) continue;
      const group = groups.find((candidate) => candidate.id === row.ref);
      // A line names one of this chair's own groups, or is the one line a chair with no group is given.
      if (!group && !(row.ref === FIRST_MEETING && groups.length === 0)) continue;
      const followed = following.get(row.ref) ?? null;
      // A page visitors can already see is moved on its own screen, where the change is published.
      if (followed?.status === "published") continue;
      // A page made on the single line, now followed by the chair's first group of its type, is kept under that group.
      if (followed && made[row.ref]?.pageId !== followed.id) {
        if (made[FIRST_MEETING]?.pageId === followed.id) delete made[FIRST_MEETING];
        made[row.ref] = { pageId: followed.id, date: followed.date };
      }
      if (followed?.date === row.date) continue;
      // A next meeting is still to come.
      if (row.date < today) {
        errors[`meetings.${row.ref}.date`] = "Choose a date from today on.";
        continue;
      }
      try {
        if (followed) {
          const drafted = await loadMeeting(site.id, followed.id);
          if (!drafted) continue;
          // A page nobody can see yet keeps a page name that says its group and its month. A name the chair chose is left alone.
          const type = typeOf(drafted.draft.programId);
          const follows = Boolean(type) && (!drafted.draft.slugTyped || namedTheOldWay(drafted.draft.slug, type?.short ?? "", drafted.draft.date));
          const slug =
            type && follows ? freePageName(suggestSlug(type, row.date, group?.publicName), new Set(await takenPageNames(site.id, followed.id))) : drafted.draft.slug;
          await saveMeeting({ siteId: site.id, id: followed.id, values: { ...drafted.draft, date: row.date, slug }, actorUserId });
          made[row.ref] = { pageId: followed.id, date: row.date };
          continue;
        }
        const program = typeOf(group ? programOf(group) : row.programId);
        if (!program) {
          errors[`meetings.${row.ref}.programId`] = "Choose a meeting type.";
          continue;
        }
        // Somebody already made this meeting's page: it is theirs to publish. A "Custom event" is nobody's but its own group's.
        if (program.id !== CUSTOM && (await meetingPagesOf(site.id)).some((page) => page.programId === program.id && page.date === row.date)) continue;
        // The page's address follows the group's public name, never its Vistage name or number.
        const slug = freePageName(suggestSlug(program, row.date, group?.publicName), new Set(await takenPageNames(site.id, null)));
        const pageId = await saveMeeting({ siteId: site.id, id: null, values: draftFor(program, chairIds, row.date, usual, slug, group && group.programId === program.id ? group : null), actorUserId });
        made[row.ref] = { pageId, date: row.date };
        created += 1;
      } catch (error) {
        if (!(error instanceof MeetingError)) throw error;
        errors[`meetings.${row.ref}.date`] = Object.values(error.errors)[0] ?? error.message;
      }
    }
  } finally {
    // Whatever happened, the pages made so far are remembered: a page this set-up made is never left to look like somebody else's.
    await changeAnswers(site.id, memberId, (answers) => ({ ...answers, usual, meetings: made }));
  }

  if (Object.keys(errors).length > 0) {
    throw new OnboardingError("Your usual meeting was saved. Check the dates marked below.", errors);
  }
  return { made: created };
}

/* ------------------------------------------------------------------ "Your website" */

/**
 * Saves the template and footer into the front page's draft, and then,
 * while Chair page is on, where the chair's page lives. The draft reaches
 * visitors on Publish; the chair page, like its own screen's Save, is
 * live at once.
 */
export async function saveWebsiteStep(input: {
  editor: Editor;
  memberId: string;
  values: WebsiteInput;
  /** Chair page is on for the site and this person may edit it. */
  chairPage: boolean;
}): Promise<void> {
  const { editor, memberId, values } = input;
  // The front page's part first: a chair page that cannot be made yet must not lose the design chosen with it.
  await changeFrontPage(editor, { kind: "template", value: values.template });
  await changeFrontPage(editor, { kind: "footer", businessLine: values.businessLine, address: values.address });
  if (input.chairPage) {
    const setup = await loadChairPageSetup(editor.siteId, memberId);
    if (!setup) throw new OnboardingError("That chair is not part of this site.");
    if (values.chairPageMode === "vistage" && !values.vistageUrl) {
      throw new OnboardingError("Your design and footer were saved. Check the field marked below.", {
        vistageUrl: "Enter the link to your page on vistage.com, or choose a page on your own site.",
      });
    }
    if (values.chairPageMode === "own" && !setup.name) {
      throw new OnboardingError("Your design and footer were saved. Your chair page needs your name: add it on About you, then save this step again.", {
        chairPageMode: "Add your name on About you first: it is the heading of your chair page.",
      });
    }
    try {
      await saveChairPage({
        siteId: editor.siteId,
        actorUserId: editor.userId,
        coChairsOn: editor.coChairsOn,
        values: {
          memberId,
          mode: values.chairPageMode,
          // The box starts from the link already given, so an empty box is the chair taking it away.
          vistageUrl: values.vistageUrl,
          name: setup.name,
          cityState: setup.cityState,
          tagline: setup.tagline,
          story: setup.story,
          approach: setup.approach,
          experience: setup.experience,
          groups: setup.groups.map((group) => ({
            id: group.id,
            internalName: group.internalName,
            publicName: group.publicName,
            city: group.city,
            state: group.state,
            chairIds: group.chairMemberIds,
            programId: group.programId,
            customType: group.customType,
            description: group.description,
            linksTo: group.linksTo,
          })),
          slug: setup.slug,
          showVideo: setup.showVideo,
          videoLink: setup.videoLink,
          showQuote: setup.showQuote,
          quoteText: setup.quoteText,
          quoteName: setup.quoteName,
          quoteTitle: setup.quoteTitle,
          quoteCompany: setup.quoteCompany,
          // "Also link to my Vistage page" stays as the chair set it on Chair page. A link given for the first time shows; one taken away cannot.
          showVistageLink: values.vistageUrl ? (setup.vistageUrl ? setup.showVistageLink : true) : false,
          mainButton: setup.mainButton,
          // What fills the space beside the story stays as the chair set it on Chair page.
          aboutMedia: setup.aboutMedia,
          aboutPictureAlt: setup.aboutPictureAlt,
          design: setup.design,
          photoShape: setup.photoShape,
        },
      });
    } catch (error) {
      if (error instanceof ChairPageError) throw new OnboardingError(error.message, error.errors.vistageUrl ? { vistageUrl: error.errors.vistageUrl } : {});
      throw error;
    }
  }
}

/* ------------------------------------------------------------------ "Review and publish" */

/** What "Publish and finish" would do, worked out when the last step is read. */
export type PublishPlan = {
  /**
   * "yours": the design and footer chosen here are all that is waiting,
   * and publishing makes them live. "others": changes made on Front page
   * are waiting too, perhaps another chair's unfinished work, so the
   * front page is left for that screen's own Publish. "none": nothing.
   */
  frontPage: FrontPageWaiting;
  /** The meeting pages Get started made that are still drafts. */
  meetings: { id: string; type: string; date: string; day: string; slug: string; problem: string | null }[];
};

export async function loadPublishPlan(context: SiteContext, view: OnboardingView): Promise<PublishPlan> {
  const ids = context.can("meetings.edit") ? view.madeDrafts : [];
  const pages = await Promise.all(ids.map((id) => loadMeeting(context.site.id, id)));
  return {
    frontPage: context.can("front_page.edit") ? view.website.waiting : "none",
    meetings: pages.flatMap((page) => {
      if (!page || page.status !== "draft") return [];
      const type = view.meetingTypes.find((candidate) => candidate.id === page.draft.programId)?.short ?? "Meeting";
      const problems = Object.values(publishProblems(page.draft));
      return [{ id: page.id, type, date: page.draft.date, day: page.draft.date ? formatDay(page.draft.date) : "", slug: meetingPath(page.draft.slug), problem: problems[0] ?? null }];
    }),
  };
}

/** What the last step listed as about to go live, as the chair's own screen sent it back. */
export type Listed = { frontPage: boolean; meetings: string[] };

/** Everything a plan would publish: what a screen that showed this plan sends back. */
export function listedIn(plan: PublishPlan): Listed {
  return { frontPage: plan.frontPage === "yours", meetings: plan.meetings.flatMap((meeting) => (meeting.problem ? [] : [meeting.id])) };
}

export type FinishResult = {
  publishedFrontPage: boolean;
  publishedMeetings: number;
  /** Meeting pages that stay drafts, each with why. */
  leftAsDrafts: string[];
};

/**
 * Finishes set-up. With `publish`, what the chair was shown becomes what
 * visitors see, exactly as each page's own Publish button would make it:
 * only what the last step listed and is still there to publish today
 * (`loadPublishPlan`). Something that began waiting after the screen was
 * read, such as a change made on Front page in another window, is not
 * published. A meeting page that is not ready stays a draft, and
 * finishing goes ahead.
 */
export async function finishOnboarding(input: { context: SiteContext; publish: Listed | null }): Promise<FinishResult> {
  const { context } = input;
  const { site, viewer } = context;
  const access = onboardingAccess(context);
  const view = access ? await loadOnboarding(context) : null;
  if (!access || !view) throw new OnboardingError("Your set-up could not be found.");
  const result: FinishResult = { publishedFrontPage: false, publishedMeetings: 0, leftAsDrafts: [] };
  // Already finished: a second press, or an old window, publishes nothing and writes no second line.
  if (view.status === "completed") return result;

  if (input.publish) {
    const plan = await loadPublishPlan(context, view);
    if (input.publish.frontPage && plan.frontPage === "yours") {
      await publishFrontPage({
        siteId: site.id,
        userId: viewer.userId,
        coChairsOn: context.features.isOn("co_chairs"),
        landingPagesOn: context.features.isOn("ai_landing_pages"),
      });
      result.publishedFrontPage = true;
    }
    for (const meeting of plan.meetings) {
      if (!input.publish.meetings.includes(meeting.id)) continue;
      if (meeting.problem) {
        result.leftAsDrafts.push(meeting.problem);
        continue;
      }
      try {
        await publishMeeting({ siteId: site.id, id: meeting.id, actorUserId: viewer.userId });
        result.publishedMeetings += 1;
      } catch (error) {
        if (!(error instanceof MeetingError)) throw error;
        result.leftAsDrafts.push(Object.values(error.errors)[0] ?? error.message);
      }
    }
  }

  await siteDb(site.id, async (tx) => {
    const now = new Date();
    const row = (await tx.select().from(schema.chairOnboarding).where(eq(schema.chairOnboarding.memberId, access.memberId)).limit(1).for("update"))[0];
    if (!row) throw new OnboardingError("Your set-up could not be found.");
    await tx
      .update(schema.chairOnboarding)
      .set({ status: "completed", completedSteps: [...new Set([...row.completedSteps, "review"])], completedAt: now, updatedAt: now })
      .where(eq(schema.chairOnboarding.id, row.id));
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: viewer.userId,
        action: "onboarding.completed",
        targetType: "member",
        targetId: access.memberId,
        metadata: { published: Boolean(input.publish), frontPage: result.publishedFrontPage, meetings: result.publishedMeetings },
      },
      tx,
    );
  });
  return result;
}

/* ------------------------------------------------------------------ which site a person is sent to */

/**
 * Of a person's memberships, the one whose own set-up is still open and
 * waiting for them, if any: after sign-in they are sent to that site
 * first, whichever site they joined first. Null when none is.
 */
export async function membershipToSetUp<M extends { memberId: string; siteId: string; role: string }>(memberships: readonly M[]): Promise<M | null> {
  for (const membership of memberships) {
    if (membership.role !== "chair" && membership.role !== "co_chair") continue;
    const rows = await siteDb(membership.siteId, (tx) =>
      tx
        .select({ status: schema.chairOnboarding.status, site: schema.sites.status })
        .from(schema.chairOnboarding)
        .innerJoin(schema.sites, eq(schema.sites.id, schema.chairOnboarding.siteId))
        .where(eq(schema.chairOnboarding.memberId, membership.memberId))
        .limit(1),
    );
    if (rows[0]?.status === "in_progress" && rows[0].site === "active") return membership;
  }
  return null;
}
