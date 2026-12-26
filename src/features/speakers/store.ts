import "server-only";
import { toPublicGroup } from "@/features/groups/public";
import { siteGroups } from "@/features/groups/store";
import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import { freePageName } from "@/features/chair-page/rules";
import { findVideo, keepVideoPicture, UNREADABLE_VIDEO, type FoundVideo } from "@/features/front-page/video-lookup";
import { parseVideoInput, watchUrl } from "@/features/front-page/videos";
import { eventPath, readDoc as readEventDoc } from "@/features/events/rules";
import { meetingPath, readDoc as readMeetingDoc } from "@/features/meetings/rules";
import { upcomingMeetings } from "@/features/meetings/store";
import { formatDay, formatShortDay, formatTimeRange, todayIn } from "@/features/time/zones";
import { recordAudit } from "@/server/audit";
import { getSiteFeatures } from "@/server/features";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { publicFilePath, saveUpload, UploadError, type FileRecord } from "@/server/files";
import { randomKey } from "./access";
import {
  applySubmission,
  changedTalks,
  codeExpired,
  draftProblems,
  isEmptySubmission,
  lastDate,
  pendingParts,
  pickCurrent,
  publishProblems,
  readDoc,
  readSubmission,
  resourcePath,
  resourceState,
  resourceTypeFor,
  RESOURCE_TYPE_LABEL,
  sameDoc,
  speakerPath,
  speakerStatus,
  startingDoc,
  titleFromFilename,
  withoutParts,
  type Photo,
  type Resource,
  type ResourceState,
  type SpeakerDoc,
  type SpeakerInput,
  type SpeakerStatus,
  type SpeakerVideo,
  type Submission,
  type SubmissionPart,
  type Talk,
  type Timing,
} from "./rules";

/**
 * Speaker pages: what the Speakers screen lists, shows and saves, the
 * meetings each speaker is attached to, and what visitors get at
 * /speakers/<page name>.
 *
 * Save writes the draft; Publish copies it over what visitors see. The
 * meetings a speaker is attached to, and the speaker's access, take
 * effect as they are changed: they are links, not page content.
 */

export class SpeakerError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "SpeakerError";
    this.errors = errors;
  }
}

type Row = typeof schema.speakers.$inferSelect;
type Site = { id: string; timeZone: string };

const SLUG = /^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/;
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";
const SLUG_TAKEN = "Another speaker on this site already uses that page name. Choose another.";
const GONE = "That speaker is no longer on this site.";

function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === "23505" && candidate.constraint === constraint) return true;
    current = candidate.cause;
  }
  return false;
}

/* ------------------------------------------------------------------ where a speaker speaks */

/** A meeting or event a speaker is attached to, as the pages need it. */
export type Attachment = {
  id: string;
  speakerId: string;
  kind: "meeting" | "event";
  targetId: string;
  /** "Chief Executive group meeting", or a custom event's headline. */
  title: string;
  /** The group the meeting is for, for "Guest speaker · <group>". */
  groupName: string;
  programId: string | null;
  date: string;
  startTime: string;
  endTime: string;
  /** The venue or Zoom link the meeting page holds. Shown only when the chair switches Location on. */
  where: string;
  /** The page visitors can open, or null while it is not published. */
  href: string | null;
  published: boolean;
  talkId: string | null;
};

/**
 * The meetings and events speakers are attached to. A published meeting
 * or event is read from its published copy, so a speaker page only ever
 * shows what that page itself shows.
 */
export async function attachmentsOf(tx: SiteTx, speakerIds?: string[]): Promise<Attachment[]> {
  if (speakerIds && speakerIds.length === 0) return [];
  const rows = await tx
    .select({ attachment: schema.speakerAttachments, page: schema.meetingPages, program: schema.programs })
    .from(schema.speakerAttachments)
    .innerJoin(schema.meetingPages, eq(schema.meetingPages.id, schema.speakerAttachments.meetingPageId))
    .innerJoin(schema.programs, eq(schema.programs.id, schema.meetingPages.programId))
    .where(speakerIds ? inArray(schema.speakerAttachments.speakerId, speakerIds) : undefined)
    .orderBy(asc(schema.speakerAttachments.createdAt));
  // Speaker pages are public: a group is named by its public name, never its Vistage name or number.
  const groups = (await siteGroups(tx)).map(toPublicGroup);
  const meetings = rows.map(({ attachment, page, program }): Attachment => {
    const published = page.status === "published";
    const doc = readMeetingDoc(published ? page.published : page.draft);
    return {
      id: attachment.id,
      speakerId: attachment.speakerId,
      kind: "meeting",
      targetId: page.id,
      title: program.hasProgram ? `${program.short} group meeting` : doc.headline || "Meeting",
      groupName:
        (groups.find((group) => group.id === doc.groupId) ?? groups.find((group) => group.programId === program.id))?.title ??
        (program.hasProgram ? `${program.short} group` : doc.headline),
      programId: program.id,
      date: doc.date,
      startTime: doc.startTime,
      endTime: doc.endTime,
      where: doc.where,
      href: published ? meetingPath(page.slug) : null,
      published,
      talkId: attachment.talkId,
    };
  });
  const eventRows = await tx
    .select({ attachment: schema.speakerAttachments, event: schema.events })
    .from(schema.speakerAttachments)
    .innerJoin(schema.events, eq(schema.events.id, schema.speakerAttachments.eventId))
    .where(speakerIds ? inArray(schema.speakerAttachments.speakerId, speakerIds) : undefined)
    .orderBy(asc(schema.speakerAttachments.createdAt));
  // With Events switched off, nothing anywhere points at an event.
  const eventsOn = eventRows.length > 0 && (await getSiteFeatures(eventRows[0].attachment.siteId)).isOn("events");
  const events = (eventsOn ? eventRows : []).map(({ attachment, event }): Attachment => {
    const published = event.status === "published";
    const doc = readEventDoc(published ? event.published : event.draft);
    return {
      id: attachment.id,
      speakerId: attachment.speakerId,
      kind: "event",
      targetId: event.id,
      title: doc.name || "Event",
      groupName: doc.name || "Event",
      programId: null,
      date: doc.startDate,
      startTime: doc.startTime,
      endTime: doc.endTime,
      where: doc.where,
      href: published ? eventPath(event.slug) : null,
      published,
      talkId: attachment.talkId,
    };
  });
  return [...meetings, ...events];
}

