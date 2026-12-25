import { z } from "zod";
import { linkHost } from "@/features/add-ons/rules";
import type { PublicForm } from "./invitation";

/**
 * A dashboard's landing page: what the super admin can set, and what the
 * page then shows. No server imports here, so the screen, the page and the
 * tests can use it.
 *
 * The wording below is the approved wording for chairs. A dashboard for
 * somebody else brings its own.
 */

/** The three boxes of "Top of the page", as drawn. A box left empty shows these words. */
export const USUAL_TOP = {
  label: "For chairs · Human driven, AI powered",
  heading: "Build your authority. Grow your group.",
  intro: "A human driven, AI powered platform for your outreach and marketing: your own site, meeting and event pages, and every guest request, on your own domain.",
} as const;
export const TOP_MAX = { label: 120, heading: 180, intro: 600 } as const;

/** What a search engine shows. A box left empty shows these words, which follow the dashboard's name. */
export function usualSearch(name: string): SearchWording {
  return {
    title: `${name}: build your authority and grow your group`,
    description: "Your own site, your meeting and event pages, and every guest request on one board. A human driven, AI powered platform for chairs, by invitation.",
  };
}
export const SEARCH_MAX = { title: 90, description: 200 } as const;

export const LANDING_SECTIONS = ["features", "how", "domain", "suite", "invite"] as const;
export type LandingSection = (typeof LANDING_SECTIONS)[number];
export const SECTION_INFO: Record<LandingSection, { name: string; note: string }> = {
  features: { name: "What you get", note: "The eight feature cards." },
  how: { name: "How it works", note: "The three steps from invitation to a live site." },
  domain: { name: "Your domain", note: "The address a chair gets on their own domain." },
  suite: { name: "The suite", note: "The six steps, set under The suite below." },
  invite: { name: "Ask for your invitation", note: "The request form. Its questions are on Invitation form." },
};

export const BACKGROUNDS = ["hero", "domain", "invite"] as const;
export type Background = (typeof BACKGROUNDS)[number];
/** The dark sections, each with the picture it starts from: the front page templates' own. */
export const BACKGROUND_INFO: Record<Background, { name: string; picture: string }> = {
  hero: { name: "Top of the page", picture: "/front-page/hero-bg.jpg" },
  domain: { name: "Your domain", picture: "/front-page/meeting-bg.jpg" },
  invite: { name: "Ask for your invitation", picture: "/front-page/platform-bg.jpg" },
};

/** The suite in the order drawn. "here" is this dashboard; every other step is an add-on, by its `seed_key`. */
export const SUITE_STEPS = ["authority_desk", "here", "call_flow_tracker", "smart_scheduler", "premium_leads", "insta_newsletter"] as const;
export type SuiteStep = (typeof SUITE_STEPS)[number];
/** What each step does for a visitor. Its product's own name, description and link come from Add-ons. */
const STEP_LABEL: Record<SuiteStep, string> = {
  authority_desk: "Get known",
  here: "You are here",
  call_flow_tracker: "Hear the phone ring",
  smart_scheduler: "Book the conversation",
  premium_leads: "Reach decision-makers",
  insta_newsletter: "Stay in touch",
};
/** What a step is called on the super admin's screen while Add-ons has no such product. */
const STEP_NAME: Record<Exclude<SuiteStep, "here">, string> = {
  authority_desk: "The Authority Desk",
  call_flow_tracker: "Call Flow Tracker",
  smart_scheduler: "Smart Scheduler",
  premium_leads: "Premium Leads",
  insta_newsletter: "Insta-Newsletter",
};

const UPLOADED = /^\/files\/[0-9a-f-]{36}\/[\w.%-]+$/;
const background = (id: Background) =>
  z
    .object({
      on: z.boolean().default(false),
      picture: z.string().refine((value) => value === BACKGROUND_INFO[id].picture || UPLOADED.test(value)).catch(BACKGROUND_INFO[id].picture),
    })
    .prefault({ picture: BACKGROUND_INFO[id].picture });

