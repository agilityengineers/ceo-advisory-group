import { z } from "zod";
import { pageNameProblem, paragraphs, suggestPageName, typedLink } from "@/features/chair-page/rules";
import { parseVideoInput } from "@/features/front-page/videos";
import { block, emailAddress, EMPLOYEE_RANGES, line, REVENUE_RANGES, uuid } from "@/features/leads/rules";
import { isDate } from "@/features/time/zones";

/**
 * A speaker page's rules: what a page holds, what the set-up screen and
 * the speaker may send, what must be right before it is published, and
 * the time rules (before or after the meeting, when resources open, when
 * a speaker's code stops working). All worked out when a page is read.
 *
 * No server imports here on purpose: the screens, the public pages and
 * the tests all read it.
 */

export const MAX_TALKS = 12;
export const TAKEAWAYS = 3;
export const MAX_RESOURCES = 20;
export const MAX_PREWORK = 10;
export const MAX_RECAP_PHOTOS = 6;

/** Five wrong codes lock a speaker's link for 15 minutes. */
export const MAX_CODE_TRIES = 5;
export const LOCK_MINUTES = 15;
/** A code stops working this many days after the speaker's last meeting or event. */
export const CODE_DAYS_AFTER = 30;
export const CODE_MIN = 6;
export const CODE_MAX = 64;
/** How long a right code keeps the speaker's page open in their browser. */
export const SPEAKER_VISIT_HOURS = 4;

export type Talk = {
  id: string;
  title: string;
  /** One or two sentences: the hero line and the talk's card. */
  summary: string;
  /** "What this talk covers": the About this talk paragraphs. */
  about: string;
  takeaways: string[];
  bestFor: string;
};

export const RESOURCE_TYPES = ["pdf", "powerpoint", "word", "excel", "link"] as const;
export type ResourceType = (typeof RESOURCE_TYPES)[number];
export const RESOURCE_TYPE_LABEL: Record<ResourceType, string> = {
  pdf: "PDF",
  powerpoint: "PowerPoint",
  word: "Word",
  excel: "Excel",
  link: "Link",
};

/** A file kept privately on the platform, or a link. Either way it is only ever reached through the speaker's resource address. */
export type Resource = {
  id: string;
  title: string;
  type: ResourceType;
  /** The stored file, for an upload. */
  fileId: string | null;
  /** The address, for a link. */
  url: string;
  addedBy: "speaker" | "chair";
};

export type SpeakerVideo = {
  provider: "youtube" | "vimeo";
  videoId: string;
  hash?: string;
  title: string;
  channel: string;
  thumbnail: string;
};

export type Photo = { fileId: string; url: string };

export type PageOptions = {
  /** Other talks by this speaker. */
  talks: boolean;
  /** Speaker's own links. */
  links: boolean;
  /** Meeting location. Off by default. */
  location: boolean;
  /** Keep the page up after the meeting. */
  keepUp: boolean;
  /** Include in your Speakers list. */
  list: boolean;
};

export type NextStep = {
  /** Request a guest seat. */
  seat: boolean;
  /** Link to the meeting or event page. */
  meetingLink: boolean;
  /** Book a CEO interview. */
  interview: boolean;
  /** Requests go to: chairs, by membership id. */
  sendTo: string[];
};

/** One speaker page, as a draft or as published. */
export type SpeakerDoc = {
  slug: string;
  name: string;
  /** "Title, company". */
  role: string;
  photo: Photo | null;
  about: string;
  website: string;
  linkedin: string;
  bookLink: string;
  talks: Talk[];
  showVideo: boolean;
  videoHeading: string;
  video: SpeakerVideo | null;
  resources: Resource[];
  membersOnly: boolean;
  afterMeeting: boolean;
  options: PageOptions;
  next: NextStep;
  /** "Before the meeting": shown only while the Speaker pre-work feature is on. */
  prework: string[];
  /** "From the meeting", shown once the meeting is over. */
  recap: string;
  recapPhotos: Photo[];
};