/** The talk chosen for a meeting: the one picked, or the speaker's first talk when that one is gone. */
export function talkFor(doc: Pick<SpeakerDoc, "talks">, talkId: string | null | undefined): Talk | null {
  return doc.talks.find((talk) => talk.id === talkId) ?? doc.talks[0] ?? null;
}

/** "Mar 12, 2026 · Chief Executive group meeting". */
function dateLine(attachment: Pick<Attachment, "date" | "title">): string {
  return [formatShortDay(attachment.date), attachment.title].filter(Boolean).join(" · ");
}

/* ------------------------------------------------------------------ the Speakers screen */

export type SpeakerListItem = {
  id: string;
  name: string;
  role: string;
  talks: number;
  /** The Next date column, as printed. */
  next: string;
  status: SpeakerStatus;
  /** The speaker sent details that wait for the chair. */
  waitingForYou: boolean;
};

export async function listSpeakers(site: Site, now: Date = new Date()): Promise<SpeakerListItem[]> {
  return siteDb(site.id, async (tx) => {
    const rows = await tx.select().from(schema.speakers).orderBy(desc(schema.speakers.createdAt));
    const attachments = await attachmentsOf(tx);
    const today = todayIn(site.timeZone, now);
    return rows.map((row) => {
      const draft = readDoc(row.draft);
      const mine = attachments.filter((attachment) => attachment.speakerId === row.id);
      const { current, timing } = pickCurrent(mine, today);
      return {
        id: row.id,
        name: draft.name,
        role: draft.role,
        talks: draft.talks.length,
        next: current ? (timing === "before" ? dateLine(current) : `Last spoke ${formatShortDay(current.date)}`) : "No date yet",
        status: speakerStatus({ status: row.status, accessOn: row.accessOn, hasCode: Boolean(row.accessCodeHash), submissionStatus: row.submissionStatus }),
        waitingForYou: row.submissionStatus === "sent",
      };
    });
  });
}

export type AttachmentRow = {
  id: string;
  title: string;
  /** "Meeting · Mar 12, 2026", noting a page visitors cannot open yet. */
  detail: string;
  talkId: string | null;
};

/** A meeting or event a speaker can be attached to. A meeting has one speaker; an event can have several. */
export type MeetingChoice = { id: string; kind: "meeting" | "event"; label: string; takenBy: string | null };

export type SpeakerSetup = {
  id: string;
  status: "draft" | "published";
  draft: SpeakerDoc;
  /** The video's link, for the link field. */
  videoLink: string;
  liveSlug: string;
  hasChanges: boolean;
  membersKey: string;
  access: {
    on: boolean;
    hasCode: boolean;
    codeSetAt: string | null;
    lockedUntil: string | null;
    /** Where the chair last emailed the speaker's link, and when. For the chair's screen only. */
    emailedTo: string;
    emailedAt: string | null;
  };
  attachments: AttachmentRow[];
  /** "Used at" for each talk, by talk id. */
  usedAt: Record<string, string>;
  /** What the speaker sent, while it waits for the chair. */
  submission: { sentAt: string | null; parts: SubmissionPart[]; talks: { id: string; title: string; isNew: boolean }[]; resources: Resource[]; videoLink: string; note: string } | null;
};

export async function loadSpeaker(site: Site, id: string, now: Date = new Date()): Promise<SpeakerSetup | null> {
  return siteDb(site.id, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1))[0];
    if (!row) return null;
    const draft = readDoc(row.draft);
    const attachments = await attachmentsOf(tx, [row.id]);
    const usedAt: Record<string, string> = {};
    for (const attachment of [...attachments].sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))) {
      const talk = talkFor(draft, attachment.talkId);
      if (talk && !usedAt[talk.id]) usedAt[talk.id] = [attachment.title, formatShortDay(attachment.date)].filter(Boolean).join(" · ");
    }
    const videoLink = draft.video ? watchUrl(draft.video) : "";
    const submission = readSubmission(row.submission);
    const parts = row.submissionStatus === "sent" ? pendingParts(draft, submission, videoLink) : [];
    return {
      id: row.id,
      status: row.status,
      draft,
      videoLink,
      liveSlug: row.slug,
      hasChanges: row.status === "published" && !sameDoc(draft, readDoc(row.published)),
      membersKey: row.membersKey,
      access: {
        on: row.accessOn,
        hasCode: Boolean(row.accessCodeHash),
        codeSetAt: row.accessCodeSetAt?.toISOString() ?? null,
        lockedUntil: row.accessLockedUntil && row.accessLockedUntil > now ? row.accessLockedUntil.toISOString() : null,
        emailedTo: row.contactEmail ?? "",
        emailedAt: row.linkEmailedAt?.toISOString() ?? null,
      },
      attachments: attachments.map((attachment) => ({
        id: attachment.id,
        title: attachment.title,
        detail: `${attachment.kind === "meeting" ? "Meeting" : "Event"} · ${formatShortDay(attachment.date) || "no date yet"}${attachment.published ? "" : " · not published"}`,
        talkId: talkFor(draft, attachment.talkId)?.id ?? null,
      })),
      usedAt,
      submission:
        parts.length > 0
          ? {
              sentAt: row.submissionSentAt?.toISOString() ?? null,
              parts,
              talks: changedTalks(draft, submission),
              resources: submission.resources.filter((resource) => !draft.resources.some((existing) => existing.id === resource.id)),
              videoLink: submission.videoLink,
              note: submission.note,
            }
          : null,
    };
  });
}

