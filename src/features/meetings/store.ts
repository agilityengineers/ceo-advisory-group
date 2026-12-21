import "server-only";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { toPublicGroup, type PublicGroup } from "@/features/groups/public";
import { groupDashboardName } from "@/features/groups/rules";
import { firstGroupOf, internalNameErrors, siteGroup, siteGroups } from "@/features/groups/store";
import { previousAfterPublish } from "@/features/addresses/rules";
import { siteProfessions } from "@/features/advisors/store";
import { confirmedSeats, seatsLeft } from "@/features/leads/store";
import { namedRecipients, recipientIds } from "@/features/recipients/team";
import { isTimeZone, todayIn } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import { loadIndustries } from "@/server/industries";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { forgetSiteCache } from "@/server/tenancy/sites";
import {
  draftProblems,
  formFields,
  NOBODY_GETS_REQUESTS,
  publishProblems,
  readDoc,
  readGuestForm,
  sameDoc,
  type FormFields,
  type GroupChoice,
  type GuestChoices,
  type MeetingDoc,
  type MeetingInput,
  type Program,
} from "./rules";

/**
 * Group meeting pages: what the set-up screen lists, shows and saves, and
 * what visitors get at /meetings/<page name>.
 *
 * Save writes the draft. Visitors only ever read the published copy,
 * which "Publish page" replaces with the draft in one step. A page that
 * has never been published does not exist for visitors.
 */

export class MeetingError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "MeetingError";
    this.errors = errors;
  }
}

type Row = typeof schema.meetingPages.$inferSelect;

/** Every meeting type, in the platform's order: the Vistage programs, then "Custom event". */
export async function loadPrograms(siteId: string): Promise<Program[]> {
  const rows = await siteDb(siteId, (tx) => tx.select().from(schema.programs).orderBy(asc(schema.programs.sort)));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    short: row.short,
    label: row.label,
    headline: row.headline,
    lead: row.lead,
    who: row.who,
    format: row.format,
    blurb: row.blurb,
    exploreUrl: row.exploreUrl,
    hasProgram: row.hasProgram,
    askRevenue: row.askRevenue,
    guestForm: readGuestForm(row.guestForm),
  }));
}

/* ------------------------------------------------------------------ the set-up screen */

export type MeetingListItem = {
  id: string;
  headline: string;
  /** The meeting type's short name. */
  type: string;
  date: string;
  /** The address visitors use, or would use once the page is published. */
  slug: string;
  status: "draft" | "published";
  /** Published, with changes saved since that visitors cannot see yet. */
  hasChanges: boolean;
};

export async function listMeetings(siteId: string): Promise<MeetingListItem[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ page: schema.meetingPages, short: schema.programs.short })
      .from(schema.meetingPages)
      .innerJoin(schema.programs, eq(schema.programs.id, schema.meetingPages.programId))
      .orderBy(desc(schema.meetingPages.createdAt)),
  );
  return rows
    .map(({ page, short }) => {
      const draft = readDoc(page.draft);
      return {
        id: page.id,
        headline: draft.headline,
        type: short,
        date: draft.date,
        slug: page.slug,
        status: page.status,
        hasChanges: page.status === "published" && !sameDoc(draft, readDoc(page.published)),
      };
    })
    // Soonest first; pages with no date yet come last.
    .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
}

export type MeetingSetup = {
  id: string;
  status: "draft" | "published";
  draft: MeetingDoc;
  /** The address visitors use today. */
  liveSlug: string;
  hasChanges: boolean;
};

export async function loadMeeting(siteId: string, id: string): Promise<MeetingSetup | null> {
  const rows = await siteDb(siteId, (tx) => tx.select().from(schema.meetingPages).where(eq(schema.meetingPages.id, id)).limit(1));
  const page = rows[0];
  if (!page) return null;
  const draft = readDoc(page.draft);
  return {
    id: page.id,
    status: page.status,
    draft,
    liveSlug: page.slug,
    hasChanges: page.status === "published" && !sameDoc(draft, readDoc(page.published)),
  };
}

/**
 * The site's groups, in their order, as the set-up screen needs them:
 * the public name for a page's suggested name (never the Vistage name or
 * number), the dashboard's own label for the Group choice, and who leads
 * each.
 */
export async function loadMeetingGroups(siteId: string): Promise<GroupChoice[]> {
  const groups = await siteDb(siteId, (tx) => siteGroups(tx));
  return groups.map((group) => ({
    id: group.id,
    name: group.publicName,
    label: groupDashboardName(group),
    programId: group.programId,
    chairMemberIds: group.chairMemberIds,
  }));
}

/** Every page name in use on the site, as an address, in a draft or as an old address, leaving one page out. */
export async function takenPageNames(siteId: string, exceptId: string | null): Promise<string[]> {
  return siteDb(siteId, async (tx) => [...(await takenNames(tx, exceptId)).keys()]);
}

