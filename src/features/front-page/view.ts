import "server-only";
import { getSiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { chairLink, type ChairLink } from "@/features/chair-page/links";
import { loadArticles } from "./articles";
import { loadPublicChairs, type PublicChair } from "./chairs";
import type { FeedArticle } from "./feed-parser";
import { DEFAULT_LOGO, isSectionOn, type FrontPageSettings, type SectionId, type Template, type Video } from "./settings";
import { loadFrontPage } from "./store";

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
  /** "Meet the chairs": only the platform's own site has this page. */
  chairs?: string;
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
  chairs: ViewChair[];
  /** The sections to draw after the hero, in order. */
  sections: SectionId[];
  logo: { show: boolean; src: string; whiteBackground: boolean; isDefault: boolean };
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
}): FrontPageView {
  const { settings, articles } = input;
  const main = input.main === true;
  const people = main ? [] : input.chairs;
  // Two chairs are shown only when the feature is on and the site really has two.
  const co = settings.chairsMode === "co" && input.coChairsOn !== false && people.length >= 2;
  const chairs = people.slice(0, co ? 2 : 1).map((chair) => ({
    ...chair,
    about: chairLink(chair, { chairPageOn: input.chairPageOn !== false, origin: input.links.siteOrigin }),
  }));
  const at = (placement: Video["placement"]) => settings.videos.filter((video) => video.placement === placement);
  const testimonials = at("testimonials");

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
  const sections = settings.sections.filter((section) => section.on && shows[section.id]).map((section) => section.id);

  return {
    siteName: input.siteName,
    main,
    year: (input.now ?? new Date()).getFullYear(),
    template: settings.template,
    co,
    chairs,
    sections,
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
    // Only the platform's own site has a "Meet the chairs" page to link to.
    links: main ? { ...input.links, chairs: input.links.chairs ?? chairsPath(input.links) } : input.links,
  };
}

/** The "Meet the chairs" page, beside the front page it belongs to. */
export function chairsPath(links: Pick<PageLinks, "home">): string {
  return `${links.home.replace(/\/$/, "")}/chairs`;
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
    }),
    settings,
    staleFeeds: loaded.stale,
  };
}
