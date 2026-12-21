import { designLabel } from "@/features/designs/registry";
import { z } from "zod";
import { STANDARD_PRIVACY_POLICY, STANDARD_TERMS_OF_SERVICE } from "./legal-defaults";

/**
 * The front page settings: one document per site, held twice (the draft
 * the chair is working on, and the published copy visitors see).
 *
 * This file has no server imports on purpose. The settings screen, the
 * templates, the first-site content and the tests all read it.
 */

export const TEMPLATES = ["classic", "modern", "midnight"] as const;
export type Template = (typeof TEMPLATES)[number];

/** As named on the Template card: the design registry's names. */
export const TEMPLATE_LABEL: Record<Template, string> = {
  classic: designLabel("classic"),
  modern: designLabel("modern"),
  midnight: designLabel("midnight"),
};

/** The sections a chair can switch and reorder. "Header and hero" is always first and always on. */
export const SECTION_IDS = [
  "vistage",
  "cochairs",
  "platform",
  "testimonials",
  "banner",
  "meeting",
  "articles",
  "closing",
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

const CUSTOM_SECTION_ID = /^custom:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export type CustomSectionId = `custom:${string}`;
export type AnySectionId = SectionId | CustomSectionId;

export function isCustomSectionId(id: string): id is CustomSectionId {
  return CUSTOM_SECTION_ID.test(id);
}

export const CUSTOM_SECTION_KINDS = ["text-image", "callout", "highlights", "faq"] as const;
export type CustomSectionKind = (typeof CUSTOM_SECTION_KINDS)[number];

/** What each kind is called, in the product's plain words. */
export const CUSTOM_SECTION_KIND_LABEL: Record<CustomSectionKind, string> = {
  "text-image": "Text and image",
  callout: "Call to action",
  highlights: "Highlights",
  faq: "Questions and answers",
};

/** What each kind holds, written to follow its name and a colon. */
export const CUSTOM_SECTION_KIND_NOTE: Record<CustomSectionKind, string> = {
  "text-image": "a heading and text, with an image and a button if you want them.",
  callout: "a band with a short heading, a line of text and a button.",
  highlights: "one to four cards, each with a figure, a title and a line of text.",
  faq: "questions that open to show their answers.",
};

export const MAX_CUSTOM_SECTIONS = 12;

/** Names and notes as drawn on the Sections card. */
export const SECTION_INFO: Record<SectionId | "hero", { name: string; note: string }> = {
  hero: { name: "Header and hero", note: "Logo, menu, chair photo, headline and main video" },
  vistage: { name: "Vistage bar", note: "Vistage logo, information link and LinkedIn button" },
  cochairs: { name: "Meet your co-chairs", note: "Profile cards. Appears when Chairs is set to Co-chairs" },
  platform: { name: "How the Vistage platform works", note: "Video with heading and text" },
  testimonials: { name: "Member testimonials", note: "Video cards from your Videos list" },
  banner: { name: "Promo banner (ad)", note: "Optional ad image with a link" },
  meeting: { name: "What happens at a group meeting", note: "Video, summary and booking button" },
  articles: { name: "Articles & News", note: "Latest posts from your RSS feeds" },
  closing: { name: "Closing call to action", note: "Phone number and booking button above the footer" },
};

/**
 * Where a video is shown. The first four are places on the front page, as
 * drawn. "landing" is the owner's addition: a video kept off the front
 * page, for the landing pages that choose it.
 */
export const PLACEMENTS = ["hero", "platform", "testimonials", "meeting", "landing"] as const;
export type Placement = (typeof PLACEMENTS)[number];

/** As listed in the "Shown in" choice on the Videos card. */
export const PLACEMENT_LABEL: Record<Placement, string> = {
  hero: "Hero",
  platform: "Platform section",
  testimonials: "Testimonials",
  meeting: "Group meeting",
  landing: "Landing pages",
};

/**
 * How many member videos a page shows: one row of three, or two rows of
 * three. The front page's Member testimonials and each landing page have
 * their own number.
 */
export const VIDEO_COUNTS = [3, 6] as const;
export type VideoCount = (typeof VIDEO_COUNTS)[number];
export const videoCountSchema = z.union([z.literal(3), z.literal(6)]);

export const DEFAULT_LOGO = "/brand/cag-logo.png";
export const DEFAULT_BANNER = "/front-page/promo-banner.jpg";
/** Where the Vistage ad that ships with the platform points when the chair has not said otherwise. */
export const DEFAULT_BANNER_LINK = "https://www.vistage.com/";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** An uploaded file, served by the app itself. */
const UPLOADED = /^\/files\/[0-9a-f-]{36}\/[\w.%-]{1,200}$/i;
/** A picture that ships with the platform. */
const BUILT_IN = /^\/(brand|front-page)\/[\w.-]{1,80}$/;

const imagePath = z.string().refine((value) => UPLOADED.test(value) || BUILT_IN.test(value));

const videoSchema = z.object({
  id: z.string().regex(UUID),
  provider: z.enum(["youtube", "vimeo"]),
  videoId: z.string().regex(/^[A-Za-z0-9_-]{1,20}$/),
  /** Vimeo's key for an unlisted video. */
  hash: z.string().regex(/^[0-9a-f]{6,20}$/).optional(),
  title: z.string().max(200),
  /** The channel the video belongs to, as the video site names it. */
  channel: z.string().max(120).default(""),
  /** A picture of the video kept on this platform, or empty for "No preview". */
  thumbnail: z.union([z.literal(""), imagePath]).default(""),
  placement: z.enum(PLACEMENTS),
});
export type Video = z.infer<typeof videoSchema>;

const feedSchema = z.object({
  id: z.string().regex(UUID),
  url: z.string().max(500),
  title: z.string().max(120),
});
export type Feed = z.infer<typeof feedSchema>;

export const MAX_VIDEOS = 24;
export const MAX_FEEDS = 6;
export const LEGAL_MAX = 30_000;

export const customSectionIdSchema = z
  .string()
  .regex(CUSTOM_SECTION_ID)
  .transform((v) => v as CustomSectionId);

export const anySectionIdSchema: z.ZodType<AnySectionId> = z.union([z.enum(SECTION_IDS), customSectionIdSchema]);

export const customSectionSchema = z.discriminatedUnion("kind", [
  z.object({
    id: customSectionIdSchema,
    kind: z.literal("text-image"),
    heading: z.string().max(160),
    body: z.string().max(4000).default(""),
    image: z.union([z.literal(""), imagePath]).default(""),
    imageAlt: z.string().max(200).default(""),
    imageSide: z.enum(["left", "right"]).default("right"),
    buttonLabel: z.string().max(80).default(""),
    buttonLink: z.string().max(500).default(""),
  }),
  z.object({
    id: customSectionIdSchema,
    kind: z.literal("callout"),
    heading: z.string().max(160),
    body: z.string().max(1200).default(""),
    buttonLabel: z.string().max(80).default(""),
    buttonLink: z.string().max(500).default(""),
  }),
  z.object({
    id: customSectionIdSchema,
    kind: z.literal("highlights"),
    heading: z.string().max(160),
    intro: z.string().max(600).default(""),
    items: z
      .array(
        z.object({
          value: z.string().max(40).default(""),
          title: z.string().max(120),
          text: z.string().max(500).default(""),
        }),
      )
      .min(1)
      .max(4),
  }),
  z.object({
    id: customSectionIdSchema,
    kind: z.literal("faq"),
    heading: z.string().max(160),
    intro: z.string().max(600).default(""),
    items: z
      .array(
        z.object({
          question: z.string().max(240),
          answer: z.string().max(2000),
        }),
      )
      .min(1)
      .max(10),
  }),
]);
export type CustomSection = z.infer<typeof customSectionSchema>;

export const heroCopySchema = z.object({
  label: z.string().max(120).default(""),
  heading: z.string().max(180).default(""),
  intro: z.string().max(1500).default(""),
});
export type HeroCopy = z.infer<typeof heroCopySchema>;

export function newCustomSection(kind: CustomSectionKind, id: CustomSectionId): CustomSection {
  switch (kind) {
    case "text-image":
      return {
        id,
        kind: "text-image",
        heading: "Why CEOs join a peer advisory group",
        body: "Write your own words here. Leave an empty line between paragraphs, or start a line with \"- \" to make a list.",
        image: "",
        imageAlt: "",
        imageSide: "right",
        buttonLabel: "",
        buttonLink: "",
      };
    case "callout":
      return {
        id,
        kind: "callout",
        heading: "Ready to explore a private CEO peer group?",
        body: "Schedule a short conversation to see whether a peer advisory group is the right fit for your business.",
        buttonLabel: "Book a CEO Interview",
        buttonLink: "/interview",
      };
    case "highlights":
      return {
        id,
        kind: "highlights",
        heading: "What members gain",
        intro: "",
        items: [
          { value: "12–16", title: "Trusted peers", text: "Non-competing chief executives facing similar growth decisions." },
          { value: "1:1", title: "Executive coaching", text: "Monthly private coaching sessions focused on your top priorities." },
          { value: "12×", title: "Annual meetings", text: "Full-day moderated sessions with expert speakers and issue processing." },
        ],
      };
    case "faq":
      return {
        id,
        kind: "faq",
        heading: "Frequently asked questions",
        intro: "",
        items: [
          {
            question: "Who is a CEO peer advisory group for?",
            answer: "Chief executives, founders, presidents and business owners looking for candid, confidential peer perspective.",
          },
          {
            question: "How often does the group meet?",
            answer: "Groups typically meet once a month for a full day, paired with monthly one-to-one coaching.",
          },
        ],
      };
  }
}

const sectionSchema = z.object({ id: anySectionIdSchema, on: z.boolean() });

export const settingsSchema = z.object({
  template: z.enum(TEMPLATES).default("classic"),
  chairsMode: z.enum(["single", "co"]).default("single"),
  heroCopy: heroCopySchema.prefault({}),
  sections: z.array(sectionSchema).max(SECTION_IDS.length + MAX_CUSTOM_SECTIONS).default([]),
  customSections: z.array(customSectionSchema).max(MAX_CUSTOM_SECTIONS).default([]),
  logo: z
    .object({
      show: z.boolean().default(true),
      src: imagePath.default(DEFAULT_LOGO),
      background: z.enum(["none", "white"]).default("none"),
    })
    .prefault({}),
  videos: z.array(videoSchema).max(MAX_VIDEOS).default([]),
  /** Member testimonials: how many of the Testimonials videos one visit shows. */
  testimonials: z.object({ count: videoCountSchema.default(3) }).prefault({}),
  feeds: z.array(feedSchema).max(MAX_FEEDS).default([]),
  articles: z
    .object({
      columns: z.union([z.literal(2), z.literal(3)]).default(3),
      count: z.union([z.literal(3), z.literal(6), z.literal(9)]).default(6),
    })
    .prefault({}),
  banner: z
    .object({
      /** Empty when the chair has removed the picture. */
      image: z.union([z.literal(""), imagePath]).default(DEFAULT_BANNER),
      link: z.string().max(500).default(DEFAULT_BANNER_LINK),
    })
    .prefault({}),
  footer: z
    .object({
      /** "an Agility Engineers, LLC Brand": sits between the site name and "All Rights Reserved." */
      businessLine: z.string().max(200).default(""),
      address: z.string().max(300).default(""),
    })
    .prefault({}),
  legal: z
    .object({
      contact: z.string().max(LEGAL_MAX).default(""),
      terms: z.string().max(LEGAL_MAX).default(""),
      privacy: z.string().max(LEGAL_MAX).default(""),
    })
    .prefault({}),
});

export type FrontPageSettings = z.infer<typeof settingsSchema>;

/** Every built-in and custom section exactly once, in the stored order, dropping any orphaned custom ids. */
function completeSections(
  sections: FrontPageSettings["sections"],
  customSections: FrontPageSettings["customSections"],
): FrontPageSettings["sections"] {
  const validCustom = new Set<string>(customSections.map((c) => c.id));
  const seen = new Set<AnySectionId>();
  const kept = sections.filter((section) => {
    if (seen.has(section.id)) return false;
    if (isCustomSectionId(section.id) && !validCustom.has(section.id)) return false;
    seen.add(section.id);
    return true;
  });
  const missingBuiltIn = SECTION_IDS.filter((id) => !seen.has(id)).map((id) => ({ id: id as AnySectionId, on: true }));
  const missingCustom = customSections
    .filter((c) => !seen.has(c.id))
    .map((c) => ({ id: c.id as AnySectionId, on: true }));
  return [...kept, ...missingBuiltIn, ...missingCustom];
}

/**
 * Reads a stored document. Anything missing takes its default, so a
 * document written before a setting existed still loads.
 */
export function readSettings(stored: unknown): FrontPageSettings {
  const parsed = settingsSchema.safeParse(stored ?? {});
  const settings = parsed.success ? parsed.data : settingsSchema.parse({});
  return { ...settings, sections: completeSections(settings.sections, settings.customSections) };
}

export function isSectionOn(settings: FrontPageSettings, id: AnySectionId): boolean {
  return settings.sections.find((section) => section.id === id)?.on ?? false;
}

/** True when two documents would give the same page. */
export function sameSettings(a: FrontPageSettings, b: FrontPageSettings): boolean {
  const stable = (value: unknown): string =>
    JSON.stringify(value, (_key, inner) =>
      inner && typeof inner === "object" && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([x], [y]) => x.localeCompare(y)))
        : inner,
    );
  return stable(a) === stable(b);
}

