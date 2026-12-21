import "server-only";
import { groupChairsOf, type PublicGroup } from "@/features/groups/public";
import { internalNameErrors, loadPublicGroupFor } from "@/features/groups/store";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { previousAfterPublish } from "@/features/addresses/rules";
import { findFeed } from "@/features/front-page/articles";
import { PLACEMENT_LABEL } from "@/features/front-page/settings";
import { loadFrontPage } from "@/features/front-page/store";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { upcomingMeetings } from "@/features/meetings/store";
import { formatDay } from "@/features/time/zones";
import { siteProfessions } from "@/features/advisors/store";
import { recordAudit } from "@/server/audit";
import { loadIndustries } from "@/server/industries";
import type { SiteContext } from "@/server/auth/guards";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { aiWriter, type AiWriteRequest } from "@/server/services/ai-writers";
import type { SiteRecord } from "@/server/tenancy/sites";
import { aiKeyFor, loadAiConnections } from "./keys";
import { loadPromoted, meetingFacts, noteStamp, type Promoted } from "./meeting";
import {
  buildNotePrompt,
  buildPrompt,
  buildQuestionsPrompt,
  NOTE_SYSTEM_PROMPT,
  QUESTIONS_SYSTEM_PROMPT,
  standInCopy,
  standInNote,
  standInQuestions,
  SYSTEM_PROMPT,
  type PromptFacts,
} from "./prompt";
import {
  aiCopyShape,
  aiNoteShape,
  aiQuestionsShape,
  applyEdit,
  checkAiCopy,
  checkAiNote,
  checkAiQuestions,
  draftProblems,
  EDIT_LIMITS,
  firstName,
  noteForAfterEdit,
  noteIsCurrent,
  pageTitle,
  PROVIDER_INFO,
  PROVIDERS,
  publishProblems,
  readDoc,
  sameDoc,
  isAdvisorGroup,
  sizeText,
  suggestSlug,
  type Answer,
  type EditInput,
  type GenerateInput,
  type LandingCopy,
  type LandingDoc,
  type NoteFor,
  type Provider,
} from "./rules";

/**
 * AI landing pages: what the Landing pages screen lists and generates,
 * what the review screen saves, and what visitors get at /for/<page name>.
 *
 * "Generate draft" asks the AI with the chair's own key and saves what it
 * wrote as a draft. Save changes the draft; only "Publish page" changes
 * what visitors see, and a page that has never been published does not
 * exist for them.
 */

export class LandingError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "LandingError";
    this.errors = errors;
  }
}

type Row = typeof schema.landingPages.$inferSelect;
type ProgramRow = typeof schema.programs.$inferSelect;

/** The Vistage programs a page can be for: every group type, in the platform's order. */
/**
 * What the form offers for a Trusted Advisor page: the professions on the
 * site's Trusted Advisors page, as the chair keeps them, and the
 * platform's industry list. The industry list is offered for any page's
 * industry too.
 */
export async function loadLandingChoices(siteId: string): Promise<{ professions: string[]; industries: string[] }> {
  const [professions, industries] = await Promise.all([siteDb(siteId, (tx) => siteProfessions(tx, "draft")), loadIndustries()]);
  return { professions, industries };
}

export async function loadGroupTypes(siteId: string): Promise<{ id: string; short: string; name: string }[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ id: schema.programs.id, short: schema.programs.short, name: schema.programs.name })
      .from(schema.programs)
      .where(eq(schema.programs.hasProgram, true))
      .orderBy(asc(schema.programs.sort)),
  );
  return rows;
}

/* ------------------------------------------------------------------ meetings a page can promote */

export type MeetingChoice = { id: string; label: string };

/** The site's published meetings still to come, for "A specific meeting". */
export async function meetingChoices(site: Pick<SiteRecord, "id" | "timeZone">): Promise<MeetingChoice[]> {
  const [upcoming, programs] = await Promise.all([
    upcomingMeetings(site),
    siteDb(site.id, (tx) => tx.select({ id: schema.programs.id, short: schema.programs.short }).from(schema.programs)),
  ]);
  const short = new Map(programs.map((program) => [program.id, program.short]));
  return upcoming.map((meeting) => ({ id: meeting.id, label: `${short.get(meeting.programId) ?? "Meeting"} · ${formatDay(meeting.date)}` }));
}

/* ------------------------------------------------------------------ videos a page can show */

