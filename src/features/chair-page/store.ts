import "server-only";
import { and, asc, eq, inArray, ne, notInArray } from "drizzle-orm";
import { findVideo, keepVideoPicture, UNREADABLE_VIDEO, type FoundVideo } from "@/features/front-page/video-lookup";
import { parseVideoInput, watchUrl } from "@/features/front-page/videos";
import { recordAudit } from "@/server/audit";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import type { ChairPageVideo } from "@/server/db/schema";
import { publicFilePath, saveUpload } from "@/server/files";
import { webLink } from "./links";
import {
  freePageName,
  joinName,
  MAX_EXPERIENCE,
  pageNameProblem,
  splitName,
  suggestPageName,
  type ChairPageInput,
  type LinkTarget,
  type MainButton,
  type Mode,
} from "./rules";

/**
 * A chair's page: what the Chair page screen shows and saves, and what
 * visitors get at /chair/<page name>.
 *
 * One page per chair or co-chair, always reached through the site's own
 * door, so a member or page name from another site finds nothing. The
 * chair's name, city, photo and Vistage link are read from and written to
 * their profile: the same fields Profile & integrations edits.
 */

export class ChairPageError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "ChairPageError";
    this.errors = errors;
  }
}

export type ProgramOption = { id: string; short: string };

export type GroupView = {
  id: string;
  name: string;
  programId: string | null;
  customType: string;
  /** The type as shown: the program's short name, or what the chair typed. */
  type: string;
  description: string;
  linksTo: LinkTarget;
};

export type ChairPageSetup = {
  memberId: string;
  /** True once this chair's page has been saved. Until then nothing links to it. */
  saved: boolean;
  mode: Mode;
  /** The stored page name, or a suggestion made from the chair's name. */
  slug: string;
  name: string;
  cityState: string;
  photoUrl: string | null;
  vistageUrl: string;
  tagline: string;
  story: string;
  approach: string;
  experience: string[];
  groups: GroupView[];
  showVideo: boolean;
  /** The stored video as a link, for the field. */
  videoLink: string;
  videoTitle: string;
  showQuote: boolean;
  quoteText: string;
  quoteName: string;
  quoteTitle: string;
  quoteCompany: string;
  showVistageLink: boolean;
  mainButton: MainButton;
};

const CHAIR_ROLES = ["chair", "co_chair"] as const;

/** The Vistage programs a group can belong to, in the platform's order. */
export async function loadPrograms(siteId: string): Promise<ProgramOption[]> {
  return siteDb(siteId, (tx) =>
    tx
      .select({ id: schema.programs.id, short: schema.programs.short })
      .from(schema.programs)
      .where(eq(schema.programs.hasProgram, true))
      .orderBy(asc(schema.programs.sort)),
  );
}

async function groupsOf(tx: SiteTx, memberId: string): Promise<GroupView[]> {
  const rows = await tx
    .select({ group: schema.groups, short: schema.programs.short })
    .from(schema.groups)
    .leftJoin(schema.programs, eq(schema.programs.id, schema.groups.programId))
    .where(eq(schema.groups.memberId, memberId))
    .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt));
  return rows.map(({ group, short }) => ({
    id: group.id,
    name: group.name,
    programId: group.programId,
    customType: group.customType ?? "",
    type: short ?? group.customType ?? "",
    description: group.description ?? "",
    linksTo: group.linksTo,
  }));
}

/** One active chair or co-chair of the site with their profile, photo and page. */
async function chairRow(tx: SiteTx, memberId: string) {
  const rows = await tx
    .select({
      memberId: schema.siteMembers.id,
      userFirst: schema.users.firstName,
      userLast: schema.users.lastName,
      profile: schema.chairProfiles,
      photo: schema.files,
      page: schema.chairPages,
    })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .leftJoin(schema.files, eq(schema.files.id, schema.chairProfiles.photoFileId))
    .leftJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
    .where(
      and(
        eq(schema.siteMembers.id, memberId),
        eq(schema.siteMembers.status, "active"),
        inArray(schema.siteMembers.role, [...CHAIR_ROLES]),
      ),
    )
    .limit(1);
  return rows[0] ?? null;
}

type ChairRow = NonNullable<Awaited<ReturnType<typeof chairRow>>>;

const nameOf = (row: Pick<ChairRow, "profile" | "userFirst" | "userLast">) =>
  joinName(row.profile?.firstName, row.profile?.lastName) || joinName(row.userFirst, row.userLast);

