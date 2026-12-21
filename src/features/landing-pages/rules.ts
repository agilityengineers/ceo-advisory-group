import { DESIGN_CHOICES, readDesignChoice, type DesignChoice } from "@/features/designs/registry";
import { INDUSTRY_MAX, MAX_CHOSEN_INDUSTRIES, readIndustries } from "@/features/industries/rules";
import { z } from "zod";
import { internalNameProblem, publicPageName } from "@/features/addresses/rules";
import { freePageName, pageNameProblem } from "@/features/chair-page/rules";
import { MAX_VIDEOS, videoCountSchema, type Video, type VideoCount } from "@/features/front-page/settings";
import { dealVideos } from "@/features/front-page/videos";
import { block, line, uuid } from "@/features/leads/rules";

/**
 * An AI landing page's rules: what a page holds, what the AI may write
 * and how its answer is checked, what the Landing pages screen and the
 * review screen may send, and the small pieces of wording the public
 * page builds from them.
 *
 * No server imports here on purpose: the screens, the public page and the
 * tests all read it.
 */

/* ------------------------------------------------------------------ the two AI services */

export const PROVIDERS = ["anthropic", "openai"] as const;
export type Provider = (typeof PROVIDERS)[number];

/** As drawn on the AI connection card and in the AI model list. */
export const PROVIDER_INFO: Record<Provider, { name: string; company: string; option: string; keyLabel: string; placeholder: string }> = {
  anthropic: {
    name: "Claude",
    company: "Anthropic",
    option: "Claude (Anthropic)",
    keyLabel: "Anthropic API key",
    placeholder: "Paste your Anthropic API key",
  },
  openai: {
    name: "ChatGPT",
    company: "OpenAI",
    option: "ChatGPT (OpenAI)",
    keyLabel: "OpenAI API key",
    placeholder: "Paste your OpenAI API key",
  },
};

/* ------------------------------------------------------------------ who a page is for */

/** "Company revenue" and "Number of employees", as drawn. */
export const REVENUE_SIZES = ["Any size", "Under $1M", "$1M to $4M", "$5M to $20M", "Over $20M"] as const;
export const EMPLOYEE_SIZES = ["Any size", "1 to 10", "11 to 50", "51 to 200", "201 to 500", "Over 500"] as const;
export type RevenueSize = (typeof REVENUE_SIZES)[number];

/**
 * Trusted Advisor groups are for leaders of professional service firms.
 * For them a page is set up by their profession and the industries they
 * serve, in place of company revenue and number of employees.
 */
export const ADVISOR_GROUP = "ta";
export function isAdvisorGroup(programId: string): boolean {
  return programId === ADVISOR_GROUP;
}
export const PAGE_PROFESSION_MAX = 60;
export type EmployeeSize = (typeof EMPLOYEE_SIZES)[number];

/** "Meeting to promote", as drawn. */
export const MEETING_MODES = ["next", "specific", "none"] as const;
export type MeetingMode = (typeof MEETING_MODES)[number];
export const MEETING_MODE_LABEL: Record<MeetingMode, string> = {
  next: "Next meeting of this group type (automatic)",
  specific: "A specific meeting",
  none: "None, promote the CEO interview only",
};

/** The sections a chair can switch off. The hero, the program, the local area and the closing always show. */
export const SECTION_IDS = ["meeting", "challenges", "chair", "videos", "faq"] as const;
export type SectionId = (typeof SECTION_IDS)[number];
export const SECTIONS: { id: SectionId; name: string; desc: string }[] = [
  { id: "meeting", name: "Next meeting", desc: "What is on at the meeting, and its speaker when there is one" },
  { id: "challenges", name: "Industry challenges", desc: "The issues this audience is working through" },
  { id: "chair", name: "Chair profile", desc: "Your photo, short bio and LinkedIn link" },
  { id: "videos", name: "Member videos", desc: "The videos you choose below, or your front page's testimonials" },
  { id: "faq", name: "Questions and answers", desc: "The questions this audience asks" },
];

/* ------------------------------------------------------------------ the chairs a page shows */

/**
 * How two chairs are shown: together in one card, their round photos
 * overlapping, or side by side with a card each. One chair has one look.
 */
export const CHAIR_LOOKS = ["together", "side"] as const;
export type ChairLook = (typeof CHAIR_LOOKS)[number];
export const CHAIR_LOOK_LABEL: Record<ChairLook, string> = {
  together: "Together, photos overlapping",
  side: "Side by side, a card each",
};

/**
 * A chair's choices for the chairs on one page. Nothing about a chair is
 * kept here but which of them it is: names, photos, bios and links are
 * read from their profiles as the page is read.
 */