/** The site's published meeting pages and events a speaker can be attached to, soonest first, each meeting with the speaker it already has. */
export async function meetingChoices(siteId: string): Promise<MeetingChoice[]> {
  return siteDb(siteId, async (tx) => {
    const pages = await tx
      .select({ page: schema.meetingPages, program: schema.programs })
      .from(schema.meetingPages)
      .innerJoin(schema.programs, eq(schema.programs.id, schema.meetingPages.programId))
      .where(eq(schema.meetingPages.status, "published"));
    const taken = await tx
      .select({ meetingPageId: schema.speakerAttachments.meetingPageId, draft: schema.speakers.draft })
      .from(schema.speakerAttachments)
      .innerJoin(schema.speakers, eq(schema.speakers.id, schema.speakerAttachments.speakerId))
      .where(eq(schema.speakerAttachments.kind, "meeting"));
    const meetings = pages.map(({ page, program }) => {
        const doc = readMeetingDoc(page.published);
        const title = program.hasProgram ? `${program.short} group meeting` : doc.headline || "Meeting";
        const owner = taken.find((row) => row.meetingPageId === page.id);
        return {
          id: page.id,
          kind: "meeting" as const,
          date: doc.date,
          label: [formatShortDay(doc.date), title].filter(Boolean).join(" · "),
          takenBy: owner ? readDoc(owner.draft).name || "another speaker" : null,
        };
      });
    const events = (await tx.select().from(schema.events).where(eq(schema.events.status, "published"))).map((event) => {
      const doc = readEventDoc(event.published);
      return { id: event.id, kind: "event" as const, date: doc.startDate, label: [formatShortDay(doc.startDate), doc.name || "Event"].filter(Boolean).join(" · "), takenBy: null };
    });
    return [...meetings, ...events]
      .sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"))
      .map(({ id, kind, label, takenBy }) => ({ id, kind, label, takenBy }));
  });
}

/** Every page name in use by the site's speakers, leaving one out. */
async function takenNames(tx: SiteTx, exceptId: string | null): Promise<Set<string>> {
  const rows = await tx
    .select({ slug: schema.speakers.slug, draft: schema.speakers.draft })
    .from(schema.speakers)
    .where(exceptId ? ne(schema.speakers.id, exceptId) : undefined);
  const taken = new Set<string>();
  for (const row of rows) {
    taken.add(row.slug);
    const drafted = readDoc(row.draft).slug;
    if (drafted) taken.add(drafted);
  }
  return taken;
}

export async function takenSpeakerNames(siteId: string, exceptId: string | null): Promise<string[]> {
  return siteDb(siteId, async (tx) => [...(await takenNames(tx, exceptId))]);
}

async function chairIds(tx: SiteTx): Promise<string[]> {
  const rows = await tx
    .select({ id: schema.siteMembers.id })
    .from(schema.siteMembers)
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
    .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt));
  return rows.map((row) => row.id);
}

/** "Add a speaker": a new draft page with the speaker's name, ready to fill in. */
export async function createSpeaker(input: { siteId: string; name: string; actorUserId: string }): Promise<string> {
  const name = input.name.replace(/\s+/g, " ").trim().slice(0, 160);
  if (!name) throw new SpeakerError("Enter the speaker's name.", { name: "Enter the speaker's name." });
  return siteDb(input.siteId, async (tx) => {
    const doc = startingDoc(name, await chairIds(tx));
    doc.slug = freePageName(doc.slug || "speaker", await takenNames(tx, null));
    const [made] = await tx
      .insert(schema.speakers)
      .values({
        siteId: input.siteId,
        slug: doc.slug,
        draft: doc,
        membersKey: randomKey(24),
        accessSecret: randomKey(32),
        createdByUserId: input.actorUserId,
      })
      .returning({ id: schema.speakers.id });
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.created", targetType: "speaker", targetId: made.id, metadata: { slug: doc.slug } }, tx);
    return made.id;
  });
}

/** Files the page names, checked to be this site's own and of the right kind. */
async function ownFiles(tx: SiteTx, ids: string[]): Promise<Map<string, FileRecord>> {
  if (ids.length === 0) return new Map();
  const rows = await tx.select().from(schema.files).where(inArray(schema.files.id, [...new Set(ids)]));
  return new Map(rows.map((row) => [row.id, row]));
}

function photoOf(files: Map<string, FileRecord>, id: string | null, purpose: string): Photo | null {
  const file = id ? files.get(id) : undefined;
  return file && file.purpose === purpose && file.visibility === "public" ? { fileId: file.id, url: publicFilePath(file) } : null;
}

/** A resource as stored: a file must be one of this site's private resource files. */
function resourceOf(files: Map<string, FileRecord>, input: SpeakerInput["resources"][number]): Resource | null {
  if (input.kind === "link") return { id: input.id, title: input.title || "Link", type: "link", fileId: null, url: input.url, addedBy: input.addedBy };
  const file = files.get(input.fileId);
  if (!file || file.purpose !== "resource" || file.visibility !== "private") return null;
  return { id: input.id, title: input.title || titleFromFilename(file.filename), type: resourceTypeFor(file.contentType), fileId: file.id, url: "", addedBy: input.addedBy };
}

const sameVideo = (a: Pick<SpeakerVideo, "provider" | "videoId" | "hash">, b: Pick<SpeakerVideo, "provider" | "videoId" | "hash">) =>
  a.provider === b.provider && a.videoId === b.videoId && (a.hash ?? "") === (b.hash ?? "");

