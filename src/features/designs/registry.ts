/**
 * The page designs: the one place that knows which looks exist.
 *
 * A design is a name, a note, a colour set, whether it is light or dark,
 * and a snapshot of what it looks like. Pages draw themselves from the
 * colour set, and a design that needs more than colours adds rules under
 * its own `data-design="<key>"` in the page's stylesheet. So a new design
 * is one entry here, its snapshot pictures in `public/designs/`, and,
 * only if it needs them, its own rules: no screen and no table changes.
 * The choices, the pictures and what the server accepts all come from
 * this list.
 *
 * The front page has its own template for each of the first three keys
 * (TEMPLATES in front-page/settings.ts); a design added later can be
 * offered for pages before it has a front page of its own.
 *
 * No server imports: the screens, the public pages and the tests read it.
 */

export type DesignTheme = {
  brand: string;
  heroTint: string;
  bandTint: string;
  page: string;
  alt: string;
  card: string;
  line: string;
  ink: string;
  body: string;
  mute: string;
  link: string;
  foot: string;
  footText: string;
};

/** Modern's colours: white sections and the original site's blue. */
export const LIGHT_BLUE: DesignTheme = {
  brand: "#003f5e",
  heroTint: "linear-gradient(100deg,rgba(0,40,62,.93) 0%,rgba(0,63,94,.80) 55%,rgba(0,63,94,.58) 100%)",
  bandTint: "rgba(0,63,94,.84)",
  page: "#ffffff",
  alt: "#f1f5f8",
  card: "#ffffff",
  line: "#dde6ec",
  ink: "#12283a",
  body: "#3b4d5c",
  mute: "#5a6a77",
  link: "#0a679e",
  foot: "#022a40",
  footText: "#b9cad5",
};

/** Midnight's colours: dark throughout. */
export const MIDNIGHT: DesignTheme = {
  brand: "#0b2740",
  heroTint: "linear-gradient(100deg,rgba(4,14,25,.95) 0%,rgba(8,28,47,.84) 55%,rgba(8,28,47,.64) 100%)",
  bandTint: "rgba(6,20,34,.88)",
  page: "#0a1a29",
  alt: "#0e2235",
  card: "#132d45",
  line: "rgba(255,255,255,.14)",
  ink: "#f3f8fc",
  body: "#cbd8e3",
  mute: "#a5b6c4",
  link: "#84c9f5",
  foot: "#050f19",
  footText: "#a2b4c2",
};

/**
 * Classic's colours for pages other than the front page: the original
 * site's white sections, its blue bands over photographs and its dark
 * blue footer (classic.css draws the front page itself).
 */
export const CLASSIC: DesignTheme = {
  brand: "#003f5e",
  heroTint: "rgba(0,63,94,.64)",
  bandTint: "rgba(0,63,94,.78)",
  page: "#ffffff",
  alt: "#f7f7f7",
  card: "#ffffff",
  line: "#e3e3e3",
  ink: "#003f5e",
  body: "#444444",
  mute: "#5f5f5f",
  link: "#0a679e",
  foot: "#003f5e",
  footText: "#b9cad5",
};

export type PageDesign = {
  key: string;
  /** As the choice is named on every screen. */
  label: string;
  /** One line under the name. */
  note: string;
  tone: "light" | "dark";
  theme: DesignTheme;
  /** Small pictures of the look: of a front page, and of a chair page. 400 by 450 pixels. */
  snapshots: { frontPage: string; page: string };
};

export const PAGE_DESIGNS = [
  {
    key: "classic",
    label: "Classic (original)",
    note: "The original site: blue bands over photos, framed pictures and gold buttons.",
    tone: "light",
    theme: CLASSIC,
    snapshots: { frontPage: "/designs/classic-front-page.png", page: "/designs/classic-page.png" },
  },
  {
    key: "modern",
    label: "Modern",
    note: "Clean and light, with blue bands and rounded cards.",
    tone: "light",
    theme: LIGHT_BLUE,
    snapshots: { frontPage: "/designs/modern-front-page.png", page: "/designs/modern-page.png" },
  },
  {
    key: "midnight",
    label: "Midnight",
    note: "Dark throughout, with bright gold buttons.",
    tone: "dark",
    theme: MIDNIGHT,
    snapshots: { frontPage: "/designs/midnight-front-page.png", page: "/designs/midnight-page.png" },
  },
] as const satisfies readonly PageDesign[];

export type DesignKey = (typeof PAGE_DESIGNS)[number]["key"];

/** A page's choice that follows the front page, whatever it is now or later. Where a page starts. */
export const SAME_AS_FRONT_PAGE = "site";

/** Every choice a page can store, in the order screens offer them. */
export const DESIGN_CHOICES = [SAME_AS_FRONT_PAGE, ...PAGE_DESIGNS.map((design) => design.key)] as const;
export type DesignChoice = (typeof DESIGN_CHOICES)[number];

export function isDesignChoice(value: unknown): value is DesignChoice {
  return typeof value === "string" && (DESIGN_CHOICES as readonly string[]).includes(value);
}

/** A stored choice as it is read: one that is no longer offered follows the front page. */
export function readDesignChoice(value: unknown): DesignChoice {
  return isDesignChoice(value) ? value : SAME_AS_FRONT_PAGE;
}

/** The design one page is drawn in: its own choice, or the front page's when it follows the front page. */
export function pageDesign(choice: string | null | undefined, frontTemplate: string): PageDesign {
  const wanted = choice && choice !== SAME_AS_FRONT_PAGE ? choice : frontTemplate;
  return PAGE_DESIGNS.find((design) => design.key === wanted) ?? PAGE_DESIGNS.find((design) => design.key === "modern")!;
}

/** The design's name, as a choice is named on a screen. */
export function designLabel(key: string): string {
  return PAGE_DESIGNS.find((design) => design.key === key)?.label ?? key;
}

/**
 * The choices a page's own design picker offers: the front page's first,
 * with its snapshot, then each design.
 */
export function designOptions(frontTemplate: string): { value: DesignChoice; title: string; note: string; snapshot: string }[] {
  const front = pageDesign(SAME_AS_FRONT_PAGE, frontTemplate);
  return [
    {
      value: SAME_AS_FRONT_PAGE,
      title: "Same as my front page",
      note: `${front.label} now, and it follows if you change your front page.`,
      snapshot: front.snapshots.page,
    },
    ...PAGE_DESIGNS.map((design) => ({ value: design.key, title: design.label, note: design.note, snapshot: design.snapshots.page })),
  ];
}
