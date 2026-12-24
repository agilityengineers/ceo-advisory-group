import "server-only";
import { getSiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { chairLink, type ChairLink } from "@/features/chair-page/links";
import { loadArticles } from "./articles";
import { loadPublicChairs, type PublicChair } from "./chairs";
import type { FeedArticle } from "./feed-parser";
import {
  DEFAULT_LOGO,
  isCustomSectionId,
  isSectionOn,
  type AnySectionId,
  type CustomSection,
  type FrontPageSettings,
  type HeroCopy,
  type SectionId,
  type Template,
  type Video,
} from "./settings";
import { loadFrontPage } from "./store";
import { dealVideos } from "./videos";
import { freePagePath } from "@/features/free-pages/rules";
import { listPublishedAreas } from "@/server/area-pages";

/**
 * Everything a template needs to draw one site's front page, worked out
 * once on the server: which sections show and in what order, the chairs,
 * the videos by place, and the articles.
 */

export type PageLinks = {
  /**
   * The site's own address with its scheme, for pages shown somewhere
   * else (the preview): a chair page only exists on the site itself.
   */
  siteOrigin?: string;
  home: string;
  interview: string;
  contact: string;
  terms: string;
  privacy: string;
  login: string;
};

/** A chair as a template draws them, with where their name links. */
export type ViewChair = PublicChair & {
  /** "About the chair": their chair page, their Vistage page, or null for no link. */
  about: ChairLink | null;
};

export type FrontPageView = {
  siteName: string;
  /**
   * True on the platform's own site, on the main domain. It names no
   * chair: the templates print the wording for all chairs in their place.
   */
  main: boolean;
  year: number;
  template: Template;
  /** True when two chairs are shown together. */
  co: boolean;
  /** The chairs the front page shows: one, or two with the Co-chairs setting. */
  chairs: ViewChair[];
  /**
   * Every chair and co-chair of the site, in the site's order, whatever the
   * front page's setting. A page that belongs to a group shows the group's
   * chairs from this list (`groupChairsOf`).
   */
  everyChair: ViewChair[];
  /** The sections to draw after the hero, in order. */
  sections: AnySectionId[];
  /** Custom sections keyed by their id (custom:<uuid>), with links validated. */
  customSections: Record<string, CustomSection>;
  /**
   * On the platform's own site only, and only while the super admin has
   * the links switched on: the area pages they have published. A chair's
   * site never has any.
   */
  areas: { title: string; href: string }[];
  /** Optional overrides for the hero's label, headline and intro text. */
  heroCopy: HeroCopy;
  logo: { show: boolean; src: string; whiteBackground: boolean; isDefault: boolean };
  /**
   * The videos by place. `testimonials` holds the three or six this visit
   * shows: with more Testimonials videos than that, each visit gets its own.
   */
  videos: { hero: Video | null; platform: Video | null; testimonials: Video[]; meeting: Video | null };
  articles: FeedArticle[];
  articleColumns: 2 | 3;
  banner: { image: string; link: string };
  footer: { businessLine: string; address: string };
  links: PageLinks;
};

export const PUBLIC_LINKS: PageLinks = {
  home: "/",
  interview: "/interview",
  contact: "/contact",
  terms: "/terms",
  privacy: "/privacy",
  login: "/admin",
};

export function previewLinks(slug: string, siteOrigin?: string): PageLinks {
  const base = `/preview/${slug}`;
  return {
    siteOrigin,
    home: base,
    interview: `${base}/interview`,
    contact: `${base}/contact`,
    terms: `${base}/terms`,
    privacy: `${base}/privacy`,
    login: "/admin",
  };
}

/** A banner link is only used if it is a web link. */
function safeLink(raw: string): string {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}

/** A link on a custom section: either a site path (/interview, etc.) or an http(s) URL. */
function safeSectionLink(raw: string, links: PageLinks): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "/interview") return links.interview;
  if (trimmed === "/contact") return links.contact;
  if (trimmed === "/terms") return links.terms;
  if (trimmed === "/privacy") return links.privacy;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  return safeLink(trimmed);
}

function hasCustomContent(section: CustomSection): boolean {
  switch (section.kind) {
    case "text-image":
      return Boolean(section.heading.trim() || section.body.trim() || section.image);
    case "callout":
      return Boolean(section.heading.trim() || section.body.trim());
    case "highlights":
      return Boolean(section.heading.trim() || section.items.some((i) => i.title.trim() || i.text.trim() || i.value.trim()));
    case "faq":
      return Boolean(section.heading.trim() || section.items.some((i) => i.question.trim() || i.answer.trim()));
  }
}