function videoFrom(found: FoundVideo, thumbnail: string): SpeakerVideo {
  return {
    provider: found.provider,
    videoId: found.videoId,
    ...(found.hash ? { hash: found.hash } : {}),
    title: found.title,
    channel: found.channel,
    thumbnail,
  };
}

/** The video site is asked before the page is locked for the save, and only for a video that changed. */
async function lookUpVideo(siteId: string, id: string | null, link: string): Promise<FoundVideo | null> {
  const parsed = parseVideoInput(link);
  if (!parsed) throw new SpeakerError(NOT_SAVED, { videoLink: UNREADABLE_VIDEO });
  if (id) {
    const stored = await siteDb(siteId, (tx) => tx.select({ draft: schema.speakers.draft }).from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1));
    const current = stored[0] ? readDoc(stored[0].draft).video : null;
    if (current && sameVideo(current, parsed)) return null;
  }
  return findVideo(link);
}

/** Saves the draft. What visitors see does not change, except that a page nobody can see yet takes its new name at once. */
export async function saveSpeaker(input: { siteId: string; id: string; values: SpeakerInput; actorUserId: string }): Promise<void> {
  const { siteId, values, actorUserId } = input;
  const link = values.videoLink.trim();
  const found = values.showVideo && link ? await lookUpVideo(siteId, input.id, link) : null;
  try {
    await siteDb(siteId, async (tx) => {
      const existing = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, input.id)).limit(1).for("update"))[0];
      if (!existing) throw new SpeakerError(GONE);
      const before = readDoc(existing.draft);
      const files = await ownFiles(tx, [
        ...(values.photoFileId ? [values.photoFileId] : []),
        ...values.recapPhotoFileIds,
        ...values.resources.flatMap((resource) => (resource.kind === "file" ? [resource.fileId] : [])),
      ]);
      const chairs = new Set(await chairIds(tx));
      let video = before.video;
      if (found) video = videoFrom(found, await keepVideoPicture(tx, { siteId, userId: actorUserId, video: found }));
      else if (values.showVideo && !link) video = null;

      const doc = readDoc({
        ...before,
        slug: values.slug,
        name: values.name,
        role: values.role,
        photo: photoOf(files, values.photoFileId, "profile_photo"),
        about: values.about,
        website: values.website,
        linkedin: values.linkedin,
        bookLink: values.bookLink,
        talks: values.talks.map((talk) => ({ ...talk, takeaways: talk.takeaways.filter(Boolean) })),
        showVideo: values.showVideo,
        videoHeading: values.videoHeading,
        video,
        resources: values.resources.flatMap((resource) => resourceOf(files, resource) ?? []),
        membersOnly: values.membersOnly,
        afterMeeting: values.afterMeeting,
        options: values.options,
        next: { ...values.next, sendTo: values.next.sendTo.filter((id) => chairs.has(id)) },
        prework: values.prework.filter(Boolean),
        recap: values.recap,
        recapPhotos: values.recapPhotoFileIds.flatMap((id) => photoOf(files, id, "meeting_photo") ?? []),
      } satisfies SpeakerDoc);

      const errors = draftProblems(doc);
      if (!errors.slug && (await takenNames(tx, existing.id)).has(doc.slug)) errors.slug = SLUG_TAKEN;
      if (Object.keys(errors).length > 0) throw new SpeakerError(NOT_SAVED, errors);
      const unseen = existing.status === "draft";
      await tx
        .update(schema.speakers)
        .set({ draft: doc, updatedAt: new Date(), ...(unseen ? { slug: doc.slug } : {}) })
        .where(eq(schema.speakers.id, existing.id));
    });
  } catch (error) {
    if (isUniqueViolation(error, "speakers_site_slug_key")) throw new SpeakerError(NOT_SAVED, { slug: SLUG_TAKEN });
    throw error;
  }
}

/** "Publish": makes the saved draft what visitors see. */
export async function publishSpeaker(input: { siteId: string; id: string; actorUserId: string }): Promise<{ slug: string }> {
  const { siteId, id, actorUserId } = input;
  try {
    return await siteDb(siteId, async (tx) => {
      const existing = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1).for("update"))[0];
      if (!existing) throw new SpeakerError(GONE);
      const doc = readDoc(existing.draft);
      const errors = publishProblems(doc);
      if (!errors.slug && (await takenNames(tx, id)).has(doc.slug)) errors.slug = SLUG_TAKEN;
      if (Object.keys(errors).length > 0) throw new SpeakerError("Not published yet. Check the fields marked below.", errors);
      const now = new Date();
      await tx
        .update(schema.speakers)
        .set({ status: "published", published: doc, slug: doc.slug, publishedAt: now, publishedByUserId: actorUserId, updatedAt: now })
        .where(eq(schema.speakers.id, id));
      await recordAudit({ siteId, actorUserId, action: "speaker.published", targetType: "speaker", targetId: id, metadata: { slug: doc.slug } }, tx);
      return { slug: doc.slug };
    });
  } catch (error) {
    if (isUniqueViolation(error, "speakers_site_slug_key")) throw new SpeakerError("Not published yet. Check the fields marked below.", { slug: SLUG_TAKEN });
    throw error;
  }
}

/** Removes a speaker, their page and their attachments. People who asked through the page stay on the board. */
export async function removeSpeaker(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx.delete(schema.speakers).where(eq(schema.speakers.id, input.id)).returning({ slug: schema.speakers.slug });
    if (removed.length === 0) return;
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.removed", targetType: "speaker", targetId: input.id, metadata: { slug: removed[0].slug } },
      tx,
    );
  });
}