/* ---------- what a site starts with ---------- */

const VISTAGE_CHANNEL = "Vistage Worldwide, Inc.";

/**
 * The general Vistage videos, with the pictures that ship with the
 * platform. Ids are fixed so the same video keeps the same id on every site.
 */
const VISTAGE_VIDEOS: Video[] = [
  {
    id: "00000000-0000-4000-8000-000000000002",
    provider: "youtube",
    videoId: "Meps5POt3Fk",
    title: "How the Vistage Platform Works | CEO Coaching & Peer Advisory for Business Growth",
    channel: VISTAGE_CHANNEL,
    thumbnail: "/front-page/video-Meps5POt3Fk.jpg",
    placement: "platform",
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    provider: "youtube",
    videoId: "CtKW6apsGS4",
    title: "Rose Paving CEO Ed Campbell | Vistage Member Story",
    channel: VISTAGE_CHANNEL,
    thumbnail: "/front-page/video-CtKW6apsGS4.jpg",
    placement: "testimonials",
  },
  {
    id: "00000000-0000-4000-8000-000000000004",
    provider: "youtube",
    videoId: "_s6LU4f7iCo",
    title: "Vistage Member Story: PMMC President Robby Shaul",
    channel: VISTAGE_CHANNEL,
    thumbnail: "/front-page/video-_s6LU4f7iCo.jpg",
    placement: "testimonials",
  },
  {
    id: "00000000-0000-4000-8000-000000000005",
    provider: "youtube",
    videoId: "qnm40Eai5AA",
    title: "CEO success story: Vistage member Michael Russell",
    channel: VISTAGE_CHANNEL,
    thumbnail: "/front-page/video-qnm40Eai5AA.jpg",
    placement: "testimonials",
  },
  {
    id: "00000000-0000-4000-8000-000000000006",
    provider: "youtube",
    videoId: "wVnd0OF2FMM",
    title: "Inside Vistage Peer Advisory Group Experience",
    channel: VISTAGE_CHANNEL,
    thumbnail: "/front-page/video-wVnd0OF2FMM.jpg",
    placement: "meeting",
  },
];