/** A new speaker: everything drawn as on, except the meeting location. */
export function startingDoc(name: string, chairMemberIds: string[]): SpeakerDoc {
  return {
    slug: suggestPageName(name),
    name,
    role: "",
    photo: null,
    about: "",
    website: "",
    linkedin: "",
    bookLink: "",
    talks: [],
    showVideo: false,
    videoHeading: "",
    video: null,
    resources: [],
    membersOnly: true,
    afterMeeting: true,
    options: { talks: true, links: true, location: false, keepUp: true, list: true },
    next: { seat: true, meetingLink: true, interview: true, sendTo: [...chairMemberIds] },
    prework: [],
    recap: "",
    recapPhotos: [],
  };
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

const PART_ID = /^[a-z0-9]{6,32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A short id for a talk or a resource, unique within one page. */
export function newPartId(): string {
  const bytes = new Uint8Array(9);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
}

function readPhoto(value: unknown): Photo | null {
  const raw = record(value);
  const fileId = text(raw.fileId, 36);
  return UUID.test(fileId) ? { fileId, url: text(raw.url, 300) } : null;
}

export function readTalk(value: unknown): Talk | null {
  const raw = record(value);
  const id = text(raw.id, 32);
  if (!PART_ID.test(id)) return null;
  return {
    id,
    title: text(raw.title, 200),
    summary: text(raw.summary, 400),
    about: text(raw.about, 4000),
    takeaways: list(raw.takeaways)
      .slice(0, TAKEAWAYS)
      .map((item) => text(item, 300))
      .filter(Boolean),
    bestFor: text(raw.bestFor, 120),
  };
}

export function readResource(value: unknown): Resource | null {
  const raw = record(value);
  const id = text(raw.id, 32);
  if (!PART_ID.test(id)) return null;
  const type = RESOURCE_TYPES.find((candidate) => candidate === raw.type) ?? "link";
  const fileId = text(raw.fileId, 36);
  const url = text(raw.url, 2000);
  if (type === "link" ? !/^https?:\/\//i.test(url) : !UUID.test(fileId)) return null;
  return {
    id,
    title: text(raw.title, 200) || "Resource",
    type,
    fileId: type === "link" ? null : fileId,
    url: type === "link" ? url : "",
    addedBy: raw.addedBy === "speaker" ? "speaker" : "chair",
  };
}

function readVideo(value: unknown): SpeakerVideo | null {
  const raw = record(value);
  const provider = raw.provider === "youtube" || raw.provider === "vimeo" ? raw.provider : null;
  const videoId = text(raw.videoId, 40);
  if (!provider || !/^[A-Za-z0-9_-]{5,20}$/.test(videoId)) return null;
  const hash = text(raw.hash, 20);
  return {
    provider,
    videoId,
    ...(hash && /^[0-9a-f]{6,20}$/.test(hash) ? { hash } : {}),
    title: text(raw.title, 300),
    channel: text(raw.channel, 200),
    thumbnail: text(raw.thumbnail, 300),
  };
}

/** Drops parts whose id is repeated, keeping the first. */
function unique<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

/** Reads a stored page, whatever was stored, into the shape the pages expect. */
export function readDoc(raw: unknown): SpeakerDoc {
  const doc = record(raw);
  const options = record(doc.options);
  const next = record(doc.next);
  return {
    slug: text(doc.slug, 60),
    name: text(doc.name, 160),
    role: text(doc.role, 200),
    photo: readPhoto(doc.photo),
    about: text(doc.about, 6000),
    website: text(doc.website, 500),
    linkedin: text(doc.linkedin, 500),
    bookLink: text(doc.bookLink, 500),
    talks: unique(
      list(doc.talks)
        .slice(0, MAX_TALKS)
        .flatMap((item) => readTalk(item) ?? []),
    ),
    showVideo: flag(doc.showVideo, false),
    videoHeading: text(doc.videoHeading, 200),
    video: readVideo(doc.video),
    resources: unique(
      list(doc.resources)
        .slice(0, MAX_RESOURCES)
        .flatMap((item) => readResource(item) ?? []),
    ),
    membersOnly: flag(doc.membersOnly, true),
    afterMeeting: flag(doc.afterMeeting, true),
    options: {
      talks: flag(options.talks, true),
      links: flag(options.links, true),
      location: flag(options.location, false),
      keepUp: flag(options.keepUp, true),
      list: flag(options.list, true),
    },
    next: {
      seat: flag(next.seat, true),
      meetingLink: flag(next.meetingLink, true),
      interview: flag(next.interview, true),
      sendTo: list(next.sendTo)
        .filter((id): id is string => typeof id === "string" && UUID.test(id))
        .slice(0, 10),
    },
    prework: list(doc.prework)
      .slice(0, MAX_PREWORK)
      .map((item) => text(item, 300))
      .filter(Boolean),
    recap: text(doc.recap, 3000),
    recapPhotos: list(doc.recapPhotos)
      .slice(0, MAX_RECAP_PHOTOS)
      .flatMap((item) => readPhoto(item) ?? []),
  };
}

export function sameDoc(a: SpeakerDoc, b: SpeakerDoc): boolean {
  return JSON.stringify(readDoc(a)) === JSON.stringify(readDoc(b));
}

/* ------------------------------------------------------------------ what the set-up screen sends */

const partId = z.string().regex(PART_ID);

export const talkSchema = z.object({
  id: partId,
  title: line(200),
  summary: block(400),
  about: block(4000),
  takeaways: z.array(line(300)).max(TAKEAWAYS),
  bestFor: line(120),
});
export type TalkInput = z.infer<typeof talkSchema>;

/** A link resource: any web address, kept with its scheme. */
const resourceLink = typedLink.refine((value) => value !== "", "Enter the link, starting with https://");

export const resourceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("file"), id: partId, title: line(200), fileId: uuid, addedBy: z.enum(["speaker", "chair"]) }),
  z.object({ kind: z.literal("link"), id: partId, title: line(200), url: resourceLink, addedBy: z.enum(["speaker", "chair"]) }),
]);
export type ResourceInput = z.infer<typeof resourceSchema>;