/** Takes a published page down. Its draft is kept. */
export async function unpublishSpeaker(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.speakers)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(schema.speakers.id, input.id), eq(schema.speakers.status, "published")))
      .returning({ draft: schema.speakers.draft });
    if (updated.length === 0) return;
    const drafted = readDoc(updated[0].draft);
    if (drafted.slug && !(await takenNames(tx, input.id)).has(drafted.slug)) {
      await tx.update(schema.speakers).set({ slug: drafted.slug }).where(eq(schema.speakers.id, input.id));
    }
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.unpublished", targetType: "speaker", targetId: input.id }, tx);
  });
}

/** A file for a speaker page, uploaded from the Speakers screen. Photos are public; resources are private. */
export async function uploadSpeakerFile(input: {
  siteId: string;
  kind: "photo" | "resource" | "recap";
  file: File;
  uploadedByUserId: string | null;
}): Promise<{ fileId: string; url: string; title: string; type: Resource["type"] }> {
  const purpose = input.kind === "photo" ? "profile_photo" : input.kind === "recap" ? "meeting_photo" : "resource";
  const saved = await siteDb(input.siteId, (tx) =>
    saveUpload({
      siteId: input.siteId,
      purpose,
      file: input.file,
      visibility: input.kind === "resource" ? "private" : "public",
      uploadedByUserId: input.uploadedByUserId,
      db: tx,
    }),
  );
  return {
    fileId: saved.id,
    url: saved.visibility === "public" ? publicFilePath(saved) : "",
    title: titleFromFilename(input.file.name),
    type: resourceTypeFor(saved.contentType),
  };
}

/* ------------------------------------------------------------------ attached to */

/** Attaches a speaker to a published meeting page, with the talk chosen for it. A meeting has one speaker. */
export async function attachMeeting(input: { siteId: string; speakerId: string; meetingPageId: string; talkId: string | null; actorUserId: string }): Promise<void> {
  try {
    await siteDb(input.siteId, async (tx) => {
      const speaker = (await tx.select({ id: schema.speakers.id }).from(schema.speakers).where(eq(schema.speakers.id, input.speakerId)).limit(1))[0];
      if (!speaker) throw new SpeakerError(GONE);
      const page = (
        await tx
          .select({ id: schema.meetingPages.id, status: schema.meetingPages.status })
          .from(schema.meetingPages)
          .where(eq(schema.meetingPages.id, input.meetingPageId))
          .limit(1)
      )[0];
      if (!page || page.status !== "published") throw new SpeakerError("Choose a published meeting page.");
      await tx.insert(schema.speakerAttachments).values({
        siteId: input.siteId,
        speakerId: input.speakerId,
        kind: "meeting",
        meetingPageId: input.meetingPageId,
        talkId: input.talkId,
        createdByUserId: input.actorUserId,
      });
      await recordAudit(
        { siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.attached", targetType: "speaker", targetId: input.speakerId, metadata: { meetingPageId: input.meetingPageId } },
        tx,
      );
    });
  } catch (error) {
    if (isUniqueViolation(error, "speaker_attachments_one_per_meeting")) {
      throw new SpeakerError("That meeting already has a speaker. Detach them from it first.");
    }
    throw error;
  }
}

/** Attaches a speaker to a published event, with the talk chosen for it. An event can have several speakers. */
export async function attachEvent(input: { siteId: string; speakerId: string; eventId: string; talkId: string | null; actorUserId: string }): Promise<void> {
  try {
    await siteDb(input.siteId, async (tx) => {
      const speaker = (await tx.select({ id: schema.speakers.id }).from(schema.speakers).where(eq(schema.speakers.id, input.speakerId)).limit(1))[0];
      if (!speaker) throw new SpeakerError(GONE);
      const event = (await tx.select({ id: schema.events.id, status: schema.events.status }).from(schema.events).where(eq(schema.events.id, input.eventId)).limit(1))[0];
      if (!event || event.status !== "published") throw new SpeakerError("Choose a published event.");
      await tx.insert(schema.speakerAttachments).values({
        siteId: input.siteId,
        speakerId: input.speakerId,
        kind: "event",
        eventId: input.eventId,
        talkId: input.talkId,
        createdByUserId: input.actorUserId,
      });
      await recordAudit(
        { siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.attached", targetType: "speaker", targetId: input.speakerId, metadata: { eventId: input.eventId } },
        tx,
      );
    });
  } catch (error) {
    if (isUniqueViolation(error, "speaker_attachments_event_speaker_key")) throw new SpeakerError("That speaker is already attached to this event.");
    throw error;
  }
}

export async function detachSpeaker(input: { siteId: string; attachmentId: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx
      .delete(schema.speakerAttachments)
      .where(eq(schema.speakerAttachments.id, input.attachmentId))
      .returning({ speakerId: schema.speakerAttachments.speakerId });
    if (removed.length === 0) return;
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.detached", targetType: "speaker", targetId: removed[0].speakerId }, tx);
  });
}

export async function setAttachmentTalk(input: { siteId: string; attachmentId: string; talkId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.speakerAttachments)
      .set({ talkId: input.talkId })
      .where(eq(schema.speakerAttachments.id, input.attachmentId))
      .returning({ id: schema.speakerAttachments.id });
    if (updated.length === 0) throw new SpeakerError("That meeting is no longer attached.");
  });
}

/* ------------------------------------------------------------------ speaker access and the members' link */

/** Turns the speaker's own page on or off. Off ends every open visit at once. */
export async function setSpeakerAccess(input: { siteId: string; id: string; on: boolean; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.speakers)
      .set({ accessOn: input.on, ...(input.on ? {} : { accessSecret: randomKey(32) }), updatedAt: new Date() })
      .where(eq(schema.speakers.id, input.id))
      .returning({ id: schema.speakers.id });
    if (updated.length === 0) throw new SpeakerError(GONE);
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: input.on ? "speaker.access_on" : "speaker.access_off", targetType: "speaker", targetId: input.id },
      tx,
    );
  });
}