export type VideoChoice = {
  id: string;
  title: string;
  /** A picture kept on this platform, or empty for "No preview". */
  thumbnail: string;
  /** "Testimonials", "Landing pages": where the Videos list shows it. */
  shownIn: string;
  /** One of the front page's Testimonials videos, which a page uses when none is chosen for it. */
  testimonial: boolean;
  /** False for a video added to the Videos list but not published yet: visitors cannot see it. */
  live: boolean;
};

/**
 * The site's Videos list as the chair has it now, for "Member videos" on
 * the review screen. A page's visitors see a video only once the front
 * page it was added on has been published.
 */
export async function videoChoices(siteId: string): Promise<VideoChoice[]> {
  const frontPage = await loadFrontPage(siteId);
  const live = new Set(frontPage.published.videos.map((video) => video.id));
  return frontPage.draft.videos.map((video) => ({
    id: video.id,
    title: video.title || "Video",
    thumbnail: video.thumbnail,
    shownIn: PLACEMENT_LABEL[video.placement],
    testimonial: video.placement === "testimonials",
    live: live.has(video.id),
  }));
}

/* ------------------------------------------------------------------ the Landing pages screen */

export type LandingListItem = {
  id: string;
  /** "Manufacturing CEOs · North Atlanta". */
  title: string;
  /** The page name visitors use, or would use once the page is published. */
  slug: string;
  /** "Chief Executive · $5M to $20M". */
  audience: string;
  status: "draft" | "published";
  hasChanges: boolean;
  visits: number;
  interviewClicks: number;
  seoTitle: string;
  seoDescription: string;
  /** What the list is found and arranged by (list.ts). As the chair typed it: "Manufacturing". */
  industry: string;
  /** The area as the page names it: "North Atlanta". */
  area: string;
  /** The group type's short name: "Chief Executive". */
  groupType: string;
  /** Where the group type sits in the platform's order. */
  groupOrder: number;
};

async function programNames(tx: SiteTx): Promise<Map<string, { short: string; sort: number }>> {
  const rows = await tx.select({ id: schema.programs.id, short: schema.programs.short, sort: schema.programs.sort }).from(schema.programs);
  return new Map(rows.map((row) => [row.id, { short: row.short, sort: row.sort }]));
}

/** Newest first. */
export async function listLandingPages(siteId: string): Promise<LandingListItem[]> {
  return siteDb(siteId, async (tx) => {
    const [rows, programs] = await Promise.all([
      tx.select().from(schema.landingPages).orderBy(desc(schema.landingPages.createdAt)),
      programNames(tx),
    ]);
    return rows.map((row) => {
      const draft = readDoc(row.draft);
      const program = programs.get(draft.programId);
      return {
        id: row.id,
        title: pageTitle(draft),
        slug: row.slug,
        audience: [program?.short ?? "", sizeText(draft)].filter(Boolean).join(" · "),
        status: row.status,
        hasChanges: row.status === "published" && !sameDoc(draft, readDoc(row.published)),
        visits: row.visits,
        interviewClicks: row.interviewClicks,
        seoTitle: draft.copy.seoTitle,
        seoDescription: draft.copy.seoDescription,
        industry: draft.industry,
        area: draft.copy.areaName || draft.area,
        groupType: program?.short ?? "",
        groupOrder: program?.sort ?? 0,
      };
    });
  });
}

/* ------------------------------------------------------------------ generating a draft */

const INVALID = "The AI's draft did not pass our checks, so nothing was saved. Try again.";

/** Every page name in use on the site, as an address, in a draft or as an old address that still leads to its page, leaving one page out. */
async function takenNames(tx: SiteTx, exceptId: string | null): Promise<Set<string>> {
  return new Set((await namesInUse(tx, exceptId)).keys());
}

/** Each page name in use, and whether it is an old address that still leads to its page. */
async function namesInUse(tx: SiteTx, exceptId: string | null): Promise<Map<string, "used" | "old">> {
  const rows = await tx
    .select({ slug: schema.landingPages.slug, draft: schema.landingPages.draft, previous: schema.landingPages.previousSlugs })
    .from(schema.landingPages)
    .where(exceptId ? ne(schema.landingPages.id, exceptId) : undefined);
  const taken = new Map<string, "used" | "old">();
  for (const row of rows) {
    for (const old of row.previous) taken.set(old, "old");
    taken.set(row.slug, "used");
    const drafted = readDoc(row.draft).slug;
    if (drafted) taken.set(drafted, "used");
  }
  return taken;
}

/** Why a page name cannot be used, or null when it is free. */
async function slugProblem(tx: SiteTx, slug: string, exceptId: string | null): Promise<string | null> {
  const use = (await namesInUse(tx, exceptId)).get(slug);
  return use === "old" ? SLUG_WAS_TAKEN : use ? SLUG_TAKEN : null;
}