export const speakerSchema = z.object({
  slug: z
    .string()
    .max(200)
    .transform((value) => value.trim().toLowerCase()),
  name: line(160),
  role: line(200),
  photoFileId: z.union([uuid, z.null()]),
  about: block(6000),
  website: typedLink,
  linkedin: typedLink,
  bookLink: typedLink,
  talks: z.array(talkSchema).max(MAX_TALKS, `A speaker can have ${MAX_TALKS} talks.`),
  showVideo: z.boolean(),
  videoLink: z.string().max(2000),
  videoHeading: line(200),
  resources: z.array(resourceSchema).max(MAX_RESOURCES, `A page can have ${MAX_RESOURCES} resources.`),
  membersOnly: z.boolean(),
  afterMeeting: z.boolean(),
  options: z.object({ talks: z.boolean(), links: z.boolean(), location: z.boolean(), keepUp: z.boolean(), list: z.boolean() }),
  next: z.object({ seat: z.boolean(), meetingLink: z.boolean(), interview: z.boolean(), sendTo: z.array(uuid).max(10) }),
  prework: z.array(line(300)).max(MAX_PREWORK, `Keep the list to ${MAX_PREWORK} items.`),
  recap: block(3000),
  recapPhotoFileIds: z.array(uuid).max(MAX_RECAP_PHOTOS, `A page can show ${MAX_RECAP_PHOTOS} photos.`),
});
export type SpeakerInput = z.infer<typeof speakerSchema>;

/** What the screen sends, made from a stored page: the starting point of the set-up screen. */
export function inputFromDoc(doc: SpeakerDoc, videoLink: string): SpeakerInput {
  return {
    slug: doc.slug,
    name: doc.name,
    role: doc.role,
    photoFileId: doc.photo?.fileId ?? null,
    about: doc.about,
    website: doc.website,
    linkedin: doc.linkedin,
    bookLink: doc.bookLink,
    talks: doc.talks.map((talk) => ({ ...talk })),
    showVideo: doc.showVideo,
    videoLink,
    videoHeading: doc.videoHeading,
    resources: doc.resources.map((resource) =>
      resource.type === "link"
        ? { kind: "link" as const, id: resource.id, title: resource.title, url: resource.url, addedBy: resource.addedBy }
        : { kind: "file" as const, id: resource.id, title: resource.title, fileId: resource.fileId ?? "", addedBy: resource.addedBy },
    ),
    membersOnly: doc.membersOnly,
    afterMeeting: doc.afterMeeting,
    options: { ...doc.options },
    next: { ...doc.next, sendTo: [...doc.next.sendTo] },
    prework: [...doc.prework],
    recap: doc.recap,
    recapPhotoFileIds: doc.recapPhotos.map((photo) => photo.fileId),
  };
}