/** Sets a new code. The old one, and every visit it opened, stops working; the lock starts again. */
export async function setSpeakerCode(input: { siteId: string; id: string; codeHash: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const now = new Date();
    const updated = await tx
      .update(schema.speakers)
      .set({
        accessCodeHash: input.codeHash,
        accessCodeSetAt: now,
        accessSecret: randomKey(32),
        accessFailures: 0,
        accessLockedUntil: null,
        updatedAt: now,
      })
      .where(eq(schema.speakers.id, input.id))
      .returning({ id: schema.speakers.id });
    if (updated.length === 0) throw new SpeakerError(GONE);
    // The code itself is never logged.
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.code_set", targetType: "speaker", targetId: input.id }, tx);
  });
}

/** A new private link for members. The old one stops opening members-only resources. */
export async function newMembersKey(input: { siteId: string; id: string; actorUserId: string }): Promise<string> {
  return siteDb(input.siteId, async (tx) => {
    const key = randomKey(24);
    const updated = await tx.update(schema.speakers).set({ membersKey: key, updatedAt: new Date() }).where(eq(schema.speakers.id, input.id)).returning({ id: schema.speakers.id });
    if (updated.length === 0) throw new SpeakerError(GONE);
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.members_link_changed", targetType: "speaker", targetId: input.id }, tx);
    return key;
  });
}

/* ------------------------------------------------------------------ the site's Speakers page */

export async function loadShowPast(siteId: string): Promise<boolean> {
  const rows = await siteDb(siteId, (tx) => tx.select().from(schema.speakerListSettings).limit(1));
  return rows[0]?.showPast ?? true;
}

export async function setShowPast(input: { siteId: string; on: boolean; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    await tx
      .insert(schema.speakerListSettings)
      .values({ siteId: input.siteId, showPast: input.on })
      .onConflictDoUpdate({ target: schema.speakerListSettings.siteId, set: { showPast: input.on, updatedAt: new Date() } });
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "speakers.show_past", metadata: { on: input.on } }, tx);
  });
}

/* ------------------------------------------------------------------ what the speaker sent */

/**
 * Approves parts of what the speaker sent: they are added to the draft,
 * and show to visitors once the chair publishes. The video needs the
 * video site, so it is asked first.
 */
export async function approveSubmission(input: { siteId: string; id: string; parts: SubmissionPart[]; actorUserId: string }): Promise<void> {
  const { siteId, id, actorUserId } = input;
  const peek = await siteDb(siteId, (tx) => tx.select({ submission: schema.speakers.submission }).from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1));
  if (!peek[0]) throw new SpeakerError(GONE);
  const sentVideo = readSubmission(peek[0].submission).videoLink;
  let found: FoundVideo | null = null;
  if (input.parts.includes("video") && sentVideo) {
    if (!parseVideoInput(sentVideo)) throw new SpeakerError("The speaker's video link is not a YouTube or Vimeo link we can read. Discard it, or ask them for another.");
    found = await findVideo(sentVideo);
  }
  await siteDb(siteId, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1).for("update"))[0];
    if (!row) throw new SpeakerError(GONE);
    const submission = readSubmission(row.submission);
    let draft = applySubmission(readDoc(row.draft), submission, input.parts);
    if (found) draft = { ...draft, showVideo: true, video: videoFrom(found, await keepVideoPicture(tx, { siteId, userId: actorUserId, video: found })) };
    await finishParts(tx, row, readDoc(draft), submission, input.parts);
    await recordAudit({ siteId, actorUserId, action: "speaker.submission_approved", targetType: "speaker", targetId: id, metadata: { parts: input.parts } }, tx);
  });
}

export async function discardSubmission(input: { siteId: string; id: string; parts: SubmissionPart[]; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, input.id)).limit(1).for("update"))[0];
    if (!row) throw new SpeakerError(GONE);
    await finishParts(tx, row, readDoc(row.draft), readSubmission(row.submission), input.parts);
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "speaker.submission_discarded", targetType: "speaker", targetId: input.id, metadata: { parts: input.parts } },
      tx,
    );
  });
}

async function finishParts(tx: SiteTx, row: Row, draft: SpeakerDoc, submission: Submission, parts: SubmissionPart[]) {
  const left = withoutParts(submission, parts);
  const done = isEmptySubmission(left) || pendingParts(draft, left, draft.video ? watchUrl(draft.video) : "").length === 0;
  await tx
    .update(schema.speakers)
    .set({
      draft,
      submission: done ? null : left,
      submissionStatus: done ? "none" : row.submissionStatus,
      updatedAt: new Date(),
    })
    .where(eq(schema.speakers.id, row.id));
}

/* ------------------------------------------------------------------ what visitors see */

export type ResourceLink = { id: string; title: string; typeLabel: string; href: string };

export type PublicSpeaker = {
  id: string;
  slug: string;
  doc: SpeakerDoc;
  timing: Timing;
  /** The meeting this page is about: the next one, or the last once they have all passed. */
  current: Attachment | null;
  /** The talk at that meeting. */
  talk: Talk | null;
  /** "Thursday, March 12, 2026". */
  date: string;
  /** "8:00 AM to 4:00 PM EDT". */
  time: string;
  /** Shown only when the chair switched Meeting location on. */
  where: string;
  groupName: string;
  /** "See the meeting page", when the chair wants it and the page is open. */
  meetingHref: string | null;
  /** After the meeting: the group's next meeting date, for the closing section. */
  nextMeetingDate: string;
  resources: { state: ResourceState; items: ResourceLink[] };
  /** The form at the bottom: a guest seat before the meeting, a CEO interview after it, or none. */
  form: "seat" | "interview" | null;
};