/** Who is generating: the screen's own check has already been made; this makes it again. */
export type GenerateActor = Pick<SiteContext, "site" | "viewer" | "can" | "features">;

const NOTHING_YET = "Nothing was generated yet. Check the fields marked below.";

/** The key for the AI service a chair chose, or a plain refusal when none is connected. */
async function keyFor(siteId: string, provider: Provider): Promise<string> {
  const key = await aiKeyFor(siteId, provider);
  if (key) return key;
  throw new LandingError(`Connect your ${PROVIDER_INFO[provider].keyLabel} under AI connection first, or choose the other AI model.`, {
    provider: "This AI model is not connected.",
  });
}

async function programFor(siteId: string, programId: string): Promise<ProgramRow> {
  const program: ProgramRow | undefined = (
    await siteDb(siteId, (tx) =>
      tx
        .select()
        .from(schema.programs)
        .where(and(eq(schema.programs.id, programId), eq(schema.programs.hasProgram, true)))
        .limit(1),
    )
  )[0];
  if (!program) throw new LandingError(NOTHING_YET, { programId: "Choose a group type." });
  return program;
}

/** Towns the chair has already put in front of visitors on this site's other landing pages. */
async function publishedTowns(siteId: string, exceptId: string | null): Promise<string[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ id: schema.landingPages.id, published: schema.landingPages.published })
      .from(schema.landingPages)
      .where(eq(schema.landingPages.status, "published"))
      .orderBy(desc(schema.landingPages.publishedAt)),
  );
  const seen = new Set<string>();
  const towns: string[] = [];
  for (const row of rows) {
    if (row.id === exceptId) continue;
    for (const town of readDoc(row.published).copy.towns) {
      const key = town.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      towns.push(town);
    }
  }
  return towns.slice(0, EDIT_LIMITS.towns);
}

/** What a page is about, as the chair set it. */
type About = Pick<LandingDoc, "industry" | "area" | "revenue" | "employees" | "angle" | "answers"> & Partial<Pick<LandingDoc, "profession" | "industriesServed">>;

/**
 * Everything the AI is told about a page. All of it is the site's own
 * data or what the chair typed: the program, the chairs as visitors see
 * them (one, or two co-chairs), where they are based, the towns already
 * published, and the meeting with its speaker as the meeting and speaker
 * pages state them now.
 */
async function promptFacts(site: SiteRecord, about: About, program: ProgramRow, promoted: Promoted | null, exceptId: string | null): Promise<PromptFacts> {
  const [{ view }, knownTowns, group] = await Promise.all([
    loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false }),
    publishedTowns(site.id, exceptId),
    loadPublicGroupFor(site.id, { programId: program.id, groupId: promoted?.meeting.group?.id }),
  ]);
  // The chairs who lead the page's group: the ones the page can show.
  const chairs = groupChairsOf(view.everyChair, group);
  const cities = [...new Set(chairs.map((chair) => (chair.city ?? "").trim()).filter(Boolean))];
  return {
    industry: about.industry,
    area: about.area,
    revenue: about.revenue,
    employees: about.employees,
    // A Trusted Advisor page is set up by profession and industries served; other groups by company size.
    advisor: isAdvisorGroup(program.id)
      ? { profession: about.profession ?? "", industriesServed: about.industriesServed ?? [] }
      : null,
    angle: about.angle,
    program: { name: program.name, who: program.who, format: program.format },
    chairFirstNames: chairs.map((chair) => firstName(chair.name)).filter(Boolean).join(" or "),
    siteName: site.name,
    chairCity: cities.join(" and "),
    knownTowns,
    answers: about.answers,
    meeting: meetingFacts(promoted),
  };
}

/** One request, checked, and asked for once more when what came back did not fit. */
async function ask<T>(provider: Provider, key: string, request: AiWriteRequest, check: (output: unknown) => T | null): Promise<T> {
  const writer = aiWriter(provider, key);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const answer = await writer.write(request);
    if (!answer.ok) {
      // Only an answer that came back in the wrong shape is worth asking for again.
      if (answer.failure === "invalid") continue;
      throw new LandingError(answer.message);
    }
    const checked = check(answer.output);
    if (checked !== null) return checked;
  }
  throw new LandingError(INVALID);
}

/**
 * "Ask me a few questions first": the AI reads what the chair typed and
 * the meeting the page would promote, and asks what only the chair knows.
 * Nothing is saved. The answers come back with "Generate draft".
 */