/** What must be right before a page can be saved, by field. */
export function draftProblems(doc: SpeakerDoc): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!doc.name) errors.name = "Enter the speaker's name.";
  const slug = pageNameProblem(doc.slug);
  if (slug) errors.slug = doc.slug ? slug : "Enter a short page name, such as the speaker's name.";
  doc.talks.forEach((talk, index) => {
    if (!talk.title) errors[`talks.${index}`] = "Give each talk a title.";
  });
  return errors;
}

/** What must also be right before visitors can see the page. */
export function publishProblems(doc: SpeakerDoc): Record<string, string> {
  const errors = draftProblems(doc);
  if (doc.talks.length === 0) errors.talks = "Add the talk the speaker gives. A speaker page needs at least one.";
  if (doc.showVideo && !doc.video) errors.videoLink = "Paste the video's link, or switch Video off.";
  if ((doc.next.seat || doc.next.interview) && doc.next.sendTo.length === 0) errors.sendTo = "Choose who gets the requests.";
  return errors;
}

/* ------------------------------------------------------------------ the speaker's own page */

/** What a speaker adds. Kept apart from the page until the chair approves it. */
export type Submission = {
  talks: { id: string; title: string; about: string; takeaways: string[] }[];
  resources: Resource[];
  videoLink: string;
  note: string;
};

export const EMPTY_SUBMISSION: Submission = { talks: [], resources: [], videoLink: "", note: "" };

export function readSubmission(raw: unknown): Submission {
  const value = record(raw);
  return {
    talks: unique(
      list(value.talks)
        .slice(0, MAX_TALKS)
        .flatMap((item) => {
          const talk = readTalk(item);
          return talk ? [{ id: talk.id, title: talk.title, about: talk.about, takeaways: talk.takeaways }] : [];
        }),
    ),
    resources: unique(
      list(value.resources)
        .slice(0, MAX_RESOURCES)
        .flatMap((item) => {
          const resource = readResource(item);
          return resource ? [{ ...resource, addedBy: "speaker" as const }] : [];
        }),
    ),
    videoLink: text(value.videoLink, 2000),
    note: text(value.note, 3000),
  };
}

export const submissionSchema = z.object({
  talks: z
    .array(z.object({ id: partId, title: line(200), about: block(4000), takeaways: z.array(line(300)).max(TAKEAWAYS) }))
    .max(MAX_TALKS, `You can add up to ${MAX_TALKS} talks.`),
  resources: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("file"), id: partId, title: line(200), fileId: uuid }),
        z.object({ kind: z.literal("link"), id: partId, title: line(200), url: resourceLink }),
      ]),
    )
    .max(MAX_RESOURCES, `You can add up to ${MAX_RESOURCES} resources.`),
  videoLink: z.string().trim().max(2000),
  note: block(3000),
});
export type SubmissionInput = z.infer<typeof submissionSchema>;

/** The parts of a submission a chair approves or discards one at a time. */
export const SUBMISSION_PARTS = ["talks", "resources", "video", "note"] as const;
export type SubmissionPart = (typeof SUBMISSION_PARTS)[number];

const sameTalkText = (a: { title: string; about: string; takeaways: string[] }, b: { title: string; about: string; takeaways: string[] }) =>
  a.title === b.title && a.about === b.about && JSON.stringify(a.takeaways) === JSON.stringify(b.takeaways);

/** The talks the speaker changed or added, as the chair reviews them. */
export function changedTalks(doc: SpeakerDoc, submission: Submission): { id: string; title: string; isNew: boolean }[] {
  return submission.talks.flatMap((talk) => {
    const current = doc.talks.find((candidate) => candidate.id === talk.id);
    if (current && sameTalkText(current, talk)) return [];
    if (!current && !talk.title && !talk.about && talk.takeaways.length === 0) return [];
    return [{ id: talk.id, title: talk.title || current?.title || "Untitled talk", isNew: !current }];
  });
}

/** Two video links for the same video, however each was written. */
export function sameVideoLink(a: string, b: string): boolean {
  const left = parseVideoInput(a);
  const right = parseVideoInput(b);
  if (!left || !right) return a.trim() === b.trim();
  return left.provider === right.provider && left.videoId === right.videoId && (left.hash ?? "") === (right.hash ?? "");
}