const HERO_VIDEO: Video = {
  id: "00000000-0000-4000-8000-000000000001",
  provider: "youtube",
  videoId: "-aHPCXLaE-c",
  title: "What Is Vistage? The Peer Advisory Group for CEOs and Business Leaders",
  channel: VISTAGE_CHANNEL,
  thumbnail: "/front-page/video--aHPCXLaE-c.jpg",
  placement: "hero",
};

/** Starter wording for the three legal pages. Each chair is asked to read and change it. */
export const STARTER_LEGAL = {
  contact: "To reach us, use the phone number on this site. We answer on business days.",
  terms: STANDARD_TERMS_OF_SERVICE,
  privacy: STANDARD_PRIVACY_POLICY,
};

/**
 * A brand-new chair site: the Classic template, the general Vistage
 * videos, no hero video until the chair adds one, no feed, the default logo.
 */
export function defaultSettings(): FrontPageSettings {
  return readSettings({
    template: "classic",
    videos: VISTAGE_VIDEOS,
    legal: STARTER_LEGAL,
  });
}

/** The chair shown on the first site until its owner signs in and edits their profile. */
export const FIRST_SITE_CHAIR = {
  firstName: "Clarence",
  lastName: "Williams",
  title: "Vistage Chair",
  phone: "(404) 476-6300",
  // His Vistage address: the one this site gives people, and where replies to its email go.
  publicEmail: "clarence.williams@vistagechair.com",
  shortBio:
    "As a Vistage Chair, I bring together and facilitate high-impact peer advisory groups of successful CEOs, executives, and business owners to unlock their full potential. With a proven track record in executive coaching and strategic leadership, I'm passionate about helping CEOs empower leadership within their organizations.",
  vistageUrl: "https://vistage.com/chairs/clarence.williams",
  // As linked from the current site: the LinkedIn button and the booking button.
  linkedinUrl: "https://www.linkedin.com/in/clarencewilliams/",
  bookingUrl: "https://calendly.com/clarencewilliams/ceo-private-peer-advisory-group-interview-15-mins",
};

