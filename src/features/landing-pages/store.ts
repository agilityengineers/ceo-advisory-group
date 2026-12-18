import "server-only";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { PLACEMENT_LABEL } from "@/features/front-page/settings";
import { loadFrontPage } from "@/features/front-page/store";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { upcomingMeetings } from "@/features/meetings/store";
import { formatDay } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import type { SiteContext } from "@/server/auth/guards";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { aiWriter, type AiWriteRequest } from "@/server/services/ai-writers";
import type { SiteRecord } from "@/server/tenancy/sites";
import { aiKeyFor } from "./keys";
import { buildPrompt, standInCopy, SYSTEM_PROMPT, type PromptFacts } from "./prompt";
import {
  aiCopyShape,
  applyEdit,
  checkAiCopy,
  draftProblems,
  firstName,
  pageTitle,
  PROVIDER_INFO,
  publishProblems,
  readDoc,
  sameDoc,
  sizeText,
  suggestSlug,
  type EditInput,
  type GenerateInput,
  type LandingCopy,
  type LandingDoc,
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
};

async function programNames(tx: SiteTx): Promise<Map<string, string>> {
  const rows = await tx.select({ id: schema.programs.id, short: schema.programs.short }).from(schema.programs);
  return new Map(rows.map((row) => [row.id, row.short]));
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
      return {
        id: row.id,
        title: pageTitle(draft),
        slug: row.slug,
        audience: [programs.get(draft.programId) ?? "", sizeText(draft)].filter(Boolean).join(" · "),
        status: row.status,
        hasChanges: row.status === "published" && !sameDoc(draft, readDoc(row.published)),
        visits: row.visits,
        interviewClicks: row.interviewClicks,
        seoTitle: draft.copy.seoTitle,
        seoDescription: draft.copy.seoDescription,
      };
    });
  });
}

/* ------------------------------------------------------------------ generating a draft */

const INVALID = "The AI's draft did not pass our checks, so nothing was saved. Try again.";

/** Every page name in use on the site, as an address or in a draft, leaving one page out. */
async function takenNames(tx: SiteTx, exceptId: string | null): Promise<Set<string>> {
  const rows = await tx
    .select({ slug: schema.landingPages.slug, draft: schema.landingPages.draft })
    .from(schema.landingPages)
    .where(exceptId ? ne(schema.landingPages.id, exceptId) : undefined);
  const taken = new Set<string>();
  for (const row of rows) {
    taken.add(row.slug);
    const drafted = readDoc(row.draft).slug;
    if (drafted) taken.add(drafted);
  }
  return taken;
}

/** Who is generating: the screen's own check has already been made; this makes it again. */
export type GenerateActor = Pick<SiteContext, "site" | "viewer" | "can">;

/**
 * Asks the AI for a draft, with the chair's key, and checks what comes
 * back: the right shape, plain text, within length. A draft that fails
 * the check is asked for once more, then refused. Only a draft that
 * passes is saved, as a draft. Returns the new page's id.
 */