const settingsSchema = z.object({
  top: z
    .object({
      label: z.string().max(TOP_MAX.label).default(USUAL_TOP.label),
      heading: z.string().max(TOP_MAX.heading).default(USUAL_TOP.heading),
      intro: z.string().max(TOP_MAX.intro).default(USUAL_TOP.intro),
    })
    .prefault({}),
  sections: z.array(z.object({ id: z.enum(LANDING_SECTIONS), on: z.boolean() })).default([]),
  backgrounds: z.object({ hero: background("hero"), domain: background("domain"), invite: background("invite") }).prefault({}),
  suite: z.array(z.object({ id: z.enum(SUITE_STEPS), on: z.boolean() })).default([]),
  search: z
    .object({
      title: z.string().max(SEARCH_MAX.title).default(""),
      description: z.string().max(SEARCH_MAX.description).default(""),
      /** The picture for shared links, or null while none has been uploaded. */
      picture: z.string().regex(UPLOADED).nullable().catch(null).default(null),
    })
    .prefault({}),
});
export type LandingSettings = z.infer<typeof settingsSchema>;

/** Every item once, in the order stored; one that is missing goes at the end, showing. `always` cannot be off. */
function complete<T extends string>(stored: { id: T; on: boolean }[], all: readonly T[], always: T): { id: T; on: boolean }[] {
  const seen = new Set<T>();
  const kept = stored.filter((item) => !seen.has(item.id) && seen.add(item.id));
  return [...kept, ...all.filter((id) => !seen.has(id)).map((id) => ({ id, on: true }))].map((item) => (item.id === always ? { ...item, on: true } : item));
}

/** What is stored, made whole. Nothing stored gives the page as drawn. */
export function readLandingSettings(stored: unknown): LandingSettings {
  const parsed = settingsSchema.safeParse(stored ?? {});
  const settings = parsed.success ? parsed.data : settingsSchema.parse({});
  return { ...settings, sections: complete(settings.sections, LANDING_SECTIONS, "invite"), suite: complete(settings.suite, SUITE_STEPS, "here") };
}