async function takenPageNames(tx: SiteTx, exceptMemberId: string): Promise<Set<string>> {
  const rows = await tx
    .select({ slug: schema.chairPages.slug })
    .from(schema.chairPages)
    .where(ne(schema.chairPages.memberId, exceptMemberId));
  return new Set(rows.map((row) => row.slug));
}

/** What the Chair page screen shows for one chair. Null when they are not a chair of this site. */
export async function loadChairPageSetup(siteId: string, memberId: string): Promise<ChairPageSetup | null> {
  return siteDb(siteId, async (tx) => {
    const row = await chairRow(tx, memberId);
    if (!row) return null;
    const { profile, photo, page } = row;
    const name = nameOf(row);
    const vistageUrl = webLink(profile?.vistageUrl);
    return {
      memberId,
      saved: Boolean(page),
      mode: page?.mode ?? "own",
      slug: page?.slug ?? (name ? freePageName(suggestPageName(name), await takenPageNames(tx, memberId)) : ""),
      name,
      cityState: profile?.cityState ?? "",
      photoUrl: photo && photo.visibility === "public" ? publicFilePath(photo) : null,
      vistageUrl,
      tagline: page?.tagline ?? "",
      story: page?.story ?? "",
      approach: page?.approach ?? "",
      experience: page?.experience ?? [],
      groups: await groupsOf(tx, memberId),
      showVideo: page?.showVideo ?? false,
      videoLink: page?.video ? watchUrl(page.video) : "",
      videoTitle: page?.video?.title ?? "",
      showQuote: page?.showQuote ?? false,
      quoteText: page?.quoteText ?? "",
      quoteName: page?.quoteName ?? "",
      quoteTitle: page?.quoteTitle ?? "",
      quoteCompany: page?.quoteCompany ?? "",
      // A chair who came with a Vistage link starts with its button showing.
      showVistageLink: page?.showVistageLink ?? Boolean(vistageUrl),
      mainButton: page?.mainButton ?? "interview",
    };
  });
}

const sameVideo = (a: Pick<ChairPageVideo, "provider" | "videoId" | "hash">, b: Pick<ChairPageVideo, "provider" | "videoId" | "hash">) =>
  a.provider === b.provider && a.videoId === b.videoId && (a.hash ?? "") === (b.hash ?? "");

/**
 * "Save". There is no draft: what is stored here is what visitors see.
 *
 * With "The page Vistage provides" chosen, only that choice and the link
 * are saved; the page built here is kept as it was, for a change of mind.
 */