/** Which parts of a submission still wait for the chair. */
export function pendingParts(doc: SpeakerDoc, submission: Submission, currentVideoLink: string): SubmissionPart[] {
  const parts: SubmissionPart[] = [];
  if (changedTalks(doc, submission).length > 0) parts.push("talks");
  if (submission.resources.some((resource) => !doc.resources.some((existing) => existing.id === resource.id))) parts.push("resources");
  if (submission.videoLink && !sameVideoLink(submission.videoLink, currentVideoLink)) parts.push("video");
  if (submission.note) parts.push("note");
  return parts;
}

/**
 * The page with the speaker's talks and resources added. A talk the
 * speaker changed keeps the chair's summary and "best for"; a new talk
 * starts with none. The video needs the video site, so the server adds it.
 */
export function applySubmission(doc: SpeakerDoc, submission: Submission, parts: readonly SubmissionPart[]): SpeakerDoc {
  let talks = doc.talks;
  if (parts.includes("talks")) {
    const changed = new Set(changedTalks(doc, submission).map((talk) => talk.id));
    talks = doc.talks.map((talk) => {
      const sent = submission.talks.find((candidate) => candidate.id === talk.id);
      return sent && changed.has(talk.id) ? { ...talk, title: sent.title || talk.title, about: sent.about, takeaways: sent.takeaways } : talk;
    });
    for (const sent of submission.talks) {
      if (changed.has(sent.id) && !talks.some((talk) => talk.id === sent.id) && talks.length < MAX_TALKS) {
        talks = [...talks, { id: sent.id, title: sent.title || "Untitled talk", summary: "", about: sent.about, takeaways: sent.takeaways, bestFor: "" }];
      }
    }
  }
  let resources = doc.resources;
  if (parts.includes("resources")) {
    const added = submission.resources.filter((resource) => !doc.resources.some((existing) => existing.id === resource.id));
    resources = [...doc.resources, ...added.map((resource) => ({ ...resource, addedBy: "speaker" as const }))].slice(0, MAX_RESOURCES);
  }
  return { ...doc, talks, resources };
}

/** What is left of a submission once some parts were approved or discarded. */
export function withoutParts(submission: Submission, parts: readonly SubmissionPart[]): Submission {
  return {
    talks: parts.includes("talks") ? [] : submission.talks,
    resources: parts.includes("resources") ? [] : submission.resources,
    videoLink: parts.includes("video") ? "" : submission.videoLink,
    note: parts.includes("note") ? "" : submission.note,
  };
}

export function isEmptySubmission(submission: Submission): boolean {
  return submission.talks.length === 0 && submission.resources.length === 0 && !submission.videoLink && !submission.note;
}

/* ------------------------------------------------------------------ the code */

export function codeProblem(code: string): string | null {
  if (code.length < CODE_MIN) return `Choose a code of at least ${CODE_MIN} characters.`;
  if (code.length > CODE_MAX) return `Keep the code to ${CODE_MAX} characters or fewer.`;
  if (/\s/.test(code)) return "Leave spaces out of the code.";
  return null;
}

/** "2026-03-12" plus some days. */
export function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * True once a speaker's code has stopped working: 30 days after the last
 * meeting or event they are attached to. A speaker with no date yet keeps
 * a working code.
 */
export function codeExpired(lastDate: string | null, today: string): boolean {
  return Boolean(lastDate && isDate(lastDate) && today > addDays(lastDate, CODE_DAYS_AFTER));
}

/* ------------------------------------------------------------------ before and after the meeting */

export type Timing = "before" | "after" | "none";

/**
 * The date a speaker page is about: the soonest meeting or event that has
 * not happened yet, or once they all have, the latest one. "before" lasts
 * through the day of the meeting, in the site's time zone.
 */