export function buildView(input: {
  siteName: string;
  settings: FrontPageSettings;
  chairs: PublicChair[];
  articles: FeedArticle[];
  links: PageLinks;
  /** The Co-chairs feature is switched on for the site. Left out means on. */
  coChairsOn?: boolean;
  /** The Chair page feature is switched on for the site. Left out means on. */
  chairPageOn?: boolean;
  /** The platform's own site: no chair is shown, whoever belongs to it. */
  main?: boolean;
  now?: Date;
  /** Picks which member videos this visit shows. Left out means a fresh pick each time. */
  random?: () => number;
  /** The area pages to link to. Left out, none. */
  areas?: { title: string; href: string }[];
}): FrontPageView {
  const { settings, articles } = input;
  const main = input.main === true;
  const people = main ? [] : input.chairs;
  // Two chairs are shown only when the feature is on and the site really has two.
  const co = settings.chairsMode === "co" && input.coChairsOn !== false && people.length >= 2;
  const withLink = (chair: PublicChair) => ({
    ...chair,
    about: chairLink(chair, { chairPageOn: input.chairPageOn !== false, origin: input.links.siteOrigin }),
  });
  const chairs = people.slice(0, co ? 2 : 1).map(withLink);
  // While Co-chairs is off, a co-chair shows on no page.
  const everyChair = people.filter((chair) => input.coChairsOn !== false || chair.role !== "co_chair").map(withLink);
  const at = (placement: Video["placement"]) => settings.videos.filter((video) => video.placement === placement);
  const testimonials = dealVideos(at("testimonials"), settings.testimonials.count, input.random);

  const customSections: Record<string, CustomSection> = {};
  for (const section of settings.customSections) {
    if (section.kind === "text-image" || section.kind === "callout") {
      customSections[section.id] = { ...section, buttonLink: safeSectionLink(section.buttonLink, input.links) };
    } else {
      customSections[section.id] = section;
    }
  }

  const shows: Record<SectionId, boolean> = {
    vistage: true,
    cochairs: co,
    platform: true,
    testimonials: testimonials.length > 0,
    banner: settings.banner.image !== "",
    meeting: true,
    articles: articles.length > 0,
    closing: true,
  };
  const sections = settings.sections
    .filter((section) => {
      if (!section.on) return false;
      if (isCustomSectionId(section.id)) {
        const found = customSections[section.id];
        return Boolean(found && hasCustomContent(found));
      }
      return shows[section.id];
    })
    .map((section) => section.id);

  return {
    siteName: input.siteName,
    main,
    year: (input.now ?? new Date()).getFullYear(),
    template: settings.template,
    co,
    chairs,
    everyChair,
    sections,
    customSections,
    areas: input.areas ?? [],
    heroCopy: settings.heroCopy,
    logo: {
      show: settings.logo.show,
      src: settings.logo.src,
      whiteBackground: settings.logo.background === "white",
      isDefault: settings.logo.src === DEFAULT_LOGO,
    },
    videos: {
      hero: at("hero")[0] ?? null,
      platform: at("platform")[0] ?? null,
      testimonials,
      meeting: at("meeting")[0] ?? null,
    },
    articles,
    articleColumns: settings.articles.columns,
    banner: { image: settings.banner.image, link: safeLink(settings.banner.link) },
    footer: settings.footer,
    links: input.links,
  };
}

/** The booking link visitors are sent to: the first chair shown who has one. */
export function bookingLink(view: Pick<FrontPageView, "chairs">): string | null {
  return view.chairs.find((chair) => chair.bookingUrl)?.bookingUrl ?? null;
}

export type LoadedView = {
  view: FrontPageView;
  settings: FrontPageSettings;
  /** Feeds to ask again once the page has been sent. */
  staleFeeds: string[];
};

/** Loads one site's front page: the published copy for visitors, the draft for a preview. */
export async function loadFrontPageView(
  site: Pick<SiteRecord, "id" | "name"> & Partial<Pick<SiteRecord, "kind">>,
  which: "published" | "draft",
  links: PageLinks,
  /** The smaller pages have no articles to show, so they skip the feeds. */
  options: { articles?: boolean } = {},
): Promise<LoadedView> {
  const frontPage = await loadFrontPage(site.id);
  const settings = frontPage[which];
  const wantsArticles = options.articles !== false && isSectionOn(settings, "articles") && settings.feeds.length > 0;
  const [chairs, loaded, features] = await Promise.all([
    loadPublicChairs(site.id),
    wantsArticles ? loadArticles(site.id, settings.feeds, settings.articles.count) : { articles: [], stale: [] },
    getSiteFeatures(site.id),
  ]);
  return {
    view: buildView({
      siteName: site.name,
      settings,
      chairs,
      articles: loaded.articles,
      links,
      coChairsOn: features.isOn("co_chairs"),
      chairPageOn: features.isOn("chair_page"),
      main: site.kind === "main",
      // The links are the main site's alone, on its real front page and its preview, while its switch is on.
      areas: site.kind === "main" && options.articles !== false && features.isOn("area_links") ? (await listPublishedAreas()).map((area) => ({ title: area.title, href: freePagePath(area.path) })) : [],
    }),
    settings,
    staleFeeds: loaded.stale,
  };
}