export async function saveChairPage(input: {
  siteId: string;
  values: ChairPageInput;
  photo?: File | null;
  actorUserId: string;
}): Promise<void> {
  const { siteId, values, actorUserId } = input;
  const { memberId } = values;
  const own = values.mode === "own";
  const empty = (value: string) => value || null;

  // The video site is asked before the page is locked for the save, and only for a video that changed.
  let found: FoundVideo | null = null;
  const typedVideo = own && values.showVideo ? values.videoLink.trim() : "";
  if (typedVideo) {
    const parsed = parseVideoInput(typedVideo);
    if (!parsed) throw new ChairPageError("Nothing was saved yet. Check the video link.", { videoLink: UNREADABLE_VIDEO });
    const stored = await siteDb(siteId, (tx) =>
      tx.select({ video: schema.chairPages.video }).from(schema.chairPages).where(eq(schema.chairPages.memberId, memberId)).limit(1),
    );
    if (!stored[0]?.video || !sameVideo(stored[0].video, parsed)) found = await findVideo(typedVideo);
  }

  try {
    await siteDb(siteId, async (tx) => {
      const row = await chairRow(tx, memberId);
      if (!row) throw new ChairPageError("That chair is not part of this site.");
      const { profile, page } = row;
      const currentName = nameOf(row);
      const taken = await takenPageNames(tx, memberId);
      const now = new Date();

      const profileFields: Partial<typeof schema.chairProfiles.$inferInsert> = {
        vistageUrl: empty(values.vistageUrl),
        updatedAt: now,
      };

      if (!own) {
        const slug = page?.slug ?? freePageName(suggestPageName(currentName), taken);
        await tx
          .insert(schema.chairPages)
          .values({ siteId, memberId, mode: "vistage", slug, showVistageLink: Boolean(values.vistageUrl), updatedByUserId: actorUserId })
          .onConflictDoUpdate({
            target: schema.chairPages.memberId,
            set: { mode: "vistage", updatedByUserId: actorUserId, updatedAt: now },
          });
      } else {
        const errors: Record<string, string> = {};
        if (!values.name) errors.name = "Enter your name. It is the heading of your page.";
        const slugProblem = pageNameProblem(values.slug);
        if (slugProblem) errors.slug = slugProblem;
        else if (taken.has(values.slug)) errors.slug = "Another chair on this site already uses that page name. Choose another.";

        Object.assign(errors, await groupTypeProblems(tx, values.groups));
        if (Object.keys(errors).length > 0) {
          throw new ChairPageError("Nothing was saved yet. Check the fields marked below.", errors);
        }

        // The same fields as Profile & integrations. A name is only split
        // again when it was changed here, so a first name of two words stays whole.
        if (values.name !== currentName) Object.assign(profileFields, splitName(values.name));
        profileFields.cityState = empty(values.cityState);
        if (input.photo && input.photo.size > 0) {
          const saved = await saveUpload({ siteId, purpose: "profile_photo", file: input.photo, uploadedByUserId: actorUserId, db: tx });
          profileFields.photoFileId = saved.id;
        }

        let video = page?.video ?? null;
        if (found) {
          video = {
            provider: found.provider,
            videoId: found.videoId,
            ...(found.hash ? { hash: found.hash } : {}),
            title: found.title,
            channel: found.channel,
            thumbnail: await keepVideoPicture(tx, { siteId, userId: actorUserId, video: found }),
          };
        } else if (values.showVideo && !typedVideo) {
          // The link was cleared while the video was switched on.
          video = null;
        }

        const fields = {
          mode: "own" as const,
          slug: values.slug,
          tagline: empty(values.tagline),
          story: empty(values.story),
          approach: empty(values.approach),
          experience: values.experience.filter(Boolean).slice(0, MAX_EXPERIENCE),
          showVideo: values.showVideo,
          video,
          showQuote: values.showQuote,
          quoteText: empty(values.quoteText),
          quoteName: empty(values.quoteName),
          quoteTitle: empty(values.quoteTitle),
          quoteCompany: empty(values.quoteCompany),
          showVistageLink: values.showVistageLink,
          mainButton: values.mainButton,
          updatedByUserId: actorUserId,
          updatedAt: now,
        };
        await tx
          .insert(schema.chairPages)
          .values({ siteId, memberId, ...fields })
          .onConflictDoUpdate({ target: schema.chairPages.memberId, set: fields });

        await saveGroups(tx, siteId, memberId, values.groups);
      }

      if (profile) {
        await tx.update(schema.chairProfiles).set(profileFields).where(eq(schema.chairProfiles.memberId, memberId));
      } else {
        await tx.insert(schema.chairProfiles).values({ siteId, memberId, ...profileFields });
      }

      await recordAudit(
        {
          siteId,
          actorUserId,
          action: "chair_page.saved",
          targetType: "member",
          targetId: memberId,
          metadata: { mode: values.mode, ...(own ? { slug: values.slug } : {}) },
        },
        tx,
      );
    });
  } catch (error) {
    // Two chairs saving the same page name at the same moment: the database keeps the first.
    if (isUniqueViolation(error, "chair_pages_site_slug_key")) {
      throw new ChairPageError("Nothing was saved yet. Check the fields marked below.", {
        slug: "Another chair on this site already uses that page name. Choose another.",
      });
    }
    throw error;
  }
}

function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === "23505" && candidate.constraint === constraint) return true;
    current = candidate.cause;
  }
  return false;
}

/** A group needs a type: one of the Vistage programs, or one the chair typed. Problems are named by row. */
async function groupTypeProblems(tx: SiteTx, groups: ChairPageInput["groups"]): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  const programIds = [...new Set(groups.flatMap((group) => (group.programId ? [group.programId] : [])))];
  const programs = programIds.length
    ? await tx
        .select({ id: schema.programs.id })
        .from(schema.programs)
        .where(and(inArray(schema.programs.id, programIds), eq(schema.programs.hasProgram, true)))
    : [];
  const known = new Set(programs.map((program) => program.id));
  groups.forEach((group, index) => {
    if (group.programId ? !known.has(group.programId) : !group.customType) {
      errors[`groups.${index}`] = `Choose a type for ${group.name}.`;
    }
  });
  return errors;
}

/** The groups one chair leads, in their own order. Empty when they are not a chair of this site. */
export async function loadChairGroups(siteId: string, memberId: string): Promise<GroupView[]> {
  return siteDb(siteId, (tx) => groupsOf(tx, memberId));
}

/**
 * Saves one chair's list of groups and nothing else of their chair page:
 * the list Get started asks for before a chair has a page. Like the Chair
 * page screen's own Save, it is live at once, and the stored list is made
 * to match the one sent. Returns the list as stored, with each group's id.
 */