export async function proposeQuestions(context: GenerateActor, input: GenerateInput): Promise<string[]> {
  const { site } = context;
  if (!context.can("landing_pages.edit")) throw new LandingError("Landing pages are not switched on for your site.");
  const key = await keyFor(site.id, input.provider);
  const program = await programFor(site.id, input.programId);
  const promoted = await loadPromoted(site, context.features, { programId: program.id, meeting: { mode: input.meetingMode, meetingId: input.meetingId } });
  const facts = await promptFacts(site, { ...input, answers: [] }, program, promoted, null);
  return ask(
    input.provider,
    key,
    { system: QUESTIONS_SYSTEM_PROMPT, prompt: buildQuestionsPrompt(facts), schemaName: "landing_page_questions", shape: aiQuestionsShape, standIn: () => standInQuestions(facts) },
    (output) => {
      const checked = checkAiQuestions(output);
      return checked.ok ? checked.questions : null;
    },
  );
}

/**
 * Asks the AI for a draft, with the chair's key, and checks what comes
 * back: the right shape, plain text, within length. A draft that fails
 * the check is asked for once more, then refused. Only a draft that
 * passes is saved, as a draft. Returns the new page's id.
 */
export async function generateLandingPage(context: GenerateActor, input: GenerateInput): Promise<string> {
  const { site } = context;
  if (!context.can("landing_pages.edit")) throw new LandingError("Landing pages are not switched on for your site.");
  const key = await keyFor(site.id, input.provider);
  const program = await programFor(site.id, input.programId);
  if (input.meetingMode === "specific" && !input.meetingId) {
    throw new LandingError(NOTHING_YET, { meetingId: "Choose the meeting to promote." });
  }

  // The meeting and its speaker as the site's own pages state them now.
  const meeting = { mode: input.meetingMode, meetingId: input.meetingMode === "specific" ? input.meetingId : "" };
  const promoted = await loadPromoted(site, context.features, { programId: program.id, meeting });
  // Only what the chair answered is a fact: a question left empty is dropped, whoever calls.
  const answers: Answer[] = (input.answers ?? []).filter((row) => row.question.trim() !== "" && row.answer.trim() !== "");
  const facts = await promptFacts(site, { ...input, answers }, program, promoted, null);
  const written: LandingCopy = await ask(
    input.provider,
    key,
    { system: SYSTEM_PROMPT, prompt: buildPrompt(facts), schemaName: "landing_page", shape: aiCopyShape, standIn: () => standInCopy(facts) },
    (output) => {
      const checked = checkAiCopy(output);
      return checked.ok ? checked.copy : null;
    },
  );
  // Meeting wording belongs to a meeting: with none to promote, whatever came back is dropped.
  const copy: LandingCopy = { ...written, meetingNote: promoted ? written.meetingNote : "" };

  const draft: LandingDoc = readDoc({
    industry: input.industry,
    programId: program.id,
    area: input.area,
    ...(isAdvisorGroup(program.id)
      ? { revenue: "Any size", employees: "Any size", profession: input.profession ?? "", industriesServed: input.industriesServed ?? [] }
      : { revenue: input.revenue, employees: input.employees, profession: "", industriesServed: [] }),
    angle: input.angle,
    provider: input.provider,
    meeting,
    sections: { meeting: true, challenges: true, chair: true, videos: true, faq: true },
    copy,
    noteFor: copy.meetingNote ? noteStamp(promoted) : null,
    answers,
    // Two chairs start together, their photos overlapping; the articles start switched off.
    chairs: { order: [], hidden: [], look: "together" },
    articles: { on: false, source: "front", url: "" },
  });

  return siteDb(site.id, async (tx) => {
    const doc = { ...draft, slug: suggestSlug(input.industry, input.area, await takenNames(tx, null)) };
    const [made] = await tx
      .insert(schema.landingPages)
      .values({ siteId: site.id, slug: doc.slug, status: "draft", draft: doc, createdByUserId: context.viewer.userId })
      .returning({ id: schema.landingPages.id });
    await recordAudit(
      {
        siteId: site.id,
        actorUserId: context.viewer.userId,
        action: "landing.generated",
        targetType: "landing_page",
        targetId: made.id,
        metadata: { slug: doc.slug, provider: input.provider, industry: input.industry, answers: answers.length },
      },
      tx,
    );
    return made.id;
  });
}

/* ------------------------------------------------------------------ the review screen */

export type LandingSetup = {
  id: string;
  status: "draft" | "published";
  draft: LandingDoc;
  /** The address visitors use today. */
  liveSlug: string;
  hasChanges: boolean;
  visits: number;
  interviewClicks: number;
};