/** True when two copies would give the same page. Both come from `readLandingSettings`, which writes them in one order. */
export function sameLanding(a: LandingSettings, b: LandingSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/* ---------- the changes the screen can make ---------- */

/** The page never names Vistage: an independent platform, as the owner decided. */
export const words = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this to ${max} characters or fewer.`)
    .refine((text) => !/vistage/i.test(text), "This page never names Vistage. Choose other words.");

export const topSchema = z.object({
  label: words(TOP_MAX.label).transform((text) => text.replace(/\s+/g, " ")),
  heading: words(TOP_MAX.heading).transform((text) => text.replace(/\s+/g, " ")),
  intro: words(TOP_MAX.intro).transform((text) => text.replace(/\s+/g, " ")),
});
export type TopWording = z.infer<typeof topSchema>;

export const searchSchema = z.object({
  title: words(SEARCH_MAX.title).transform((text) => text.replace(/\s+/g, " ")),
  description: words(SEARCH_MAX.description).transform((text) => text.replace(/\s+/g, " ")),
});
export type SearchWording = z.infer<typeof searchSchema>;

/** The words as they are kept: the usual ones are not, so they go on following the dashboard's name. */
export function keptSearch(typed: SearchWording, name: string): SearchWording {
  const usual = usualSearch(name);
  return { title: typed.title === usual.title ? "" : typed.title, description: typed.description === usual.description ? "" : typed.description };
}
/** The words as they are shown. */
export function shownSearch(kept: SearchWording, name: string): SearchWording {
  const usual = usualSearch(name);
  return { title: kept.title || usual.title, description: kept.description || usual.description };
}

/** Every item exactly once, so an order can lose nothing. */
const orderOf = <T extends string>(all: readonly [T, ...T[]]) =>
  z.array(z.enum(all)).refine((ids) => ids.length === all.length && new Set(ids).size === all.length, "That order could not be read.");

export const landingChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("section"), id: z.enum(LANDING_SECTIONS), on: z.boolean() }),
  z.object({ kind: z.literal("sectionOrder"), ids: orderOf(LANDING_SECTIONS) }),
  z.object({ kind: z.literal("background"), id: z.enum(BACKGROUNDS), on: z.boolean() }),
  z.object({ kind: z.literal("backgroundOriginal"), id: z.enum(BACKGROUNDS) }),
  z.object({ kind: z.literal("step"), id: z.enum(SUITE_STEPS), on: z.boolean() }),
  z.object({ kind: z.literal("stepOrder"), ids: orderOf(SUITE_STEPS) }),
  z.object({ kind: z.literal("noSharePicture") }),
]);
export type LandingChange = z.infer<typeof landingChangeSchema>;

const setOn = <T extends { id: string; on: boolean }>(list: T[], id: string, on: boolean) => list.map((item) => (item.id === id ? { ...item, on } : item));
const inOrder = <T extends { id: string }>(list: T[], ids: readonly string[]) => ids.flatMap((id) => list.filter((item) => item.id === id));

/** The draft after one change. The screen shows this at once, and the server stores the same. */
export function applyLandingChange(settings: LandingSettings, change: LandingChange): LandingSettings {
  switch (change.kind) {
    case "section":
      return { ...settings, sections: setOn(settings.sections, change.id, change.on || change.id === "invite") };
    case "sectionOrder":
      return { ...settings, sections: inOrder(settings.sections, change.ids) };
    case "background":
      return withBackground(settings, change.id, { on: change.on });
    case "backgroundOriginal":
      return withBackground(settings, change.id, { picture: BACKGROUND_INFO[change.id].picture });
    case "step":
      return { ...settings, suite: setOn(settings.suite, change.id, change.on || change.id === "here") };
    case "stepOrder":
      return { ...settings, suite: inOrder(settings.suite, change.ids) };
    case "noSharePicture":
      return { ...settings, search: { ...settings.search, picture: null } };
  }
}

export function withBackground(settings: LandingSettings, id: Background, next: Partial<{ on: boolean; picture: string }>): LandingSettings {
  return { ...settings, backgrounds: { ...settings.backgrounds, [id]: { ...settings.backgrounds[id], ...next } } };
}

/* ---------- what the page shows ---------- */

/** One of the suite's products, as Add-ons has it. */
export type SuiteProduct = { seedKey: string | null; name: string; description: string; link: string };

export type LandingStep = { id: SuiteStep; here: boolean; label: string; name: string; text: string; link: string | null };

/** Everything a visitor's page needs, and nothing else. */
export type LandingView = {
  /** Printed beside the logo everywhere. */
  name: string;
  top: TopWording;
  /** The sections that show, in order. */
  sections: LandingSection[];
  /** The picture behind each dark section, or null for its solid colour. */
  backgrounds: Record<Background, string | null>;
  steps: LandingStep[];
  /** The form under "Ask for your invitation". */
  form: PublicForm;
  year: number;
  links: { signIn: string; terms: string; privacy: string };
  /**
   * Addresses the page prints as examples: where the dashboard is opened,
   * and the ready-made address a chair's site starts on. Read from the
   * platform's settings, so the page never names an address that is not real.
   */
  addresses: { app: string; starter: string };
  /** The line at the foot of the page: who keeps the platform. */
  credit: string;
};

export function landingView(input: {
  name: string;
  settings: LandingSettings;
  products: SuiteProduct[];
  form: PublicForm;
  year: number;
  links: LandingView["links"];
  addresses: LandingView["addresses"];
  credit: string;
}): LandingView {
  const { settings, products, name } = input;
  const steps = settings.suite.flatMap(({ id, on }): LandingStep[] => {
    if (!on) return [];
    const label = STEP_LABEL[id];
    if (id === "here") return [{ id, here: true, label, name, text: "Your site, outreach and marketing pages, with every guest and lead on one board.", link: null }];
    const product = products.find((one) => one.seedKey === id);
    return product ? [{ id, here: false, label, name: product.name, text: product.description, link: product.link }] : [];
  });
  return {
    name,
    top: {
      label: settings.top.label || USUAL_TOP.label,
      heading: settings.top.heading || USUAL_TOP.heading,
      intro: settings.top.intro || USUAL_TOP.intro,
    },
    // One step is not a flow: with no other product on, the suite is left out.
    sections: settings.sections.filter(({ id, on }) => on && (id !== "suite" || steps.length > 1)).map(({ id }) => id),
    backgrounds: {
      hero: settings.backgrounds.hero.on ? settings.backgrounds.hero.picture : null,
      domain: settings.backgrounds.domain.on ? settings.backgrounds.domain.picture : null,
      invite: settings.backgrounds.invite.on ? settings.backgrounds.invite.picture : null,
    },
    steps,
    form: input.form,
    year: input.year,
    links: input.links,
    addresses: input.addresses,
    credit: input.credit,
  };
}

const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six"] as const;
export const numberWord = (n: number): string => NUMBERS[n] ?? String(n);

/** One row of "The suite" on the super admin's screen. */
export type SuiteRow = { id: SuiteStep; name: string; note: string };

export function suiteRow(id: SuiteStep, dashboardName: string, products: SuiteProduct[]): SuiteRow {
  if (id === "here") return { id, name: dashboardName, note: 'This dashboard. Marked "You are here".' };
  const product = products.find((one) => one.seedKey === id);
  return product ? { id, name: product.name, note: linkHost(product.link) } : { id, name: STEP_NAME[id], note: "Not in Add-ons yet. Visitors do not see it." };
}
