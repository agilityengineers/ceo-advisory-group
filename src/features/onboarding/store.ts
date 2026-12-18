import "server-only";
import { and, eq } from "drizzle-orm";
import { freePageName, type ChairPageInput, type Mode } from "@/features/chair-page/rules";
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
import { publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPage } from "@/features/front-page/store";
import type { Template } from "@/features/front-page/settings";
import { meetingPath, publishProblems, readDoc, startingDoc, suggestSlug, type MeetingDoc, type Program } from "@/features/meetings/rules";
import { loadMeeting, loadPrograms as loadMeetingTypes, MeetingError, publishMeeting, saveMeeting, setTimeZone, takenPageNames } from "@/features/meetings/store";
import { loadChairs, loadProfile, type ProfileView } from "@/features/settings/queries";
import { formatDay, todayIn } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { isChairRole } from "@/server/auth/permissions";
import { schema, siteDb } from "@/server/db/client";
import type { OnboardingStatus } from "@/server/db/schema";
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
    steps: stepsFor({ chairPage: context.can("chair_page.edit"), meetings: context.can("meetings.edit") }),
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
  /** The page Get started made for this line, if it still exists. */
  page: { id: string; status: "draft" | "published"; slug: string } | null;
  /** A page of this type already coming up that was made elsewhere: nothing to add here. */
  elsewhere: { id: string; date: string; status: "draft" | "published" } | null;
};

export type WebsiteView = {
  template: Template;
  businessLine: string;
  address: string;
  /** True when publishing would change what visitors see. */
  hasChanges: boolean;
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
  /** The chair's profile. A name not saved yet starts from the one they signed up with. */
  profile: ProfileView;
  groups: GroupView[];
  groupTypes: ProgramOption[];
  /** Every meeting type, for a chair with no group yet. */
  meetingTypes: { id: string; short: string }[];
  timeZone: string;
  usual: UsualMeeting;
  meetingRows: MeetingRow[];
  /** The meeting pages Get started made that are still drafts, whichever line they were made on. */
  madeDrafts: string[];
  website: WebsiteView;
};

type PageRow = { id: string; programId: string; status: "draft" | "published"; slug: string; date: string };

async function meetingPagesOf(siteId: string): Promise<PageRow[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ id: schema.meetingPages.id, programId: schema.meetingPages.programId, status: schema.meetingPages.status, slug: schema.meetingPages.slug, draft: schema.meetingPages.draft })
      .from(schema.meetingPages),
  );
  return rows.map((row) => ({ id: row.id, programId: row.programId, status: row.status, slug: row.slug, date: readDoc(row.draft).date }));
}

/** The meeting type a group's page is made for: its program, or "Custom event" for a type the chair typed. */
const programOf = (group: Pick<GroupView, "programId">) => group.programId ?? "custom";

/**
 * The page each line follows: the one its own date made, while that page
 * still exists. A chair who gave a date before listing any group made
 * their page on the single "first" line; once they have groups, the first
 * group of that page's type with no page of its own takes it over, so the
 * page is still theirs to move and to publish.
 */