export async function loadLandingPage(siteId: string, id: string): Promise<LandingSetup | null> {
  const rows = await siteDb(siteId, (tx) => tx.select().from(schema.landingPages).where(eq(schema.landingPages.id, id)).limit(1));
  const page = rows[0];
  if (!page) return null;
  const draft = readDoc(page.draft);
  return {
    id: page.id,
    status: page.status,
    draft,
    liveSlug: page.slug,
    hasChanges: page.status === "published" && !sameDoc(draft, readDoc(page.published)),
    visits: page.visits,
    interviewClicks: page.interviewClicks,
  };
}

/** Page names other landing pages on this site already use. */
export async function takenPageNames(siteId: string, exceptId: string | null): Promise<string[]> {
  return siteDb(siteId, async (tx) => [...(await takenNames(tx, exceptId))]);
}

const SLUG_TAKEN = "Another landing page on this site already uses that page name. Choose another.";
const SLUG_WAS_TAKEN = "Another landing page used that page name before, and links to it still lead there. Choose another.";
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";

function isUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === "23505" && candidate.constraint === "landing_pages_site_slug_key") return true;
    current = candidate.cause;
  }
  return false;
}

async function lockedRow(tx: SiteTx, id: string): Promise<Row> {
  const row = (await tx.select().from(schema.landingPages).where(eq(schema.landingPages.id, id)).limit(1).for("update"))[0];
  if (!row) throw new LandingError("That landing page no longer exists.");
  return row;
}

const MEETING_CHANGED =
  "The meeting this page promotes, or its speaker, has changed since you opened this screen, so nothing was saved. Reload the page to see the meeting as it is now, then check the wording against it.";

/**
 * Save: the review screen's edits go into the draft. Visitors see them
 * once the page is published. `promotes` is the meeting the edited page
 * promotes now (see `promotedFor`): meeting wording the chair rewrote or
 * chose to keep is tied to it.
 *
 * The wording is tied only to the meeting the chair was looking at. A
 * screen left open while the meeting moved on, or its speaker changed,
 * says which meeting it showed (`seenMeeting`); when that is no longer
 * the one the page promotes, the save is refused rather than put wording
 * read against one meeting beside another.
 */
/** The page's wording, field by field, checked for a group's Vistage name or number. */
async function privateNameProblems(tx: SiteTx, doc: LandingDoc): Promise<Record<string, string>> {
  const { copy } = doc;
  const fields: Record<string, string> = {
    slug: doc.slug,
    audience: copy.audience,
    areaName: copy.areaName,
    headline: copy.headline,
    intro: copy.intro,
    areaIntro: copy.areaIntro,
    seoTitle: copy.seoTitle,
    seoDescription: copy.seoDescription,
    meetingNote: copy.meetingNote,
    towns: copy.towns.join(", "),
  };
  copy.challenges.forEach((item, index) => (fields[`challenges.${index}`] = Object.values(item).join("\n")));
  copy.faqs.forEach((item, index) => (fields[`faqs.${index}`] = Object.values(item).join("\n")));
  return internalNameErrors(tx, fields);
}