/** Each page name in use, and whether it is an old address that still leads to its page. */
async function takenNames(tx: SiteTx, exceptId: string | null): Promise<Map<string, "used" | "old">> {
  const rows = await tx
    .select({ slug: schema.meetingPages.slug, draft: schema.meetingPages.draft, previous: schema.meetingPages.previousSlugs })
    .from(schema.meetingPages)
    .where(exceptId ? ne(schema.meetingPages.id, exceptId) : undefined);
  const taken = new Map<string, "used" | "old">();
  for (const row of rows) {
    for (const old of row.previous) taken.set(old, "old");
    taken.set(row.slug, "used");
    const drafted = readDoc(row.draft).slug;
    if (drafted) taken.set(drafted, "used");
  }
  return taken;
}

const SLUG_TAKEN = "Another meeting page on this site already uses that page name. Choose another.";
const SLUG_WAS_TAKEN = "Another meeting page used that page name before, and links to it still lead there. Choose another.";

/** Why a page name cannot be used, or null when it is free. */
async function slugProblem(tx: SiteTx, slug: string, exceptId: string | null): Promise<string | null> {
  const use = (await takenNames(tx, exceptId)).get(slug);
  return use === "old" ? SLUG_WAS_TAKEN : use ? SLUG_TAKEN : null;
}
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";

function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === "23505" && candidate.constraint === constraint) return true;
    current = candidate.cause;
  }
  return false;
}

/**
 * The checked page as it will be stored: requests go only to the site's
 * chairs and to assistants who can use Guests & leads, and empty agenda
 * lines are dropped.
 */
async function tidy(tx: SiteTx, siteId: string, values: MeetingInput): Promise<{ doc: MeetingDoc; program: typeof schema.programs.$inferSelect }> {
  const program = (await tx.select().from(schema.programs).where(eq(schema.programs.id, values.programId)).limit(1))[0];
  if (!program) throw new MeetingError("Choose a meeting type.", { programId: "Choose a meeting type." });
  const allowed = await recipientIds(tx, siteId);
  // A meeting belongs to one of the site's groups of its type: the one chosen, else the first.
  const groups = (await siteGroups(tx)).filter((group) => group.programId === program.id);
  const group = groups.find((candidate) => candidate.id === values.groupId) ?? groups[0] ?? null;
  const doc = readDoc({
    ...values,
    groupId: group?.id ?? "",
    agenda: values.agenda.filter((item) => item.text),
    sendTo: values.sendTo.filter((id) => allowed.has(id)),
    // "About the program" is not used for custom events.
    sections: { ...values.sections, program: values.sections.program && program.hasProgram },
  });
  return { doc, program };
}

/** A group's internal name in the page's public wording is refused, field by field. */
async function privateNameProblems(tx: SiteTx, doc: MeetingDoc): Promise<Record<string, string>> {
  const fields: Record<string, string> = {
    headline: doc.headline,
    lead: doc.lead,
    who: doc.who,
    format: doc.format,
    where: doc.where,
    slug: doc.slug,
  };
  doc.agenda.forEach((item, index) => (fields[`agenda.${index}`] = item.text));
  return internalNameErrors(tx, fields);
}

/**
 * Saves the draft of a page: a new page when `id` is empty. What visitors
 * see does not change, with one exception that is not a change for them:
 * a page nobody can see yet takes its new page name at once.
 */
export async function saveMeeting(input: { siteId: string; id: string | null; values: MeetingInput; actorUserId: string }): Promise<string> {
  const { siteId, actorUserId } = input;
  try {
    return await siteDb(siteId, async (tx) => {
      const { doc } = await tidy(tx, siteId, input.values);
      const errors = { ...(await privateNameProblems(tx, doc)), ...draftProblems(doc) };
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, input.id);
      if (taken) errors.slug = taken;
      if (Object.keys(errors).length > 0) throw new MeetingError(NOT_SAVED, errors);

      const now = new Date();
      if (!input.id) {
        const [made] = await tx
          .insert(schema.meetingPages)
          .values({ siteId, programId: doc.programId, groupId: doc.groupId || null, slug: doc.slug, status: "draft", draft: doc, createdByUserId: actorUserId })
          .returning({ id: schema.meetingPages.id });
        await recordAudit({ siteId, actorUserId, action: "meeting.created", targetType: "meeting_page", targetId: made.id, metadata: { slug: doc.slug } }, tx);
        return made.id;
      }

      const existing = (await tx.select().from(schema.meetingPages).where(eq(schema.meetingPages.id, input.id)).limit(1).for("update"))[0];
      if (!existing) throw new MeetingError("That meeting page no longer exists.");
      const unseen = existing.status === "draft";
      await tx
        .update(schema.meetingPages)
        .set({ draft: doc, updatedAt: now, ...(unseen ? { slug: doc.slug, programId: doc.programId, groupId: doc.groupId || null } : {}) })
        .where(eq(schema.meetingPages.id, existing.id));
      return existing.id;
    });
  } catch (error) {
    if (isUniqueViolation(error, "meeting_pages_site_slug_key")) throw new MeetingError(NOT_SAVED, { slug: SLUG_TAKEN });
    throw error;
  }
}