async function toPublic(
  tx: SiteTx,
  row: Row,
  doc: SpeakerDoc,
  site: Site,
  options: { key?: string | null; now: Date; slug: string; preview?: boolean },
): Promise<PublicSpeaker | null> {
  const today = todayIn(site.timeZone, options.now);
  const attachments = (await attachmentsOf(tx, [row.id])).filter((attachment) => attachment.published);
  const { current, timing } = pickCurrent(attachments, today);
  // A page whose meeting is over is taken down unless the chair keeps it up.
  if (timing === "after" && !doc.options.keepUp) return null;
  const talk = current ? talkFor(doc, current.talkId) : (doc.talks[0] ?? null);
  const member = Boolean(options.key) && options.key === row.membersKey;
  const state = resourceState({ membersOnly: doc.membersOnly, afterMeeting: doc.afterMeeting, timing, member });
  let nextMeetingDate = "";
  if (timing !== "before") {
    const coming = await upcomingMeetings(site, options.now);
    const next = (current?.programId ? coming.find((meeting) => meeting.programId === current.programId) : undefined) ?? coming[0];
    nextMeetingDate = next ? formatDay(next.date) : "";
  }
  return {
    id: row.id,
    slug: options.slug,
    doc,
    timing,
    current,
    talk,
    date: current ? formatDay(current.date) : "",
    time: current && timing === "before" ? formatTimeRange(current.date, current.startTime, current.endTime, site.timeZone) : "",
    where: current && timing === "before" && doc.options.location ? current.where : "",
    groupName: current?.groupName ?? "",
    meetingHref: timing === "before" && doc.next.meetingLink && current?.href ? current.href : null,
    nextMeetingDate,
    resources: {
      state,
      items:
        state === "open"
          ? doc.resources.map((resource) => ({
              id: resource.id,
              title: resource.title,
              typeLabel: RESOURCE_TYPE_LABEL[resource.type],
              href: options.preview ? "" : resourcePath(options.slug, resource.id, member ? options.key : null),
            }))
          : [],
    },
    form: timing === "before" ? (doc.next.seat ? "seat" : null) : doc.next.interview ? "interview" : null,
  };
}

/**
 * The page at /speakers/<page name>, or null when visitors have nothing
 * there: no such page, not published, or its meeting is over and the
 * chair did not keep it up. The caller checks the feature switch.
 */
export async function loadPublicSpeaker(site: Site, slug: string, options: { key?: string | null; now?: Date } = {}): Promise<PublicSpeaker | null> {
  if (!SLUG.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const row = (
      await tx
        .select()
        .from(schema.speakers)
        .where(and(eq(schema.speakers.slug, slug), eq(schema.speakers.status, "published")))
        .limit(1)
    )[0];
    if (!row) return null;
    return toPublic(tx, row, readDoc(row.published), site, { key: options.key, now: options.now ?? new Date(), slug: row.slug });
  });
}

/** The draft as visitors would see it, for the private preview. A page that would be down is shown anyway. */
export async function loadSpeakerPreview(site: Site, id: string, now: Date = new Date()): Promise<PublicSpeaker | null> {
  return siteDb(site.id, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, id)).limit(1))[0];
    if (!row) return null;
    const doc = readDoc(row.draft);
    return toPublic(tx, row, { ...doc, options: { ...doc.options, keepUp: true } }, site, { now, slug: doc.slug, preview: true });
  });
}

/** The speaker's draft with what they added, as the speaker previews it. */
export async function previewWithSubmission(site: Site, speakerId: string, now: Date = new Date()): Promise<PublicSpeaker | null> {
  return siteDb(site.id, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.id, speakerId)).limit(1))[0];
    if (!row) return null;
    const draft = readDoc(row.draft);
    const merged = applySubmission(draft, readSubmission(row.submission), ["talks", "resources"]);
    return toPublic(tx, row, { ...merged, options: { ...merged.options, keepUp: true } }, site, { now, slug: draft.slug, preview: true });
  });
}

/** A visitor opening a resource: the file or link, if this visitor may open it now. */
export async function openResource(
  site: Site,
  slug: string,
  resourceId: string,
  key: string | null,
  now: Date = new Date(),
): Promise<{ kind: "file"; file: FileRecord } | { kind: "link"; url: string } | null> {
  const page = await loadPublicSpeaker(site, slug, { key, now });
  if (!page || page.resources.state !== "open") return null;
  const resource = page.doc.resources.find((candidate) => candidate.id === resourceId);
  if (!resource) return null;
  if (resource.type === "link") return { kind: "link", url: resource.url };
  return siteDb(site.id, async (tx) => {
    const file = (await tx.select().from(schema.files).where(eq(schema.files.id, resource.fileId ?? "")).limit(1))[0];
    return file && file.purpose === "resource" ? { kind: "file" as const, file } : null;
  });
}

export type ListCard = { slug: string; name: string; role: string; talkTitle: string; date: string; photoUrl: string | null };

/**
 * The site's Speakers page: published speakers set to show in the list,
 * those with a meeting coming up and, unless the chair hides them, those
 * whose meeting is over and whose page is kept up.
 */
export async function loadSpeakerList(site: Site, now: Date = new Date()): Promise<{ coming: ListCard[]; past: ListCard[]; showPast: boolean }> {
  return siteDb(site.id, async (tx) => {
    const rows = await tx.select().from(schema.speakers).where(eq(schema.speakers.status, "published"));
    const attachments = (await attachmentsOf(tx, rows.map((row) => row.id))).filter((attachment) => attachment.published);
    const settings = (await tx.select().from(schema.speakerListSettings).limit(1))[0];
    const today = todayIn(site.timeZone, now);
    const coming: (ListCard & { sort: string })[] = [];
    const past: (ListCard & { sort: string })[] = [];
    for (const row of rows) {
      const doc = readDoc(row.published);
      if (!doc.options.list) continue;
      const { current, timing } = pickCurrent(
        attachments.filter((attachment) => attachment.speakerId === row.id),
        today,
      );
      if (!current) continue;
      const card = {
        slug: row.slug,
        name: doc.name,
        role: doc.role,
        talkTitle: talkFor(doc, current.talkId)?.title ?? "",
        photoUrl: doc.photo?.url ?? null,
        sort: current.date,
      };
      if (timing === "before") coming.push({ ...card, date: formatDay(current.date) });
      else if (doc.options.keepUp) {
        const [year, month] = current.date.split("-").map(Number);
        past.push({
          ...card,
          date: new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(Date.UTC(year, month - 1, 1))),
        });
      }
    }
    const strip = ({ sort, ...card }: ListCard & { sort: string }): ListCard => (void sort, card);
    return {
      coming: coming.sort((a, b) => a.sort.localeCompare(b.sort)).map(strip),
      past: past.sort((a, b) => b.sort.localeCompare(a.sort)).map(strip),
      showPast: settings?.showPast ?? true,
    };
  });
}