export async function saveChairGroups(input: {
  siteId: string;
  memberId: string;
  groups: ChairPageInput["groups"];
  actorUserId: string;
}): Promise<GroupView[]> {
  const { siteId, memberId, groups, actorUserId } = input;
  return siteDb(siteId, async (tx) => {
    const row = await chairRow(tx, memberId);
    if (!row) throw new ChairPageError("That chair is not part of this site.");
    const errors = await groupTypeProblems(tx, groups);
    if (Object.keys(errors).length > 0) {
      throw new ChairPageError("Nothing was saved yet. Check the groups marked below.", errors);
    }
    await saveGroups(tx, siteId, memberId, groups);
    await recordAudit(
      { siteId, actorUserId, action: "chair_groups.saved", targetType: "member", targetId: memberId, metadata: { groups: groups.length } },
      tx,
    );
    return groupsOf(tx, memberId);
  });
}

/** Makes the chair's stored groups match the list on the screen: same order, new ones added, missing ones removed. */
async function saveGroups(tx: SiteTx, siteId: string, memberId: string, groups: ChairPageInput["groups"]) {
  const kept = groups.flatMap((group) => (group.id ? [group.id] : []));
  await tx
    .delete(schema.groups)
    .where(kept.length ? and(eq(schema.groups.memberId, memberId), notInArray(schema.groups.id, kept)) : eq(schema.groups.memberId, memberId));

  for (const [sort, group] of groups.entries()) {
    const fields = {
      name: group.name,
      programId: group.programId,
      customType: group.programId ? null : group.customType,
      description: group.description || null,
      linksTo: group.linksTo,
      sort,
      updatedAt: new Date(),
    };
    if (group.id) {
      // Another chair's group, or another site's, matches nothing here.
      const updated = await tx
        .update(schema.groups)
        .set(fields)
        .where(and(eq(schema.groups.id, group.id), eq(schema.groups.memberId, memberId)))
        .returning({ id: schema.groups.id });
      if (updated.length > 0) continue;
    }
    await tx.insert(schema.groups).values({ siteId, memberId, ...fields });
  }
}

/* ------------------------------------------------------------------ what visitors see */

export type PublicChairPage = {
  memberId: string;
  slug: string;
  name: string;
  /** For "About Clarence" and "Hear from Clarence". */
  firstName: string;
  cityState: string;
  phone: string;
  photoUrl: string | null;
  tagline: string;
  story: string;
  approach: string;
  experience: string[];
  groups: GroupView[];
  /** Null when the video is switched off or no video was given. */
  video: ChairPageVideo | null;
  /** Null when the quote is switched off or empty. */
  quote: { text: string; name: string; title: string; company: string } | null;
  /** The chair's page on vistage.com, when "Also link to my Vistage page" is on and a link was given. */
  vistageUrl: string;
  mainButton: MainButton;
};

/**
 * The chair page at /chair/<page name>, or null when there is none: no
 * such page on this site, the chair chose the page Vistage provides, or
 * they are no longer a chair here. The caller checks the feature switch.
 */
export async function loadPublicChairPage(siteId: string, slug: string): Promise<PublicChairPage | null> {
  if (pageNameProblem(slug)) return null;
  return siteDb(siteId, async (tx) => {
    const found = await tx
      .select({ memberId: schema.chairPages.memberId })
      .from(schema.chairPages)
      .where(and(eq(schema.chairPages.slug, slug), eq(schema.chairPages.mode, "own")))
      .limit(1);
    if (!found[0]) return null;
    const row = await chairRow(tx, found[0].memberId);
    if (!row?.page) return null;
    const { profile, photo, page } = row;
    const name = nameOf(row);
    if (!name) return null;
    const quoteText = (page.quoteText ?? "").trim();
    return {
      memberId: row.memberId,
      slug: page.slug,
      name,
      firstName: (profile?.firstName ?? "").trim() || splitName(name).firstName,
      cityState: (profile?.cityState ?? "").trim(),
      phone: (profile?.phone ?? "").trim(),
      photoUrl: photo && photo.visibility === "public" ? publicFilePath(photo) : null,
      tagline: page.tagline ?? "",
      story: page.story ?? "",
      approach: page.approach ?? "",
      experience: page.experience.filter(Boolean),
      groups: await groupsOf(tx, row.memberId),
      video: page.showVideo ? page.video : null,
      quote:
        page.showQuote && quoteText
          ? { text: quoteText, name: page.quoteName ?? "", title: page.quoteTitle ?? "", company: page.quoteCompany ?? "" }
          : null,
      vistageUrl: page.showVistageLink ? webLink(profile?.vistageUrl) : "",
      mainButton: page.mainButton,
    };
  });
}