export async function saveLandingPage(input: { siteId: string; id: string; values: EditInput; actorUserId: string; promotes?: NoteFor | null }): Promise<void> {
  try {
    await siteDb(input.siteId, async (tx) => {
      const existing = await lockedRow(tx, input.id);
      const before = readDoc(existing.draft);
      const edited = applyEdit(before, input.values);
      const promotes = input.promotes ?? null;
      const keep = input.values.keepNote === true;
      const { seenMeeting } = input.values;
      const ties = edited.copy.meetingNote !== "" && (edited.copy.meetingNote !== before.copy.meetingNote || keep) && promotes !== null;
      if (ties && seenMeeting !== undefined && !noteIsCurrent(seenMeeting, promotes)) throw new LandingError(MEETING_CHANGED);
      const doc: LandingDoc = { ...edited, noteFor: noteForAfterEdit(before, edited, promotes, keep) };
      const errors = { ...(await privateNameProblems(tx, doc)), ...draftProblems(doc) };
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, input.id);
      if (taken) errors.slug = taken;
      if (Object.keys(errors).length > 0) throw new LandingError(NOT_SAVED, errors);
      // A page nobody can see yet takes its new page name at once.
      const unseen = existing.status === "draft";
      await tx
        .update(schema.landingPages)
        .set({ draft: doc, updatedAt: new Date(), ...(unseen ? { slug: doc.slug } : {}) })
        .where(eq(schema.landingPages.id, existing.id));
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new LandingError(NOT_SAVED, { slug: SLUG_TAKEN });
    throw error;
  }
}

/**
 * A page's own feed address, checked before it is kept: the feed must
 * answer and read as a feed, exactly as on the Front page screen. An
 * address already kept with the page is not asked again. Gives back the
 * articles choice with the address as it will be stored (a blog's own
 * address becomes the feed it names).
 */
export async function checkOwnFeed(siteId: string, id: string, articles: EditInput["articles"]): Promise<EditInput["articles"]> {
  if (articles.source !== "own" || !articles.url) return articles;
  const page = await loadLandingPage(siteId, id);
  if (page && page.draft.articles.source === "own" && page.draft.articles.url === articles.url) return articles;
  const found = await findFeed(siteId, articles.url);
  if (!found.ok) throw new LandingError(NOT_SAVED, { "articles.url": found.message });
  return { ...articles, url: found.url };
}

/**
 * The meeting a page would promote with the review screen's choice, as
 * the record its meeting wording is checked against. Null for a page that
 * no longer exists, or one that would promote no meeting.
 */
export async function promotedFor(site: SiteRecord, features: GenerateActor["features"], id: string, meeting: LandingDoc["meeting"]): Promise<NoteFor | null> {
  const page = await loadLandingPage(site.id, id);
  if (!page) return null;
  return noteStamp(await loadPromoted(site, features, { programId: page.draft.programId, meeting }));
}

/**
 * "Draft this wording again": asks the AI for the meeting wording alone,
 * from the meeting and speaker as their own pages state them now. Nothing
 * is saved: the wording goes back to the review screen for the chair to
 * read, change and save.
 */
export async function draftMeetingNote(context: GenerateActor, id: string, meeting: LandingDoc["meeting"]): Promise<string> {
  const { site } = context;
  if (!context.can("landing_pages.edit")) throw new LandingError("Landing pages are not switched on for your site.");
  const page = await loadLandingPage(site.id, id);
  if (!page) throw new LandingError("That landing page no longer exists.");
  const doc = page.draft;
  const promoted = await loadPromoted(site, context.features, { programId: doc.programId, meeting });
  if (!promoted) throw new LandingError("This page promotes no meeting right now, so there is nothing to write about. Publish a group meeting page, or choose a meeting to promote.");

  // The service that drafted the page, or the other one when its key has been removed.
  const connections = await loadAiConnections(site.id);
  const provider = connections[doc.provider] ? doc.provider : PROVIDERS.find((option) => connections[option]);
  if (!provider) throw new LandingError("Connect your own OpenAI or Anthropic key under AI connection first.");
  const key = await keyFor(site.id, provider);
  const program = await programFor(site.id, doc.programId);
  const facts = await promptFacts(site, doc, program, promoted, id);
  return ask(
    provider,
    key,
    { system: NOTE_SYSTEM_PROMPT, prompt: buildNotePrompt(facts, doc.copy.audience), schemaName: "landing_page_meeting", shape: aiNoteShape, standIn: () => ({ meetingNote: standInNote(facts) }) },
    (output) => {
      const checked = checkAiNote(output);
      return checked.ok ? checked.note : null;
    },
  );
}

/**
 * The pages whose meeting wording visitors no longer see: it was written
 * for a meeting that has taken place, been replaced, or changed its
 * speaker. Worked out when the Landing pages screen is read.
 */
export async function pagesWithOldMeetingWording(site: SiteRecord, features: GenerateActor["features"]): Promise<string[]> {
  const rows = await siteDb(site.id, (tx) => tx.select({ id: schema.landingPages.id, draft: schema.landingPages.draft }).from(schema.landingPages));
  const pages = rows.map((row) => ({ id: row.id, doc: readDoc(row.draft) })).filter((page) => page.doc.sections.meeting && page.doc.copy.meetingNote !== "");
  if (pages.length === 0 || !features.isOn("meetings")) return [];
  const upcoming = await upcomingMeetings(site);
  const old: string[] = [];
  for (const page of pages) {
    const promoted = await loadPromoted(site, features, page.doc, upcoming);
    // With no meeting to promote the section is not shown at all, so there is nothing to refresh.
    if (promoted && !noteIsCurrent(page.doc.noteFor, noteStamp(promoted))) old.push(page.id);
  }
  return old;
}

/** "Search and share text" on the Landing pages screen: the two fields, into the draft. */
export async function saveSearchText(input: { siteId: string; id: string; seoTitle: string; seoDescription: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const existing = await lockedRow(tx, input.id);
    const doc = readDoc(existing.draft);
    const next = readDoc({ ...doc, copy: { ...doc.copy, seoTitle: input.seoTitle, seoDescription: input.seoDescription } });
    await tx.update(schema.landingPages).set({ draft: next, updatedAt: new Date() }).where(eq(schema.landingPages.id, existing.id));
  });
}