export type ChairChoice = {
  /** Who comes first, by key (see `chairKey`). A chair not listed follows, in the site's own order. */
  order: string[];
  /** The chairs left off this page. */
  hidden: string[];
  look: ChairLook;
};

/** What a page calls one chair: their membership, or their name until they have one. */
export function chairKey(chair: { memberId?: string; name: string }): string {
  return chair.memberId ?? `name:${chair.name}`;
}

/**
 * The site's chairs as one page shows them. `all` is every chair in the
 * page's order; `shown` leaves out the ones the page hides. A chair who
 * joins later shows, at the end, until the page says otherwise.
 */
export function arrangeChairs<T extends { memberId?: string; name: string }>(chairs: T[], choice: Pick<ChairChoice, "order" | "hidden">): { all: T[]; shown: T[] } {
  const place = (chair: T) => {
    const at = choice.order.indexOf(chairKey(chair));
    return at === -1 ? choice.order.length + chairs.indexOf(chair) : at;
  };
  const all = [...chairs].sort((a, b) => place(a) - place(b));
  return { all, shown: all.filter((chair) => !choice.hidden.includes(chairKey(chair))) };
}

/** "NC" for Nina Chair: what a round photo shows for a chair with no photo. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const letters = words.length === 1 ? [words[0]] : [words[0], words[words.length - 1]];
  return letters.map((word) => word.charAt(0).toUpperCase()).join("");
}

/* ------------------------------------------------------------------ articles at the bottom */

/** Where a page's articles come from: the feeds on the site's front page, or one feed of the page's own. */
export const ARTICLE_SOURCES = ["front", "own"] as const;
export type ArticleSource = (typeof ARTICLE_SOURCES)[number];
export const ARTICLE_SOURCE_LABEL: Record<ArticleSource, string> = {
  front: "The feed on my front page",
  own: "Another RSS feed address",
};
/** How many posts the section shows. */
export const ARTICLE_COUNT = 3;

/** The articles section: off until the chair switches it on. */
export type ArticleChoice = { on: boolean; source: ArticleSource; url: string };

/* ------------------------------------------------------------------ what the AI writes */

/** One challenge card: a short title and a sentence or two. */
export type Challenge = { title: string; text: string };
export type Faq = { question: string; answer: string };

/**
 * The parts of a page the AI drafts and the chair reviews. Everything
 * else on the page comes from the site's own data.
 */
export type LandingCopy = {
  /** Who the page is for, in a few lowercase words: "manufacturing CEOs". */
  audience: string;
  /** The area's name as a page says it: "North Atlanta". */
  areaName: string;
  headline: string;
  intro: string;
  challenges: Challenge[];
  faqs: Faq[];
  /** The towns the group serves. */
  towns: string[];
  /** The sentence under "A group rooted in <area>". */
  areaIntro: string;
  /** For search engines and shared links. */
  seoTitle: string;
  seoDescription: string;
  /**
   * Two or three sentences on why the meeting the page promotes is worth
   * this audience's time. Empty when the page promotes no meeting. It
   * names no date, place or seat count: the page prints those itself.
   */
  meetingNote: string;
};

/** What the AI's answer must fit. A little tighter than what a chair may type, so a chair can always add a word. */
export const AI_LIMITS = {
  audience: [3, 60],
  areaName: [2, 60],
  headline: [10, 120],
  intro: [40, 600],
  challengeTitle: [3, 80],
  challengeText: [20, 320],
  challenges: [3, 6],
  question: [5, 140],
  answer: [10, 600],
  faqs: [3, 8],
  town: [2, 40],
  towns: [3, 12],
  areaIntro: [20, 320],
  seoTitle: [10, 80],
  seoDescription: [40, 200],
  meetingNote: [60, 500],
  /** A question the AI asks the chair before drafting, and how many it asks. */
  ask: [10, 200],
  asks: [3, 5],
} as const;

/** What the review screen accepts. */
export const EDIT_LIMITS = {
  audience: 60,
  areaName: 60,
  headline: 140,
  intro: 700,
  challengeTitle: 90,
  challengeText: 400,
  challenges: 8,
  question: 160,
  answer: 700,
  faqs: 10,
  town: 40,
  towns: 16,
  areaIntro: 400,
  seoTitle: 90,
  seoDescription: 300,
  meetingNote: 600,
} as const;

/** The questions the AI asks a chair before it drafts, and what a chair may answer. */
export const ANSWER_LIMITS = { question: 200, answer: 600, answers: 5 } as const;