export async function generateLandingPage(context: GenerateActor, input: GenerateInput): Promise<string> {
  const { site } = context;
  if (!context.can("landing_pages.edit")) throw new LandingError("Landing pages are not switched on for your site.");
  const key = await aiKeyFor(site.id, input.provider);
  if (!key) {
    throw new LandingError(`Connect your ${PROVIDER_INFO[input.provider].keyLabel} under AI connection first, or choose the other AI model.`, {
      provider: "This AI model is not connected.",
    });
  }
  const program: ProgramRow | undefined = (
    await siteDb(site.id, (tx) =>
      tx
        .select()
        .from(schema.programs)
        .where(and(eq(schema.programs.id, input.programId), eq(schema.programs.hasProgram, true)))
        .limit(1),
    )
  )[0];
  if (!program) throw new LandingError("Nothing was generated yet. Check the fields marked below.", { programId: "Choose a group type." });
  if (input.meetingMode === "specific" && !input.meetingId) {
    throw new LandingError("Nothing was generated yet. Check the fields marked below.", { meetingId: "Choose the meeting to promote." });
  }

  // The chairs as visitors see them on the site: one, or two co-chairs.
  const { view } = await loadFrontPageView(site, "published", PUBLIC_LINKS, { articles: false });
  const facts: PromptFacts = {
    industry: input.industry,
    area: input.area,
    revenue: input.revenue,
    employees: input.employees,
    angle: input.angle,
    program: { name: program.name, who: program.who, format: program.format },
    chairFirstNames: view.chairs.map((chair) => firstName(chair.name)).filter(Boolean).join(" or "),
    siteName: site.name,
  };
  const request: AiWriteRequest = {
    system: SYSTEM_PROMPT,
    prompt: buildPrompt(facts),
    schemaName: "landing_page",
    shape: aiCopyShape,
    standIn: () => standInCopy(facts),
  };

  const writer = aiWriter(input.provider, key);
  let copy: LandingCopy | null = null;
  for (let attempt = 0; attempt < 2 && !copy; attempt += 1) {
    const answer = await writer.write(request);
    if (!answer.ok) {
      // Only a draft that came back in the wrong shape is worth asking for again.
      if (answer.failure === "invalid") continue;
      throw new LandingError(answer.message);
    }
    const checked = checkAiCopy(answer.output);
    if (checked.ok) copy = checked.copy;
  }
  if (!copy) throw new LandingError(INVALID);

  const draft: LandingDoc = readDoc({
    industry: input.industry,
    programId: program.id,
    area: input.area,
    revenue: input.revenue,
    employees: input.employees,
    angle: input.angle,
    provider: input.provider,
    meeting: { mode: input.meetingMode, meetingId: input.meetingMode === "specific" ? input.meetingId : "" },
    sections: { challenges: true, chair: true, videos: true, faq: true },
    copy,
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
        metadata: { slug: doc.slug, provider: input.provider, industry: input.industry },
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

/** Save: the review screen's edits go into the draft. Visitors see them once the page is published. */
export async function saveLandingPage(input: { siteId: string; id: string; values: EditInput; actorUserId: string }): Promise<void> {
  try {
    await siteDb(input.siteId, async (tx) => {
      const existing = await lockedRow(tx, input.id);
      const doc = applyEdit(readDoc(existing.draft), input.values);
      const errors = draftProblems(doc);
      if (!errors.slug && (await takenNames(tx, input.id)).has(doc.slug)) errors.slug = SLUG_TAKEN;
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

/** "Search and share text" on the Landing pages screen: the two fields, into the draft. */
export async function saveSearchText(input: { siteId: string; id: string; seoTitle: string; seoDescription: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const existing = await lockedRow(tx, input.id);
    const doc = readDoc(existing.draft);
    const next = readDoc({ ...doc, copy: { ...doc.copy, seoTitle: input.seoTitle, seoDescription: input.seoDescription } });
    await tx.update(schema.landingPages).set({ draft: next, updatedAt: new Date() }).where(eq(schema.landingPages.id, existing.id));
  });
}

/** "Publish page": makes the saved draft what visitors see. */
export async function publishLandingPage(input: { siteId: string; id: string; actorUserId: string }): Promise<{ slug: string }> {
  try {
    return await siteDb(input.siteId, async (tx) => {
      const existing = await lockedRow(tx, input.id);
      const doc = readDoc(existing.draft);
      const errors = publishProblems(doc);
      if (!errors.slug && (await takenNames(tx, input.id)).has(doc.slug)) errors.slug = SLUG_TAKEN;
      if (Object.keys(errors).length > 0) throw new LandingError("Not published yet. Check the fields marked below.", errors);
      const now = new Date();
      await tx
        .update(schema.landingPages)
        .set({ status: "published", published: doc, slug: doc.slug, publishedAt: now, publishedByUserId: input.actorUserId, updatedAt: now })
        .where(eq(schema.landingPages.id, input.id));
      await recordAudit(
        { siteId: input.siteId, actorUserId: input.actorUserId, action: "landing.published", targetType: "landing_page", targetId: input.id, metadata: { slug: doc.slug } },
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

/** Removes a page. The people who asked for an interview from it stay on the board. */
export async function removeLandingPage(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx.delete(schema.landingPages).where(eq(schema.landingPages.id, input.id)).returning({ slug: schema.landingPages.slug });
    if (removed.length === 0) return;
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