/** "Publish page": makes the saved draft what visitors see. A page that moves to a new page name keeps its old address, which leads to the new one. */
export async function publishLandingPage(input: { siteId: string; id: string; actorUserId: string }): Promise<{ slug: string }> {
  try {
    return await siteDb(input.siteId, async (tx) => {
      const existing = await lockedRow(tx, input.id);
      const doc = readDoc(existing.draft);
      const errors = { ...(await privateNameProblems(tx, doc)), ...publishProblems(doc) };
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, input.id);
      if (taken) errors.slug = taken;
      if (Object.keys(errors).length > 0) throw new LandingError("Not published yet. Check the fields marked below.", errors);
      const now = new Date();
      // The address visitors used until now: the last published copy's, whether or not the page is up today.
      const live = existing.published ? readDoc(existing.published).slug || existing.slug : null;
      await tx
        .update(schema.landingPages)
        .set({
          status: "published",
          published: doc,
          slug: doc.slug,
          previousSlugs: previousAfterPublish(existing.previousSlugs, live, doc.slug),
          publishedAt: now,
          publishedByUserId: input.actorUserId,
          updatedAt: now,
        })
        .where(eq(schema.landingPages.id, input.id));
      await tx.delete(schema.landingPageDeletions).where(eq(schema.landingPageDeletions.slug, doc.slug));
      await recordAudit(
        {
          siteId: input.siteId,
          actorUserId: input.actorUserId,
          action: "landing.published",
          targetType: "landing_page",
          targetId: input.id,
          metadata: { slug: doc.slug, ...(live && live !== doc.slug ? { movedFrom: live } : {}) },
        },
        tx,
      );
      return { slug: doc.slug };
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new LandingError("Not published yet. Check the fields marked below.", { slug: SLUG_TAKEN });
    throw error;
  }
}

/** "Take down": visitors can no longer open the page. Its draft and its counts are kept. */
export async function unpublishLandingPage(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.landingPages)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(schema.landingPages.id, input.id), eq(schema.landingPages.status, "published")))
      .returning({ id: schema.landingPages.id, draft: schema.landingPages.draft });
    if (updated.length === 0) return;
    const drafted = readDoc(updated[0].draft).slug;
    if (drafted && !(await takenNames(tx, input.id)).has(drafted)) {
      await tx.update(schema.landingPages).set({ slug: drafted }).where(eq(schema.landingPages.id, input.id));
    }
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "landing.unpublished", targetType: "landing_page", targetId: input.id }, tx);
  });
}

/** Removes a page and records its deleted slug so old links redirect to the site's main address. The people who asked for an interview from it stay on the board. */
export async function removeLandingPage(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx
      .delete(schema.landingPages)
      .where(eq(schema.landingPages.id, input.id))
      .returning({ slug: schema.landingPages.slug, published: schema.landingPages.published, previous: schema.landingPages.previousSlugs });
    if (removed.length === 0) return;
    // Its old addresses too: links to them led to the page until now.
    const slugs = new Set<string>([removed[0].slug, ...removed[0].previous]);
    if (removed[0].published) {
      const publishedSlug = readDoc(removed[0].published).slug;
      if (publishedSlug && SLUG.test(publishedSlug)) slugs.add(publishedSlug);
    }
    const now = new Date();
    for (const slug of slugs) {
      await tx
        .insert(schema.landingPageDeletions)
        .values({ siteId: input.siteId, slug, deletedByUserId: input.actorUserId, deletedAt: now })
        .onConflictDoUpdate({
          target: [schema.landingPageDeletions.siteId, schema.landingPageDeletions.slug],
          set: { deletedByUserId: input.actorUserId, deletedAt: now },
        });
    }
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "landing.removed", targetType: "landing_page", targetId: input.id, metadata: { slug: removed[0].slug } },
      tx,
    );
  });
}

/* ------------------------------------------------------------------ what visitors see */

export type PublicLanding = { id: string; slug: string; doc: LandingDoc };

const SLUG = /^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/;

/**
 * The page at /for/<page name>, or null when visitors have nothing to see
 * there: no such page on this site, or it has not been published. The
 * caller checks the feature switch.
 */