const ENTITIES: Record<string, string> = { "&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };

/**
 * Text from the AI as plain text: tags, Markdown and control characters
 * taken out and spaces tidied. What is left is printed as text, never as
 * markup, so this is about what the page reads like, not about safety.
 */
export function plainText(value: string): string {
  return value
    .replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|\*|`)([^*`]+?)\1/g, "$2")
    .replace(/(^|\W)_([^_\n]+)_(?=\W|$)/g, "$1$2")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s*(?:[-*+\u2022]|\d+[.)])\s+/gm, "")
    .replace(/&(?:nbsp|amp|lt|gt|quot|#39|apos);/g, (entity) => ENTITIES[entity] ?? " ")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028\u2029\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Links and email addresses have no place in what the AI writes. */
const LINKISH = /(?:https?:\/\/|www\.|[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z])/i;

/** A piece of AI text: made plain, then held to its length. */
function aiText([min, max]: readonly [number, number], what: string) {
  return z
    .string()
    .transform(plainText)
    .pipe(
      z
        .string()
        .min(min, `${what} is too short.`)
        .max(max, `${what} is too long.`)
        .refine((value) => !LINKISH.test(value), `${what} has a link or an email address in it.`),
    );
}

const L = AI_LIMITS;

/** The meeting wording: nothing at all (the page promotes no meeting), or a few sentences held to their length. */
const aiNote = z
  .string()
  .optional()
  .transform((value) => plainText(value ?? ""))
  .pipe(
    z
      .string()
      .max(L.meetingNote[1], "The meeting wording is too long.")
      .refine((value) => value === "" || value.length >= L.meetingNote[0], "The meeting wording is too short.")
      .refine((value) => !LINKISH.test(value), "The meeting wording has a link or an email address in it."),
  );

/**
 * The check the AI's answer must pass before anything is saved. Keys it
 * was not asked for (a different button, program facts, a link) are
 * dropped here, so they never reach a page.
 */
export const aiCopySchema = z.object({
  audience: aiText(L.audience, "The audience"),
  areaName: aiText(L.areaName, "The area's name"),
  headline: aiText(L.headline, "The headline"),
  intro: aiText(L.intro, "The introduction"),
  challenges: z
    .array(z.object({ title: aiText(L.challengeTitle, "A challenge's title"), text: aiText(L.challengeText, "A challenge") }))
    .min(L.challenges[0], "There are too few challenges.")
    .max(L.challenges[1], "There are too many challenges."),
  faqs: z
    .array(z.object({ question: aiText(L.question, "A question"), answer: aiText(L.answer, "An answer") }))
    .min(L.faqs[0], "There are too few questions.")
    .max(L.faqs[1], "There are too many questions."),
  towns: z
    .array(aiText(L.town, "A town"))
    .min(L.towns[0], "There are too few towns.")
    .max(L.towns[1], "There are too many towns.")
    .transform(uniqueTowns),
  areaIntro: aiText(L.areaIntro, "The local area sentence"),
  seoTitle: aiText(L.seoTitle, "The page title"),
  seoDescription: aiText(L.seoDescription, "The description"),
  meetingNote: aiNote,
});

/**
 * The shape the AI is asked to return, for its structured output. Only
 * the shape: the lengths and plain-text rules are checked afterwards by
 * `checkAiCopy`, whatever the service promised.
 */
export const aiCopyShape = z.object({
  audience: z.string().describe('Who the page is for, in a few lowercase words that read well after "What" and before "are working through", such as "manufacturing CEOs".'),
  areaName: z.string().describe('The local area\'s name as it reads after "A group rooted in", such as "North Atlanta".'),
  headline: z.string().describe("The page's main headline, aimed at this industry in this area. One sentence, no full stop."),
  intro: z.string().describe("Two or three sentences under the headline on what running a company in this industry is like and how a peer group helps."),
  challenges: z
    .array(z.object({ title: z.string().describe("A short title for one issue."), text: z.string().describe("One or two sentences on the issue and how peers help.") }))
    .describe("Four issues leaders in this industry are working through."),
  faqs: z
    .array(z.object({ question: z.string().describe("A question this audience asks."), answer: z.string().describe("A short, factual answer.") }))
    .describe("Four questions this audience asks about the group, with answers."),
  towns: z.array(z.string().describe("One town's name.")).describe("Six to eight towns in the local area."),
  areaIntro: z.string().describe("One sentence about members leading companies across this area, close enough to meet in person every month."),
  seoTitle: z.string().describe("The page title for search results and shared links, under 70 characters."),
  seoDescription: z.string().describe("The description for search results and shared links, under 160 characters."),
  meetingNote: z
    .string()
    .describe("Two or three sentences on why the meeting the page promotes is worth this audience's time, with no date, time, place or seat count. An empty string when no meeting is given."),
});

/** The shape of the questions the AI asks a chair before it drafts. */
export const aiQuestionsShape = z.object({
  questions: z.array(z.string().describe("One short question for the Chair, ending with a question mark.")).describe("Three to five questions."),
});

export type QuestionsCheck = { ok: true; questions: string[] } | { ok: false };

/**
 * Checks the questions the AI sent back: plain text, a sensible length, no
 * links, no repeats. A question that does not fit is left out; with fewer
 * than three left, the answer is refused.
 */
export function checkAiQuestions(raw: unknown): QuestionsCheck {
  const parsed = z.object({ questions: z.array(z.string()).max(20) }).safeParse(raw);
  if (!parsed.success) return { ok: false };
  const seen = new Set<string>();
  const questions: string[] = [];
  for (const asked of parsed.data.questions) {
    const question = plainText(asked);
    const key = question.toLowerCase();
    if (question.length < L.ask[0] || question.length > L.ask[1] || LINKISH.test(question) || seen.has(key)) continue;
    seen.add(key);
    questions.push(question);
  }
  if (questions.length < L.asks[0]) return { ok: false };
  return { ok: true, questions: questions.slice(0, L.asks[1]) };
}

/** The shape of the meeting wording on its own, for "Draft this wording again". */
export const aiNoteShape = z.object({
  meetingNote: z.string().describe("Two or three sentences on why this meeting is worth this audience's time, with no date, time, place or seat count."),
});

export type NoteCheck = { ok: true; note: string } | { ok: false };

/** Checks meeting wording drafted on its own. Here it may not be empty: it was asked for. */
export function checkAiNote(raw: unknown): NoteCheck {
  const parsed = z.object({ meetingNote: aiNote }).safeParse(raw);
  if (!parsed.success || parsed.data.meetingNote === "") return { ok: false };
  return { ok: true, note: parsed.data.meetingNote };
}

export type AiCheck = { ok: true; copy: LandingCopy } | { ok: false; problems: string[] };

/** Checks and tidies what the AI sent back. Anything that does not fit is refused, never patched. */
export function checkAiCopy(raw: unknown): AiCheck {
  const parsed = aiCopySchema.safeParse(raw);
  if (!parsed.success) return { ok: false, problems: [...new Set(parsed.error.issues.map((issue) => issue.message))].slice(0, 8) };
  return { ok: true, copy: parsed.data };
}

function uniqueTowns(towns: string[]): string[] {
  const seen = new Set<string>();
  return towns.filter((town) => {
    const key = town.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/* ------------------------------------------------------------------ one page */

export type LandingDoc = {
  /** The page name in /for/<slug>. */
  slug: string;
  /** As the chair typed it: "Manufacturing". Also how the board names where a lead came from. */
  industry: string;
  /** The group type: one of the Vistage programs. */
  programId: string;
  /** As the chair typed it: "North Atlanta, or a list of cities". */
  area: string;
  revenue: RevenueSize;
  employees: EmployeeSize;
  /** On a Trusted Advisor page: the readers' profession, or empty for any. */
  profession: string;
  /** On a Trusted Advisor page: the industries the readers serve, from the platform's list. */
  industriesServed: string[];
  /** "Angle or pain points", as the chair typed it. */
  angle: string;
  /** The AI service that drafted the page. */
  provider: Provider;
  meeting: { mode: MeetingMode; meetingId: string };
  sections: Record<SectionId, boolean>;
  /** Member videos: how many one visit shows, and the videos the chair chose for this page. */
  memberVideos: MemberVideos;
  copy: LandingCopy;
  /**
   * The meeting the meeting wording was written or last checked for.
   * Visitors see the wording only while that is still the meeting the page
   * promotes, with the same speaker and talk.
   */
  noteFor: NoteFor | null;
  /** What the chair answered when the AI asked before drafting. Facts for the AI, never printed on the page. */
  answers: Answer[];
  /** Which chairs the page shows, in what order, and how two are shown. */
  chairs: ChairChoice;
  /** The articles section at the bottom of the page. */
  articles: ArticleChoice;
  /** The page's own design, or "site" to follow the front page (src/features/designs/registry.ts). */
  design: DesignChoice;
};

/**
 * A page's own choice of member videos. `ids` are videos in the site's
 * Videos list; with none chosen the page uses the front page's
 * Testimonials videos.
 */
export type MemberVideos = { count: VideoCount; ids: string[] };

export type Answer = { question: string; answer: string };

/** A meeting, and the speaker and talk it had, as one small record to compare. */
export type NoteFor = { meetingId: string; speaker: string };

/** A speaker and their talk as one line to compare, or nothing when the meeting has no speaker. */
export function speakerKey(speaker: { name: string; talkTitle: string } | null | undefined): string {
  if (!speaker) return "";
  return `${speaker.name} | ${speaker.talkTitle}`.replace(/\s+/g, " ").trim().toLowerCase().slice(0, 300);
}

/**
 * True while the meeting wording still belongs on the page: it was written
 * for the meeting the page promotes now, and that meeting has the same
 * speaker and talk as it had then.
 */
export function noteIsCurrent(noteFor: NoteFor | null, now: NoteFor | null): boolean {
  return noteFor !== null && now !== null && noteFor.meetingId === now.meetingId && noteFor.speaker === now.speaker;
}

/** More chairs than any site shows: a guard on what a stored page may hold. */
const MAX_CHAIRS = 8;

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const flag = (value: unknown, fallback: boolean): boolean => (typeof value === "boolean" ? value : fallback);
const pick = <T extends string>(options: readonly T[], value: unknown, fallback: T): T => options.find((option) => option === value) ?? fallback;
const list = (value: unknown, max: number): unknown[] => (Array.isArray(value) ? value.slice(0, max) : []);

export function emptyCopy(): LandingCopy {
  return { audience: "", areaName: "", headline: "", intro: "", challenges: [], faqs: [], towns: [], areaIntro: "", seoTitle: "", seoDescription: "", meetingNote: "" };
}

/** Reads a stored page, whatever was stored, into the shape the pages expect. */
export function readDoc(raw: unknown): LandingDoc {
  const doc = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const meeting = (doc.meeting && typeof doc.meeting === "object" ? doc.meeting : {}) as Record<string, unknown>;
  const sections = (doc.sections && typeof doc.sections === "object" ? doc.sections : {}) as Record<string, unknown>;
  const copy = (doc.copy && typeof doc.copy === "object" ? doc.copy : {}) as Record<string, unknown>;
  const memberVideos = (doc.memberVideos && typeof doc.memberVideos === "object" ? doc.memberVideos : {}) as Record<string, unknown>;
  const noteFor = (doc.noteFor && typeof doc.noteFor === "object" ? doc.noteFor : null) as Record<string, unknown> | null;
  const noteMeeting = noteFor ? text(noteFor.meetingId, 36) : "";
  const chairs = (doc.chairs && typeof doc.chairs === "object" ? doc.chairs : {}) as Record<string, unknown>;
  const articles = (doc.articles && typeof doc.articles === "object" ? doc.articles : {}) as Record<string, unknown>;
  const keys = (value: unknown): string[] => [...new Set(list(value, MAX_CHAIRS).flatMap((key) => (typeof key === "string" && key.length > 0 && key.length <= 200 ? [key] : [])))];
  const E = EDIT_LIMITS;
  const A = ANSWER_LIMITS;
  const meetingId = text(meeting.meetingId, 36);
  return {
    slug: text(doc.slug, 60),
    industry: text(doc.industry, 80),
    programId: text(doc.programId, 20) || "ce",
    area: text(doc.area, 200),
    revenue: pick(REVENUE_SIZES, doc.revenue, "Any size"),
    employees: pick(EMPLOYEE_SIZES, doc.employees, "Any size"),
    profession: text(doc.profession, PAGE_PROFESSION_MAX),
    industriesServed: readIndustries(doc.industriesServed),
    angle: text(doc.angle, 1000),
    provider: pick(PROVIDERS, doc.provider, "anthropic"),
    meeting: { mode: pick(MEETING_MODES, meeting.mode, "next"), meetingId: uuid.safeParse(meetingId).success ? meetingId : "" },
    sections: {
      // A page made before this section existed keeps the page it had until its chair switches the section on.
      meeting: flag(sections.meeting, false),
      challenges: flag(sections.challenges, true),
      chair: flag(sections.chair, true),
      videos: flag(sections.videos, true),
      faq: flag(sections.faq, true),
    },
    memberVideos: {
      count: memberVideos.count === 6 ? 6 : 3,
      ids: [...new Set(list(memberVideos.ids, MAX_VIDEOS).filter((id): id is string => uuid.safeParse(id).success))],
    },
    copy: {
      audience: text(copy.audience, E.audience),
      areaName: text(copy.areaName, E.areaName),
      headline: text(copy.headline, E.headline),
      intro: text(copy.intro, E.intro),
      challenges: list(copy.challenges, E.challenges).flatMap((item): Challenge[] => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const title = text(row.title, E.challengeTitle);
        const body = text(row.text, E.challengeText);
        return title || body ? [{ title, text: body }] : [];
      }),
      faqs: list(copy.faqs, E.faqs).flatMap((item): Faq[] => {
        if (!item || typeof item !== "object") return [];
        const row = item as Record<string, unknown>;
        const question = text(row.question, E.question);
        const answer = text(row.answer, E.answer);
        return question || answer ? [{ question, answer }] : [];
      }),
      towns: list(copy.towns, E.towns).flatMap((town) => {
        const name = text(town, E.town).trim();
        return name ? [name] : [];
      }),
      areaIntro: text(copy.areaIntro, E.areaIntro),
      seoTitle: text(copy.seoTitle, E.seoTitle),
      seoDescription: text(copy.seoDescription, E.seoDescription),
      meetingNote: text(copy.meetingNote, E.meetingNote),
    },
    noteFor: noteFor && uuid.safeParse(noteMeeting).success ? { meetingId: noteMeeting, speaker: text(noteFor.speaker, 300) } : null,
    answers: list(doc.answers, A.answers).flatMap((item): Answer[] => {
      if (!item || typeof item !== "object") return [];
      const row = item as Record<string, unknown>;
      const question = text(row.question, A.question).trim();
      const answer = text(row.answer, A.answer).trim();
      return question && answer ? [{ question, answer }] : [];
    }),
    // A page made before the choice existed keeps a card for each chair, as it had.
    chairs: { order: keys(chairs.order), hidden: keys(chairs.hidden), look: pick(CHAIR_LOOKS, chairs.look, "side") },
    articles: { on: flag(articles.on, false), source: pick(ARTICLE_SOURCES, articles.source, "front"), url: text(articles.url, 500).trim() },
    // A page made before the choice existed follows the front page, as it did.
    design: readDesignChoice(doc.design),
  };
}

export function sameDoc(a: LandingDoc, b: LandingDoc): boolean {
  return JSON.stringify(readDoc(a)) === JSON.stringify(readDoc(b));
}

/* ------------------------------------------------------------------ what the screens send */

/** "Generate a landing page with AI". */
export const generateSchema = z.object({
  industry: line(80).pipe(z.string().min(2, "Enter the industry, such as Manufacturing.")),
  programId: z.string().regex(/^[a-z0-9_]{1,20}$/, "Choose a group type."),
  area: line(200).pipe(z.string().min(2, "Enter the local area, such as North Atlanta.")),
  revenue: z.enum(REVENUE_SIZES, "Choose a company revenue."),
  employees: z.enum(EMPLOYEE_SIZES, "Choose a number of employees."),
  /** Asked for a Trusted Advisor page only; empty means any profession. */
  profession: line(PAGE_PROFESSION_MAX).optional(),
  industriesServed: z.array(line(INDUSTRY_MAX)).max(MAX_CHOSEN_INDUSTRIES, `Choose ${MAX_CHOSEN_INDUSTRIES} industries or fewer.`).optional(),
  angle: block(1000),
  meetingMode: z.enum(MEETING_MODES, "Choose the meeting to promote."),
  meetingId: z.union([z.literal(""), uuid]),
  provider: z.enum(PROVIDERS, "Choose an AI model."),
  /** The AI's questions with the chair's answers. A question left unanswered is dropped. */
  answers: z
    .array(z.object({ question: line(ANSWER_LIMITS.question), answer: block(ANSWER_LIMITS.answer) }))
    .max(ANSWER_LIMITS.answers, `Answer ${ANSWER_LIMITS.answers} questions or fewer.`)
    .default([])
    .transform((rows) => rows.filter((row) => row.question && row.answer)),
});
export type GenerateInput = z.infer<typeof generateSchema>;

const E = EDIT_LIMITS;

/** What the review screen saves: the AI's wording as the chair edited it, the page name, the meeting and the sections. */
export const editSchema = z.object({
  slug: z
    .string()
    .max(200)
    .transform((value) => value.trim().toLowerCase()),
  meeting: z.object({ mode: z.enum(MEETING_MODES), meetingId: z.union([z.literal(""), uuid]) }),
  sections: z.object({ meeting: z.boolean(), challenges: z.boolean(), chair: z.boolean(), videos: z.boolean(), faq: z.boolean() }),
  memberVideos: z.object({ count: videoCountSchema, ids: z.array(uuid).max(MAX_VIDEOS) }),
  /** "Keep this wording": the chair has read the meeting wording against the meeting the page promotes now. */
  keepNote: z.boolean().optional(),
  /**
   * The meeting, with its speaker and talk, that the screen was showing
   * when this was sent, or null when it showed none. Wording is tied to a
   * meeting only if this is still the meeting the page promotes.
   */
  seenMeeting: z.object({ meetingId: uuid, speaker: z.string().max(300) }).nullable().optional(),
  chairs: z.object({
    order: z.array(z.string().min(1).max(200)).max(MAX_CHAIRS),
    hidden: z.array(z.string().min(1).max(200)).max(MAX_CHAIRS),
    look: z.enum(CHAIR_LOOKS),
  }),
  articles: z.object({ on: z.boolean(), source: z.enum(ARTICLE_SOURCES), url: line(500) }),
  /** The page's own design. Left out, the page keeps the one it has. */
  design: z.enum(DESIGN_CHOICES).optional(),
  copy: z.object({
    audience: line(E.audience),
    areaName: line(E.areaName),
    headline: line(E.headline),
    intro: block(E.intro),
    challenges: z
      .array(z.object({ title: line(E.challengeTitle), text: block(E.challengeText) }))
      .max(E.challenges, `A page can have ${E.challenges} challenges.`),
    faqs: z.array(z.object({ question: line(E.question), answer: block(E.answer) })).max(E.faqs, `A page can have ${E.faqs} questions.`),
    towns: z.array(line(E.town)).max(E.towns, `List ${E.towns} towns or fewer.`),
    areaIntro: block(E.areaIntro),
    seoTitle: line(E.seoTitle),
    seoDescription: block(E.seoDescription),
    meetingNote: block(E.meetingNote),
  }),
});
export type EditInput = z.infer<typeof editSchema>;

/** "Search and share text" on the Landing pages screen. */
export const searchTextSchema = z.object({ seoTitle: line(E.seoTitle), seoDescription: block(E.seoDescription) });

/**
 * Which meeting the meeting wording belongs to after a save. Wording the
 * chair rewrote, or chose to keep, is theirs for the meeting the page
 * promotes now. Wording left as it was stays with the meeting it was
 * written for, so a save of something else never puts old wording back
 * on the page.
 */
export function noteForAfterEdit(before: LandingDoc, after: LandingDoc, now: NoteFor | null, keep: boolean): NoteFor | null {
  if (!after.copy.meetingNote) return null;
  const rewritten = after.copy.meetingNote !== before.copy.meetingNote;
  return (rewritten || keep) && now ? now : before.noteFor;
}

/** The edited page as it will be stored: empty rows dropped. */
export function applyEdit(doc: LandingDoc, values: EditInput): LandingDoc {
  const { copy } = values;
  return readDoc({
    ...doc,
    slug: values.slug,
    meeting: values.meeting.mode === "specific" ? values.meeting : { mode: values.meeting.mode, meetingId: "" },
    sections: values.sections,
    memberVideos: values.memberVideos,
    chairs: values.chairs,
    articles: values.articles,
    design: values.design ?? doc.design,
    copy: {
      ...copy,
      challenges: copy.challenges.filter((row) => row.title || row.text),
      faqs: copy.faqs.filter((row) => row.question || row.answer),
      towns: uniqueTowns(copy.towns.filter(Boolean)),
    },
  });
}

/** What must be right before a page can be saved, by field. */
export function draftProblems(doc: LandingDoc): Record<string, string> {
  const errors: Record<string, string> = {};
  const slug = pageNameProblem(doc.slug);
  if (slug) errors.slug = doc.slug ? slug : "Enter a short page name, such as manufacturing-north-atlanta.";
  const internal = internalNameProblem(doc.slug);
  if (!slug && internal) errors.slug = internal;
  doc.copy.challenges.forEach((row, index) => {
    if (!row.title) errors[`copy.challenges.${index}.title`] = "Give this challenge a title, or remove it.";
    if (!row.text) errors[`copy.challenges.${index}.text`] = "Describe this challenge, or remove it.";
  });
  doc.copy.faqs.forEach((row, index) => {
    if (!row.question) errors[`copy.faqs.${index}.question`] = "Enter the question, or remove it.";
    if (!row.answer) errors[`copy.faqs.${index}.answer`] = "Enter the answer, or remove it.";
  });
  if (doc.articles.on && doc.articles.source === "own" && !doc.articles.url) {
    errors["articles.url"] = "Enter the address of an RSS feed, or choose the feed on your front page.";
  }
  return errors;
}

/** What must also be right before visitors can see the page. */
export function publishProblems(doc: LandingDoc): Record<string, string> {
  const errors = draftProblems(doc);
  const { copy } = doc;
  if (!copy.headline) errors["copy.headline"] = "Enter a headline.";
  if (!copy.intro) errors["copy.intro"] = "Enter an introduction.";
  if (!copy.audience) errors["copy.audience"] = "Say who the page is for, such as manufacturing CEOs.";
  if (!copy.areaName) errors["copy.areaName"] = "Enter the area's name, such as North Atlanta.";
  if (!copy.seoTitle) errors["copy.seoTitle"] = "Enter a page title for search and shared links.";
  if (!copy.seoDescription) errors["copy.seoDescription"] = "Enter a description for search and shared links.";
  if (doc.meeting.mode === "specific" && !doc.meeting.meetingId) errors["meeting.meetingId"] = "Choose the meeting to promote.";
  return errors;
}

/* ------------------------------------------------------------------ member videos */

/**
 * The member videos one visit to a landing page shows. They are dealt
 * from the videos the chair chose for the page, as far as they are in the
 * site's Videos list today; with none of them there, from the front
 * page's Testimonials videos.
 */
export function landingVideos(all: readonly Video[], choice: MemberVideos, random?: () => number): Video[] {
  const chosen = all.filter((video) => choice.ids.includes(video.id));
  const pool = chosen.length > 0 ? chosen : all.filter((video) => video.placement === "testimonials");
  return dealVideos(pool, choice.count, random);
}

/* ------------------------------------------------------------------ addresses and wording */

export function landingPath(slug: string): string {
  return `/for/${slug}`;
}

/** The `from` value a landing page's interview buttons carry. */
export function landingFrom(slug: string): `landing-${string}` {
  return `landing-${slug}`;
}

/** A page name from the industry and the area: "manufacturing-north-atlanta", free on the site, with no internal Vistage group name in it. */
export function suggestSlug(industry: string, area: string, taken: ReadonlySet<string>): string {
  const wanted = publicPageName(`${industry} ${area}`).slice(0, 50).replace(/-+$/g, "") || "landing-page";
  return freePageName(wanted, taken);
}

const capital = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

/** How the dashboard names a page: "Manufacturing CEOs · North Atlanta". */
export function pageTitle(doc: Pick<LandingDoc, "industry" | "area" | "copy">): string {
  const who = capital(doc.copy.audience) || doc.industry;
  const where = doc.copy.areaName || doc.area;
  return [who, where].filter(Boolean).join(" · ") || "Untitled page";
}

/**
 * "[Company size]": the revenue the chair chose, else the number of
 * employees, else nothing. A Trusted Advisor page is set up by profession instead.
 */
export function sizeText(doc: Pick<LandingDoc, "revenue" | "employees"> & Partial<Pick<LandingDoc, "profession">>): string {
  if (doc.profession) return doc.profession;
  if (doc.revenue !== "Any size") return doc.revenue;
  if (doc.employees !== "Any size") return `${doc.employees} employees`;
  return "";
}

/** "Alpharetta, Johns Creek and Roswell". */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** The line under the hero: the first six towns, as drawn. */
export function servingLine(towns: string[]): string {
  return towns.length > 0 ? `Serving ${joinNames(towns.slice(0, 6))}` : "";
}

/**
 * The program's "who" as the line under the program's name: "For CEOs,
 * presidents and founders of companies with...". The first word keeps
 * its capital when it is an abbreviation, such as CEOs or VPs.
 */
export function forWho(who: string): string {
  const clean = who.trim();
  if (!clean) return "";
  const first = clean.split(/\s+/)[0] ?? "";
  const keep = /^[A-Z]{2,}/.test(first);
  return `For ${keep ? clean : clean.charAt(0).toLowerCase() + clean.slice(1)}`;
}

/** A chair's first name, for "Book a CEO interview with Clarence." */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

/** "4 guest seats left", "1 guest seat left" or "No guest seats left". */
export function seatsText(seats: number): string {
  if (seats <= 0) return "No guest seats left";
  return `${seats} guest ${seats === 1 ? "seat" : "seats"} left`;
}

/** Visitors that are programs, not people. Their visits are not counted. */
const BOTS = /bot|crawl|spider|slurp|archiver|facebookexternalhit|embedly|preview|monitor|uptime|pingdom|lighthouse|headless|phantom|curl|wget|python|go-http|java\/|okhttp|node-fetch|axios|httpclient|scrapy/i;

export function looksLikeBot(userAgent: string | null | undefined): boolean {
  const agent = (userAgent ?? "").trim();
  return agent === "" || BOTS.test(agent);
}