/** Contact Us on the platform's own site, which prints no phone number. */
export const MAIN_SITE_CONTACT = "To reach us, use the Book a CEO Interview form on this site. We answer on business days.";

/**
 * The platform's own site, on the main domain: the page drawn in
 * Main.dc.html with nothing on it that belongs to one chair. The hero
 * video and the member videos are Vistage's own, and the footer is the
 * owner's business.
 */
export function mainSiteSettings(): FrontPageSettings {
  // No feed to start with: the newsletter address is a page of this very site, not a feed.
  return { ...firstSiteSettings(), feeds: [], legal: { ...STARTER_LEGAL, contact: MAIN_SITE_CONTACT } };
}

/**
 * The first chair site, exactly as drawn in Main.dc.html: the owner's own hero
 * video, the newsletter feed in two columns, and the footer wording.
 */
export function firstSiteSettings(): FrontPageSettings {
  return readSettings({
    template: "classic",
    videos: [HERO_VIDEO, ...VISTAGE_VIDEOS],
    feeds: [
      {
        id: "00000000-0000-4000-8000-0000000000f1",
        url: "https://ceo-advisory-group.com/newsletter",
        title: "Articles & News",
      },
    ],
    articles: { columns: 2, count: 6 },
    footer: {
      businessLine: "an Agility Engineers, LLC Brand",
      address: "11877 Douglas Rd, Suite 102, #328, Alpharetta, GA 30005",
    },
    legal: STARTER_LEGAL,
  });
}