/** "Meet the speaker" on a meeting page: the published speaker attached to it, with the talk chosen for it. */
export async function speakerForMeeting(
  site: Site,
  meetingPageId: string,
  now: Date = new Date(),
): Promise<{ name: string; role: string; talkTitle: string; summary: string; photoUrl: string | null; href: string } | null> {
  return siteDb(site.id, async (tx) => {
    const found = (
      await tx
        .select({ speaker: schema.speakers, talkId: schema.speakerAttachments.talkId })
        .from(schema.speakerAttachments)
        .innerJoin(schema.speakers, eq(schema.speakers.id, schema.speakerAttachments.speakerId))
        .where(and(eq(schema.speakerAttachments.meetingPageId, meetingPageId), eq(schema.speakers.status, "published")))
        .limit(1)
    )[0];
    if (!found) return null;
    const doc = readDoc(found.speaker.published);
    // Only point at a page visitors can open.
    if (!(await toPublic(tx, found.speaker, doc, site, { now, slug: found.speaker.slug }))) return null;
    const talk = talkFor(doc, found.talkId);
    return {
      name: doc.name,
      role: doc.role,
      talkTitle: talk?.title ?? "",
      summary: talk?.summary ?? "",
      photoUrl: doc.photo?.url ?? null,
      href: speakerPath(found.speaker.slug),
    };
  });
}

/** A speaker on an event page: who they are, the talk chosen, and their page when visitors can open it. */
export type EventSpeakerCard = { id: string; name: string; role: string; photoUrl: string | null; talkTitle: string; summary: string; href: string | null };

/**
 * The published speaker pages an event shows: those attached to it, and
 * those its sessions name. "Meet the speaker" links only to a page
 * visitors can open. The caller checks that Speaker pages is switched on.
 */
export async function speakersForEvent(
  site: Site,
  eventId: string,
  sessionSpeakerIds: string[],
  now: Date = new Date(),
): Promise<{ attached: string[]; cards: Map<string, EventSpeakerCard> }> {
  return siteDb(site.id, async (tx) => {
    const attachedRows = await tx
      .select({ speakerId: schema.speakerAttachments.speakerId, talkId: schema.speakerAttachments.talkId })
      .from(schema.speakerAttachments)
      .where(and(eq(schema.speakerAttachments.kind, "event"), eq(schema.speakerAttachments.eventId, eventId)))
      .orderBy(asc(schema.speakerAttachments.createdAt));
    const ids = [...new Set([...attachedRows.map((row) => row.speakerId), ...sessionSpeakerIds])];
    const cards = new Map<string, EventSpeakerCard>();
    if (ids.length === 0) return { attached: [], cards };
    const rows = await tx
      .select()
      .from(schema.speakers)
      .where(and(inArray(schema.speakers.id, ids), eq(schema.speakers.status, "published")));
    for (const row of rows) {
      const doc = readDoc(row.published);
      const talk = talkFor(doc, attachedRows.find((attached) => attached.speakerId === row.id)?.talkId);
      const open = (await toPublic(tx, row, doc, site, { now, slug: row.slug })) !== null;
      cards.set(row.id, {
        id: row.id,
        name: doc.name,
        role: doc.role,
        photoUrl: doc.photo?.url ?? null,
        talkTitle: talk?.title ?? "",
        summary: talk?.summary ?? "",
        href: open ? speakerPath(row.slug) : null,
      });
    }
    return { attached: attachedRows.map((row) => row.speakerId).filter((id) => cards.has(id)), cards };
  });
}

/** The name a CEO interview request from a speaker page is put down to, looked up rather than taken from the address. */
export async function speakerNameForSource(siteId: string, slug: string): Promise<string | null> {
  if (!SLUG.test(slug)) return null;
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ published: schema.speakers.published })
      .from(schema.speakers)
      .where(and(eq(schema.speakers.slug, slug), eq(schema.speakers.status, "published")))
      .limit(1),
  );
  return rows[0] ? readDoc(rows[0].published).name || null : null;
}

/* ------------------------------------------------------------------ for the speaker's own page */

export type SpeakerRecord = {
  row: Row;
  draft: SpeakerDoc;
  attachments: Attachment[];
  /** The code works today: access is on, a code is set, and it has not run out. */
  open: boolean;
  expired: boolean;
};

/** The speaker behind /speakers/<page name>/edit, whether or not the page is published yet. */
export async function speakerBySlug(site: Site, slug: string, now: Date = new Date()): Promise<SpeakerRecord | null> {
  if (!SLUG.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const row = (await tx.select().from(schema.speakers).where(eq(schema.speakers.slug, slug)).limit(1))[0];
    if (!row) return null;
    const attachments = await attachmentsOf(tx, [row.id]);
    const expired = codeExpired(lastDate(attachments), todayIn(site.timeZone, now));
    return { row, draft: readDoc(row.draft), attachments, open: row.accessOn && Boolean(row.accessCodeHash) && !expired, expired };
  });
}

export { UploadError };