/**
 * "Publish page": makes the saved draft what visitors see. A page that
 * moves to a new page name keeps its old address, which leads to the new
 * one. From now on the page name is the chair's: it no longer follows the
 * type or the date.
 */
export async function publishMeeting(input: { siteId: string; id: string; actorUserId: string }): Promise<{ slug: string }> {
  const { siteId, id, actorUserId } = input;
  try {
    return await siteDb(siteId, async (tx) => {
      const existing = (await tx.select().from(schema.meetingPages).where(eq(schema.meetingPages.id, id)).limit(1).for("update"))[0];
      if (!existing) throw new MeetingError("That meeting page no longer exists.");
      const doc = { ...readDoc(existing.draft), slugTyped: true };
      const errors = { ...(await privateNameProblems(tx, doc)), ...publishProblems(doc) };
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, id);
      if (taken) errors.slug = taken;
      // Somebody on the list may have left the team since the draft was saved.
      if (!errors.sendTo) {
        const allowed = await recipientIds(tx, siteId);
        if (!doc.sendTo.some((memberId) => allowed.has(memberId))) errors.sendTo = NOBODY_GETS_REQUESTS;
      }
      if (Object.keys(errors).length > 0) throw new MeetingError("Not published yet. Check the fields marked below.", errors);
      const now = new Date();
      // The address visitors used until now: the last published copy's, whether or not the page is up today.
      const live = existing.published ? readDoc(existing.published).slug || existing.slug : null;
      await tx
        .update(schema.meetingPages)
        .set({
          status: "published",
          draft: doc,
          published: doc,
          slug: doc.slug,
          previousSlugs: previousAfterPublish(existing.previousSlugs, live, doc.slug),
          programId: doc.programId,
          groupId: doc.groupId || null,
          publishedAt: now,
          publishedByUserId: actorUserId,
          updatedAt: now,
        })
        .where(eq(schema.meetingPages.id, id));
      await recordAudit(
        {
          siteId,
          actorUserId,
          action: "meeting.published",
          targetType: "meeting_page",
          targetId: id,
          metadata: { slug: doc.slug, date: doc.date, ...(live && live !== doc.slug ? { movedFrom: live } : {}) },
        },
        tx,
      );
      return { slug: doc.slug };
    });
  } catch (error) {
    if (isUniqueViolation(error, "meeting_pages_site_slug_key")) {
      throw new MeetingError("Not published yet. Check the fields marked below.", { slug: SLUG_TAKEN });
    }
    throw error;
  }
}

/** Takes a published page down. Its draft and its guests are kept. */
export async function unpublishMeeting(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.meetingPages)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(schema.meetingPages.id, input.id), eq(schema.meetingPages.status, "published")))
      .returning({ id: schema.meetingPages.id, draft: schema.meetingPages.draft });
    if (updated.length === 0) return;
    // A page nobody can see answers at its draft's page name again.
    const drafted = readDoc(updated[0].draft);
    if (drafted.slug && !(await takenNames(tx, input.id)).has(drafted.slug)) {
      await tx
        .update(schema.meetingPages)
        .set({ slug: drafted.slug, programId: drafted.programId, groupId: drafted.groupId || null })
        .where(eq(schema.meetingPages.id, input.id));
    }
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "meeting.unpublished", targetType: "meeting_page", targetId: input.id }, tx);
  });
}

/** Removes a page. The people who asked about it stay on the board. */
export async function removeMeeting(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx.delete(schema.meetingPages).where(eq(schema.meetingPages.id, input.id)).returning({ slug: schema.meetingPages.slug });
    if (removed.length === 0) return;
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "meeting.removed", targetType: "meeting_page", targetId: input.id, metadata: { slug: removed[0].slug } },
      tx,
    );
  });
}

/** The site's time zone: the zone meeting times are written in. */
export async function setTimeZone(input: { siteId: string; timeZone: string; actorUserId: string }): Promise<void> {
  if (!isTimeZone(input.timeZone)) throw new MeetingError("Choose a time zone from the list.");
  await siteDb(input.siteId, async (tx) => {
    await tx.update(schema.sites).set({ timeZone: input.timeZone, updatedAt: new Date() }).where(eq(schema.sites.id, input.siteId));
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "site.time_zone_set", metadata: { timeZone: input.timeZone } }, tx);
  });
  forgetSiteCache();
}

