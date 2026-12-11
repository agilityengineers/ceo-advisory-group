import { z } from "zod";

/**
 * The chair page's rules: what a page holds, what the Chair page screen
 * may send, and how a page name is checked.
 *
 * This file has no server imports on purpose. The screen, the public
 * page and the tests all read it.
 */

export const MODES = ["own", "vistage"] as const;
export type Mode = (typeof MODES)[number];

/** As written on the two choices under "Where your chair page lives". */
export const MODE_INFO: Record<Mode, { title: string; note: string }> = {
  own: {
    title: "A page on my own site",
    note: "Build your chair page here. It lives on your domain and matches the rest of your site.",
  },
  vistage: {
    title: "The page Vistage provides",
    note: "Send people to your chair page on vistage.com. Nothing to build or keep up to date here.",
  },
};

export const MAIN_BUTTONS = ["interview", "meeting"] as const;
export type MainButton = (typeof MAIN_BUTTONS)[number];
export const MAIN_BUTTON_LABEL: Record<MainButton, string> = {
  interview: "Book a CEO interview",
  meeting: "See my next meeting",
};

export const LINK_TARGETS = ["meeting", "advisors"] as const;
export type LinkTarget = (typeof LINK_TARGETS)[number];
/** As listed under "Links to" in the groups table. */
export const LINKS_TO_LABEL: Record<LinkTarget, string> = {
  meeting: "Next meeting page",
  advisors: "Trusted Advisors page",
};
/** As written on a group's card on the chair page. */
export const GROUP_LINK_LABEL: Record<LinkTarget, string> = {
  meeting: "See the next meeting",
  advisors: "Meet the Trusted Advisors",
};

export const MAX_EXPERIENCE = 12;
export const MAX_GROUPS = 12;
export const PAGE_NAME_MAX = 60;

/* ------------------------------------------------------------------ page name */

/** A name turned into a page name: "Clarence Williams" gives "clarence-williams". */
export function suggestPageName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, PAGE_NAME_MAX)
    .replace(/-+$/g, "");
}

/** What is wrong with a page name, in plain words, or null when it is fine. */
export function pageNameProblem(slug: string): string | null {
  if (!slug) return "Enter a page name, such as your own name.";
  if (slug.length > PAGE_NAME_MAX) return `Keep the page name to ${PAGE_NAME_MAX} characters or fewer.`;
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(slug)) {
    return "Use lowercase letters, numbers and hyphens only, starting and ending with a letter or number.";
  }
  return null;
}

/** A free page name: the wanted one, or the wanted one with the first number that is not taken. */
export function freePageName(wanted: string, taken: ReadonlySet<string>): string {
  const base = wanted || "chair";
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, PAGE_NAME_MAX - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
  return base;
}

/* ------------------------------------------------------------------ names */

/**
 * The one Name field here against the profile's first and last name. The
 * first word is the first name and the rest the last, which reads back as
 * exactly what was typed.
 */
export function splitName(full: string): { firstName: string; lastName: string } {
  const clean = full.replace(/\s+/g, " ").trim();
  const space = clean.indexOf(" ");
  if (space < 0) return { firstName: clean, lastName: "" };
  return { firstName: clean.slice(0, space), lastName: clean.slice(space + 1) };
}

export function joinName(firstName: string | null | undefined, lastName: string | null | undefined): string {
  return [firstName, lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/* ------------------------------------------------------------------ what the screen sends */

const line = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim())
    .pipe(z.string().max(max, `Keep this to ${max} characters or fewer.`));

const block = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\r\n/g, "\n").trim())
    .pipe(z.string().max(max, `Keep this to ${max} characters or fewer.`));

/** A link someone typed: accepts "vistage.com/chairs/me" and stores it with https://. Empty stays empty. */
export const typedLink = z
  .string()
  .trim()
  .max(500, "That link is too long.")
  .transform((value, context) => {
    if (!value) return "";
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const url = new URL(withScheme);
      if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".") || url.username || url.password) {
        throw new Error("not a web link");
      }
      return url.toString();
    } catch {
      context.addIssue({ code: "custom", message: "Enter the full link, such as https://www.vistage.com/chairs/you." });
      return z.NEVER;
    }
  });

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

export const groupSchema = z.object({
  /** Set for a group that is already stored. */
  id: uuid.optional(),
  name: line(120).pipe(z.string().min(1, "Give the group a name.")),
  /** One of the Vistage programs, or null for a type the chair typed. */
  programId: z.union([z.string().regex(/^[a-z0-9_]{1,20}$/), z.null()]),
  customType: line(60),
  description: line(300),
  linksTo: z.enum(LINK_TARGETS),
});
export type GroupInput = z.infer<typeof groupSchema>;

/** Everything the Chair page screen sends when "Save" is pressed. */
export const chairPageSchema = z.object({
  memberId: uuid,
  mode: z.enum(MODES),
  vistageUrl: typedLink,
  name: line(160),
  cityState: line(120),
  tagline: line(200),
  story: block(2000),
  approach: block(2000),
  experience: z.array(line(200)).max(40),
  groups: z.array(groupSchema).max(MAX_GROUPS, `A chair page can list ${MAX_GROUPS} groups.`),
  slug: z.string().max(200).transform((value) => value.trim().toLowerCase()),
  showVideo: z.boolean(),
  videoLink: z.string().max(2000),
  showQuote: z.boolean(),
  quoteText: block(600),
  quoteName: line(120),
  quoteTitle: line(120),
  quoteCompany: line(120),
  showVistageLink: z.boolean(),
  mainButton: z.enum(MAIN_BUTTONS),
});
export type ChairPageInput = z.infer<typeof chairPageSchema>;

/** The field names the screen marks when something is refused. */
export type ChairPageField = keyof ChairPageInput | "photo" | `groups.${number}`;

/* ------------------------------------------------------------------ what the pages show */

/** "Member name, title, company", leaving out what was not given. */
export function quoteAttribution(quote: { name: string; title: string; company: string }): string {
  return [quote.name, quote.title, quote.company].map((part) => part.trim()).filter(Boolean).join(", ");
}

/** Plain text as paragraphs: a blank line starts a new one. */
export function paragraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
}