export async function loadPublicLanding(siteId: string, slug: string): Promise<PublicLanding | null> {
  if (!SLUG.test(slug)) return null;
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select()
      .from(schema.landingPages)
      .where(and(eq(schema.landingPages.slug, slug), eq(schema.landingPages.status, "published")))
      .limit(1),
  );
  const page = rows[0];
  return page ? { id: page.id, slug: page.slug, doc: readDoc(page.published) } : null;
}

/**
 * True when a landing page at /for/<slug> was deleted on this site and
 * no current landing page (draft or published) uses that slug.
 */
export async function isDeletedLandingSlug(siteId: string, slug: string): Promise<boolean> {
  if (!SLUG.test(slug)) return false;
  return siteDb(siteId, async (tx) => {
    const [deleted, active] = await Promise.all([
      tx
        .select({ slug: schema.landingPageDeletions.slug })
        .from(schema.landingPageDeletions)
        .where(eq(schema.landingPageDeletions.slug, slug))
        .limit(1),
      tx
        .select({ id: schema.landingPages.id })
        .from(schema.landingPages)
        .where(eq(schema.landingPages.slug, slug))
        .limit(1),
    ]);
    return deleted.length > 0 && active.length === 0;
  });
}

/**
 * The feeds the site's landing pages read for themselves, drafts
 * included. What those feeds last said is kept with the front page's
 * (`site_feed_cache`), so the front page's clean-up asks here first.
 */
export async function ownFeedUrls(siteId: string): Promise<string[]> {
  const rows = await siteDb(siteId, (tx) => tx.select({ draft: schema.landingPages.draft, published: schema.landingPages.published }).from(schema.landingPages));
  const urls = new Set<string>();
  for (const row of rows) {
    for (const stored of [row.draft, row.published]) {
      if (!stored) continue;
      const { articles } = readDoc(stored);
      if (articles.source === "own" && articles.url) urls.add(articles.url);
    }
  }
  return [...urls];
}

/** The site's published pages, for its sitemap: each page name, and when it was last published. */
export async function publishedLandingPages(siteId: string): Promise<{ slug: string; publishedAt: Date | null }[]> {
  return siteDb(siteId, (tx) =>
    tx
      .select({ slug: schema.landingPages.slug, publishedAt: schema.landingPages.publishedAt })
      .from(schema.landingPages)
      .where(eq(schema.landingPages.status, "published"))
      .orderBy(asc(schema.landingPages.slug)),
  );
}

/** The draft of a page as visitors would see it, for the private preview. */
export async function loadLandingPreview(siteId: string, id: string): Promise<PublicLanding | null> {
  const rows = await siteDb(siteId, (tx) => tx.select().from(schema.landingPages).where(eq(schema.landingPages.id, id)).limit(1));
  const page = rows[0];
  if (!page) return null;
  const doc = readDoc(page.draft);
  return { id: page.id, slug: doc.slug || page.slug, doc };
}

/** One visit to a published page. Nothing about the visitor is kept. */
export async function countVisit(siteId: string, id: string): Promise<void> {
  await siteDb(siteId, (tx) =>
    tx
      .update(schema.landingPages)
      .set({ visits: sql`${schema.landingPages.visits} + 1` })
      .where(and(eq(schema.landingPages.id, id), eq(schema.landingPages.status, "published"))),
  );
}

/**
 * A CEO interview request arrived from a landing page: counts the click
 * and gives the page's industry, for "Landing page · Manufacturing".
 * Null, and nothing counted, when no published page has that page name.
 */
export async function landingInterviewSource(siteId: string, slug: string): Promise<string | null> {
  if (!SLUG.test(slug)) return null;
  const updated = await siteDb(siteId, (tx) =>
    tx
      .update(schema.landingPages)
      .set({ interviewClicks: sql`${schema.landingPages.interviewClicks} + 1` })
      .where(and(eq(schema.landingPages.slug, slug), eq(schema.landingPages.status, "published")))
      .returning({ published: schema.landingPages.published }),
  );
  return updated[0] ? readDoc(updated[0].published).industry || null : null;
}

/**
 * The group behind a published landing page, as visitors may see it: the
 * site's first group of the page's type. A CEO interview asked for from
 * the page goes to that group's chairs.
 */
export async function landingGroup(siteId: string, slug: string): Promise<PublicGroup | null> {
  if (!SLUG.test(slug)) return null;
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ published: schema.landingPages.published })
      .from(schema.landingPages)
      .where(and(eq(schema.landingPages.slug, slug), eq(schema.landingPages.status, "published")))
      .limit(1),
  );
  if (!rows[0]) return null;
  return loadPublicGroupFor(siteId, { programId: readDoc(rows[0].published).programId });
}