/* ------------------------------------------------------------------ what visitors see */

export type PublicMeeting = {
  id: string;
  slug: string;
  doc: MeetingDoc;
  program: Program;
  /** The fields the guest request form asks for. */
  fields: FormFields;
  /** The lists the form offers, for the fields it asks. */
  choices: GuestChoices;
  /** Guest seats less confirmed guests, or null when the chair gave no number. */
  seatsLeft: number | null;
  /** The meeting's day is over: the page stays up, without its form. */
  isPast: boolean;
  /** The chairs the form says requests go to: the ones on "Send requests to", never an assistant. */
  requestsGoTo: string[];
  /** The group the meeting is for, as visitors may see it: its chairs are the ones the page names. */
  group: PublicGroup | null;
};

const toProgram = (row: typeof schema.programs.$inferSelect): Program => ({
  id: row.id,
  name: row.name,
  short: row.short,
  label: row.label,
  headline: row.headline,
  lead: row.lead,
  who: row.who,
  format: row.format,
  blurb: row.blurb,
  exploreUrl: row.exploreUrl,
  hasProgram: row.hasProgram,
  askRevenue: row.askRevenue,
  guestForm: readGuestForm(row.guestForm),
});

/** True once the meeting's day is over in the site's time zone. A page with no date is never past. */
export function isPast(date: string, timeZone: string, now: Date): boolean {
  return Boolean(date) && date < todayIn(timeZone, now);
}

async function toPublic(tx: SiteTx, page: Row, which: "published" | "draft", timeZone: string, now: Date): Promise<PublicMeeting | null> {
  const doc = readDoc(which === "published" ? page.published : page.draft);
  const program = (await tx.select().from(schema.programs).where(eq(schema.programs.id, doc.programId)).limit(1))[0];
  if (!program) return null;
  const taken = (await confirmedSeats(tx, [page.id])).get(page.id) ?? 0;
  const type = toProgram(program);
  const fields = formFields(doc, type);
  // A page saved before it had a group belongs to the first group of its type.
  const group = (await siteGroup(tx, doc.groupId)) ?? firstGroupOf(await siteGroups(tx), doc.programId);
  return {
    id: page.id,
    slug: which === "published" ? page.slug : doc.slug,
    doc,
    program: type,
    fields,
    // Visitors are offered the professions the published Trusted Advisors page offers; the preview, the chair's own list.
    choices: {
      professions: fields.profession ? await siteProfessions(tx, which) : [],
      industries: fields.industries ? await loadIndustries() : [],
    },
    seatsLeft: doc.guestSeats === null ? null : seatsLeft(doc.guestSeats, taken),
    isPast: isPast(doc.date, timeZone, now),
    requestsGoTo: await namedRecipients(tx, doc.sendTo),
    group: group ? toPublicGroup(group) : null,
  };
}

/**
 * The page at /meetings/<page name>, or null when visitors have nothing
 * to see there: no such page on this site, or it has not been published.
 * The caller checks the feature switch.
 */
export async function loadPublicMeeting(site: { id: string; timeZone: string }, slug: string, now: Date = new Date()): Promise<PublicMeeting | null> {
  if (!/^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const page = (
      await tx
        .select()
        .from(schema.meetingPages)
        .where(and(eq(schema.meetingPages.slug, slug), eq(schema.meetingPages.status, "published")))
        .limit(1)
    )[0];
    return page ? toPublic(tx, page, "published", site.timeZone, now) : null;
  });
}

/** The draft of a page as visitors would see it, for the private preview. */
export async function loadMeetingPreview(site: { id: string; timeZone: string }, id: string, now: Date = new Date()): Promise<PublicMeeting | null> {
  return siteDb(site.id, async (tx) => {
    const page = (await tx.select().from(schema.meetingPages).where(eq(schema.meetingPages.id, id)).limit(1))[0];
    return page ? toPublic(tx, page, "draft", site.timeZone, now) : null;
  });
}

/* ------------------------------------------------------------------ the next meeting */

export type UpcomingMeeting = { id: string; slug: string; programId: string; groupId: string; date: string; startTime: string };

/** The site's published meetings that have not happened yet, soonest first. */
export async function upcomingMeetings(site: { id: string; timeZone: string }, now: Date = new Date()): Promise<UpcomingMeeting[]> {
  const rows = await siteDb(site.id, (tx) => tx.select().from(schema.meetingPages).where(eq(schema.meetingPages.status, "published")));
  const today = todayIn(site.timeZone, now);
  return rows
    .map((row) => {
      const doc = readDoc(row.published);
      return { id: row.id, slug: row.slug, programId: doc.programId, groupId: doc.groupId, date: doc.date, startTime: doc.startTime };
    })
    .filter((meeting) => meeting.date && meeting.date >= today)
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
}