function followedPages(lines: { ref: string; programId: string }[], made: Record<string, MadeMeeting>, pages: PageRow[]): Map<string, PageRow> {
  const byId = new Map(pages.map((page) => [page.id, page]));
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
}): MeetingRow[] {
  const { groups, made, pages, today } = input;
  const lines = groups.length
    ? groups.map((group) => ({ ref: group.id, group: group.name, type: group.type, programId: programOf(group) }))
    : [{ ref: FIRST_MEETING, group: "", type: "", programId: input.firstProgramId }];
  const followed = followedPages(lines, made, pages);
  return lines.map((line) => {
    const own = followed.get(line.ref) ?? null;
    // A page of the same type, still to come, that this line does not follow: another group's, a co-chair's, or one made on Group meeting pages.
    // The single line of a chair with no group chooses its own type, so it always asks.
    const other =
      own || line.ref === FIRST_MEETING
        ? null
        : (pages.filter((page) => page.programId === line.programId && page.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null);
    return {
      ...line,
      // A line that follows its own page takes that page's type, whatever the group says today.
      programId: own?.programId ?? line.programId,
      date: own?.date ?? "",
      page: own ? { id: own.id, status: own.status, slug: own.slug } : null,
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

  const draft = frontPage.draft;
  const madeIds = new Set(Object.values(state.answers.meetings).map((made) => made.pageId));
  // The name a chair signed up with saves them typing it twice. It is only kept once they save the step.
  const known = profile.firstName || profile.lastName ? null : await accountName(site.id, access.memberId);
  return {
    status: state.status,
    steps: access.steps,
    completedSteps: access.steps.filter((step) => state.completedSteps.includes(step)),
    facts: { firstName: profile.firstName, lastName: profile.lastName, groupCount: groups.length },
    address,
    origin,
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
          today: todayIn(site.timeZone),
          firstProgramId: meetingTypes[0]?.id ?? "custom",
        })
      : [],
    madeDrafts: meetingsOn ? pages.filter((page) => page.status === "draft" && madeIds.has(page.id)).map((page) => page.id) : [],
    website: {
      template: draft.template,
      businessLine: draft.footer.businessLine,
      address: draft.footer.address,
      hasChanges: frontPage.hasChanges,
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
}): Promise<GroupView[]> {
  try {
    return await saveChairGroups(input);
  } catch (error) {
    if (error instanceof ChairPageError) throw new OnboardingError(error.message, error.errors);
    throw error;
  }
}

/* ------------------------------------------------------------------ "When and where you meet" */

/** A new meeting page for one date: the type's own wording, the usual times and place, every chair told. */
function draftFor(program: Program, chairIds: string[], date: string, usual: UsualMeeting, slug: string): MeetingDoc {
  return {
    ...startingDoc(program, chairIds),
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
 * of that type makes nothing: that page stands. Nothing is published
 * here. Returns how many pages were made.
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
  const following = followedPages(lines, made, before);
  // A page made on the single line, now followed by the chair's first group of its type, is kept under that group.
  for (const [ref, page] of following) {
    if (made[ref]?.pageId === page.id) continue;
    made[ref] = { pageId: page.id, date: page.date };
    if (made[FIRST_MEETING]?.pageId === page.id) delete made[FIRST_MEETING];
  }

  for (const [index, row] of values.meetings.entries()) {
    if (!row.date) continue;
    const group = groups.find((candidate) => candidate.id === row.ref);
    // A line names one of this chair's own groups, or is the one line a chair with no group is given.
    if (!group && !(row.ref === FIRST_MEETING && groups.length === 0)) continue;
    const program = typeOf(group ? programOf(group) : row.programId);
    if (!program) {
      errors[`meetings.${index}.programId`] = "Choose a meeting type.";
      continue;
    }
    try {
      const followed = made[row.ref] ? await loadMeeting(site.id, made[row.ref].pageId) : null;
      if (followed?.draft.date === row.date) continue;
      // A next meeting is still to come. A date already on a page is left as it is.
      if (row.date < today) {
        errors[`meetings.${index}.date`] = "Choose a date from today on.";
        continue;
      }
      if (followed) {
        // A page nobody can see yet keeps a page name that says its date.
        const type = typeOf(followed.draft.programId) ?? program;
        const namedForDate = followed.status === "draft" && followed.draft.slug.startsWith(suggestSlug(type, followed.draft.date));
        const slug = namedForDate ? freePageName(suggestSlug(type, row.date), new Set(await takenPageNames(site.id, followed.id))) : followed.draft.slug;
        await saveMeeting({ siteId: site.id, id: followed.id, values: { ...followed.draft, date: row.date, slug }, actorUserId });
        made[row.ref] = { pageId: followed.id, date: row.date };
        continue;
      }
      const pages = await meetingPagesOf(site.id);
      // Somebody already made this meeting's page: it is theirs to publish.
      if (pages.some((page) => page.programId === program.id && page.date === row.date)) continue;
      const slug = freePageName(suggestSlug(program, row.date), new Set(await takenPageNames(site.id, null)));
      const pageId = await saveMeeting({ siteId: site.id, id: null, values: draftFor(program, chairIds, row.date, usual, slug), actorUserId });
      made[row.ref] = { pageId, date: row.date };
      created += 1;
    } catch (error) {
      if (!(error instanceof MeetingError)) throw error;
      errors[`meetings.${index}.date`] = Object.values(error.errors)[0] ?? error.message;
    }
  }

  await changeAnswers(site.id, memberId, (answers) => ({ ...answers, usual, meetings: made }));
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
    if (values.chairPageMode === "vistage" && !values.vistageUrl && !setup.vistageUrl) {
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
        values: {
          memberId,
          mode: values.chairPageMode,
          // The link is the profile's own field: an empty box here must not clear one already given.
          vistageUrl: values.vistageUrl || setup.vistageUrl,
          name: setup.name,
          cityState: setup.cityState,
          tagline: setup.tagline,
          story: setup.story,
          approach: setup.approach,
          experience: setup.experience,
          groups: setup.groups.map((group) => ({
            id: group.id,
            name: group.name,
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
          showVistageLink: setup.showVistageLink || Boolean(values.vistageUrl),
          mainButton: setup.mainButton,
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
  /** The front page has changes visitors cannot see yet. */
  frontPage: boolean;
  /** The meeting pages Get started made that are still drafts. */
  meetings: { id: string; type: string; date: string; day: string; slug: string; problem: string | null }[];
};

export async function loadPublishPlan(context: SiteContext, view: OnboardingView): Promise<PublishPlan> {
  const ids = context.can("meetings.edit") ? view.madeDrafts : [];
  const pages = await Promise.all(ids.map((id) => loadMeeting(context.site.id, id)));
  return {
    frontPage: view.website.hasChanges,
    meetings: pages.flatMap((page) => {
      if (!page || page.status !== "draft") return [];
      const type = view.meetingTypes.find((candidate) => candidate.id === page.draft.programId)?.short ?? "Meeting";
      const problems = Object.values(publishProblems(page.draft));
      return [{ id: page.id, type, date: page.draft.date, day: page.draft.date ? formatDay(page.draft.date) : "", slug: meetingPath(page.draft.slug), problem: problems[0] ?? null }];
    }),
  };
}

export type FinishResult = {
  publishedFrontPage: boolean;
  publishedMeetings: number;
  /** Meeting pages that stay drafts, each with why. */
  leftAsDrafts: string[];
};

/**
 * Finishes set-up. With `publish`, the front page's draft and the meeting
 * pages Get started made become what visitors see, exactly as their own
 * Publish buttons would make them: the same list the last step showed
 * (`loadPublishPlan`). A meeting page that is not ready stays a draft, and
 * finishing goes ahead.
 */
export async function finishOnboarding(input: { context: SiteContext; publish: boolean }): Promise<FinishResult> {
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
    if (plan.frontPage && context.can("front_page.edit")) {
      await publishFrontPage({ siteId: site.id, userId: viewer.userId, coChairsOn: context.features.isOn("co_chairs") });
      result.publishedFrontPage = true;
    }
    for (const meeting of plan.meetings) {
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
        metadata: { published: input.publish, frontPage: result.publishedFrontPage, meetings: result.publishedMeetings },
      },
      tx,
    );
  });
  return result;
}