export function pickCurrent<T extends { date: string }>(items: T[], today: string): { current: T | null; timing: Timing } {
  const dated = items.filter((item) => isDate(item.date));
  const coming = dated.filter((item) => item.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  if (coming[0]) return { current: coming[0], timing: "before" };
  const past = dated.sort((a, b) => b.date.localeCompare(a.date));
  if (past[0]) return { current: past[0], timing: "after" };
  return { current: null, timing: "none" };
}

/** The last date a speaker is attached to, for the code's 30 days. */
export function lastDate(items: { date: string }[]): string | null {
  const dated = items.map((item) => item.date).filter(isDate).sort();
  return dated[dated.length - 1] ?? null;
}

export type ResourceState = "open" | "wait" | "locked";

/**
 * Which of the three resource states a visitor sees. "Release only after
 * the meeting" keeps them closed for everyone until the meeting's day is
 * over; then "Group members only" asks for the private link.
 */
export function resourceState(input: { membersOnly: boolean; afterMeeting: boolean; timing: Timing; member: boolean }): ResourceState {
  if (input.afterMeeting && input.timing !== "after") return "wait";
  if (input.membersOnly && !input.member) return "locked";
  return "open";
}

/* ------------------------------------------------------------------ what the public page shows */

export function speakerPath(slug: string): string {
  return `/speakers/${slug}`;
}

export function speakerEditPath(slug: string): string {
  return `/speakers/${slug}/edit`;
}

/**
 * The cookie a right code earns: for this one speaker's page, unreadable by
 * scripts, and sent only over https once the site is live.
 */
export function speakerCookieOptions(slug: string, maxAge: number, production: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, secure: production, path: speakerEditPath(slug), maxAge };
}

/** A resource's own address. A members-only resource also needs the key. */
export function resourcePath(slug: string, resourceId: string, key?: string | null): string {
  return `/speakers/${slug}/resources/${resourceId}${key ? `?key=${encodeURIComponent(key)}` : ""}`;
}

/** The `from` value a speaker page's "Book a CEO interview" carries. */
export function interviewFrom(slug: string): `speaker-${string}` {
  return `speaker-${slug}`;
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** "A conversation with Sam Lee": the heading drawn, used until the chair writes another. */
export function defaultVideoHeading(name: string): string {
  return `A conversation with ${name || "the speaker"}`;
}

/** The text on the "Book or other link" button: the site it leads to. */
export function linkLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Link";
  }
}

export { paragraphs };

export type SpeakerStatus = "published" | "draft" | "waiting";
export const STATUS_LABEL: Record<SpeakerStatus, string> = {
  published: "Published",
  draft: "Draft",
  waiting: "Waiting for speaker",
};

/** The Page column: published; waiting for a speaker who can add to it and has not sent anything yet; or a draft. */
export function speakerStatus(input: { status: "draft" | "published"; accessOn: boolean; hasCode: boolean; submissionStatus: "none" | "saved" | "sent" }): SpeakerStatus {
  if (input.status === "published") return "published";
  if (input.accessOn && input.hasCode && input.submissionStatus !== "sent") return "waiting";
  return "draft";
}

/** The type a stored file is listed as. */
export function resourceTypeFor(contentType: string): ResourceType {
  if (contentType === "application/pdf") return "pdf";
  if (contentType.includes("presentationml")) return "powerpoint";
  if (contentType.includes("wordprocessingml")) return "word";
  if (contentType.includes("spreadsheetml")) return "excel";
  return "pdf";
}

/** A title from a file's name: "Q3 plan.pdf" becomes "Q3 plan". */
export function titleFromFilename(filename: string): string {
  return (
    filename
      .replace(/\.[a-z0-9]{1,5}$/i, "")
      .replace(/[-_]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200) || "Resource"
  );
}

/* ------------------------------------------------------------------ the request forms */

const CONSENT = "Tick the box to agree to be contacted. We cannot take your request without it.";
const needed = (max: number, message: string) => line(max).pipe(z.string().min(1, message));

/** The form on a speaker page: a guest seat before the meeting, a CEO interview after it. */
export const speakerRequestSchema = z.object({
  name: needed(160, "Enter your full name."),
  email: z.string().min(1, "Enter your email address.").pipe(emailAddress),
  company: needed(160, "Enter your company."),
  title: needed(160, "Enter your title."),
  employees: z.enum(EMPLOYEE_RANGES, "Choose the number of employees."),
  revenue: z.enum(REVENUE_RANGES, "Choose the annual revenue."),
  consent: z.literal("yes", CONSENT),
});
export type SpeakerRequest = z.infer<typeof speakerRequestSchema>;
