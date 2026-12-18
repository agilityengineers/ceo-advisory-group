import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { publicFilePath, saveUpload } from "@/server/files";
import { checkOutsideUrl, refusalMessage } from "@/server/services/outside-fetch";
import { feedSource } from "@/server/services/feeds";
import { forgetFeeds, refreshFeed } from "./articles";
import { feedLinkInPage } from "./feed-parser";
import {
  anySectionIdSchema,
  CUSTOM_SECTION_KINDS,
  customSectionIdSchema,
  customSectionSchema,
  DEFAULT_BANNER,
  DEFAULT_BANNER_LINK,
  DEFAULT_LOGO,
  LEGAL_MAX,
  MAX_CUSTOM_SECTIONS,
  MAX_FEEDS,
  MAX_VIDEOS,
  newCustomSection,
  PLACEMENTS,
  SECTION_IDS,
  TEMPLATES,
  videoCountSchema,
  type AnySectionId,
  type CustomSection,
  type CustomSectionId,
  type FrontPageSettings,
} from "./settings";
import { changeDraft, publishFrontPage, type FrontPage } from "./store";
import { findVideo, keepVideoPicture, UNREADABLE_VIDEO } from "./video-lookup";

/**
 * The changes the Front page settings screen can make. Every one lands in
 * the draft; nothing here touches what visitors see until `publish`.
 * The caller has already proved who is asking and that they may edit.
 */

export class FrontPageError extends Error {}

export type Editor = {
  siteId: string;
  userId: string;
  /** Co-chairs is a feature the super admin switches per site. */
  coChairsOn: boolean;
  /** AI landing pages is switched on for the site, so a video can be kept for them. */
  landingPagesOn: boolean;
};

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/** One small change, as the screen sends it. */
export const changeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("section"), id: anySectionIdSchema, on: z.boolean() }),
  z.object({ kind: z.literal("order"), ids: z.array(anySectionIdSchema).min(SECTION_IDS.length).max(SECTION_IDS.length + MAX_CUSTOM_SECTIONS) }),
  z.object({ kind: z.literal("heroCopy"), label: z.string().max(120), heading: z.string().max(180), intro: z.string().max(1500) }),
  z.object({ kind: z.literal("customSectionAdd"), sectionKind: z.enum(CUSTOM_SECTION_KINDS) }),
  z.object({ kind: z.literal("customSectionUpdate"), section: customSectionSchema }),
  z.object({ kind: z.literal("customSectionRemove"), id: customSectionIdSchema }),
  z.object({ kind: z.literal("logoShow"), on: z.boolean() }),
  z.object({ kind: z.literal("logoBackground"), value: z.enum(["none", "white"]) }),
  z.object({ kind: z.literal("logoDefault") }),
  z.object({ kind: z.literal("template"), value: z.enum(TEMPLATES) }),
  z.object({ kind: z.literal("chairs"), value: z.enum(["single", "co"]) }),
  z.object({ kind: z.literal("videoPlacement"), id: uuid, placement: z.enum(PLACEMENTS) }),
  z.object({ kind: z.literal("videoRemove"), id: uuid }),
  z.object({ kind: z.literal("testimonialCount"), value: videoCountSchema }),
  z.object({ kind: z.literal("feedRemove"), id: uuid }),
  z.object({ kind: z.literal("columns"), value: z.union([z.literal(2), z.literal(3)]) }),
  z.object({ kind: z.literal("count"), value: z.union([z.literal(3), z.literal(6), z.literal(9)]) }),
  z.object({ kind: z.literal("bannerRemove") }),
  z.object({ kind: z.literal("bannerDefault") }),
  z.object({ kind: z.literal("bannerLink"), value: z.string().max(500) }),
  z.object({ kind: z.literal("footer"), businessLine: z.string().max(200), address: z.string().max(300) }),
  z.object({ kind: z.literal("legal"), page: z.enum(["contact", "terms", "privacy"]), text: z.string().max(LEGAL_MAX) }),
]);
export type Change = z.infer<typeof changeSchema>;

/** A link someone typed: "example.com/page" is taken as https://example.com/page. Empty stays empty. */
function typedLink(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  const withScheme = /^https?:\/\//i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".")) throw new Error("not a web link");
    return url.toString();
  } catch {
    throw new FrontPageError("Enter the full link, such as https://example.com/page.");
  }
}

/** A button link on a custom section: either a site path like /interview or a full web link. */
function typedSectionLink(raw: string): string {
  const text = raw.trim();
  if (!text) return "";
  if (text.startsWith("/") && !text.startsWith("//")) return text;
  return typedLink(text);
}

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const multiline = (text: string) => text.replace(/\r\n/g, "\n").trim();

function cleanCustomSection(section: CustomSection): CustomSection {
  switch (section.kind) {
    case "text-image":
      return {
        ...section,
        heading: oneLine(section.heading),
        body: multiline(section.body),
        imageAlt: oneLine(section.imageAlt),
        buttonLabel: oneLine(section.buttonLabel),
        buttonLink: typedSectionLink(section.buttonLink),
      };
    case "callout":
      return {
        ...section,
        heading: oneLine(section.heading),
        body: multiline(section.body),
        buttonLabel: oneLine(section.buttonLabel),
        buttonLink: typedSectionLink(section.buttonLink),
      };
    case "highlights":
      return {
        ...section,
        heading: oneLine(section.heading),
        intro: multiline(section.intro),
        items: section.items.map((item) => ({
          value: oneLine(item.value),
          title: oneLine(item.title),
          text: multiline(item.text),
        })),
      };
    case "faq":
      return {
        ...section,
        heading: oneLine(section.heading),
        intro: multiline(section.intro),
        items: section.items.map((item) => ({
          question: oneLine(item.question),
          answer: multiline(item.answer),
        })),
      };
  }
}

export function applyChange(draft: FrontPageSettings, change: Change, editor: Pick<Editor, "coChairsOn" | "landingPagesOn">): FrontPageSettings {
  switch (change.kind) {
    case "section":
      return { ...draft, sections: draft.sections.map((s) => (s.id === change.id ? { ...s, on: change.on } : s)) };
    case "order": {
      const expected = new Set<AnySectionId>(draft.sections.map((s) => s.id));
      const unique = new Set<AnySectionId>(change.ids);
      if (unique.size !== expected.size || change.ids.length !== expected.size || change.ids.some((id) => !expected.has(id))) {
        throw new FrontPageError("That order is missing a section.");
      }
      const on = new Map(draft.sections.map((s) => [s.id, s.on]));
      return { ...draft, sections: change.ids.map((id: AnySectionId) => ({ id, on: on.get(id) ?? true })) };
    }
    case "heroCopy":
      return {
        ...draft,
        heroCopy: {
          label: oneLine(change.label),
          heading: oneLine(change.heading),
          intro: multiline(change.intro),
        },
      };
    case "customSectionAdd": {
      if (draft.customSections.length >= MAX_CUSTOM_SECTIONS) {
        throw new FrontPageError(`A front page can hold ${MAX_CUSTOM_SECTIONS} custom sections. Remove one to add another.`);
      }
      const id = `custom:${randomUUID()}` as CustomSectionId;
      const created = newCustomSection(change.sectionKind, id);
      const closingIndex = draft.sections.findIndex((s) => s.id === "closing");
      const nextSections = draft.sections.slice();
      if (closingIndex >= 0) nextSections.splice(closingIndex, 0, { id, on: true });
      else nextSections.push({ id, on: true });
      return {
        ...draft,
        customSections: [...draft.customSections, created],
        sections: nextSections,
      };
    }
    case "customSectionUpdate": {
      if (!draft.customSections.some((s) => s.id === change.section.id)) {
        throw new FrontPageError("That section was already removed.");
      }
      const cleaned = cleanCustomSection(change.section);
      return {
        ...draft,
        customSections: draft.customSections.map((s) => (s.id === cleaned.id ? cleaned : s)),
      };
    }
    case "customSectionRemove":
      return {
        ...draft,
        customSections: draft.customSections.filter((s) => s.id !== change.id),
        sections: draft.sections.filter((s) => s.id !== change.id),
      };
    case "logoShow":
      return { ...draft, logo: { ...draft.logo, show: change.on } };
    case "logoBackground":
      return { ...draft, logo: { ...draft.logo, background: change.value } };
    case "logoDefault":
      return { ...draft, logo: { ...draft.logo, src: DEFAULT_LOGO } };
    case "template":
      return { ...draft, template: change.value };
    case "chairs":
      if (change.value === "co" && !editor.coChairsOn) {
        throw new FrontPageError("Co-chairs is not switched on for your site.");
      }
      return { ...draft, chairsMode: change.value };
    case "videoPlacement":
      if (change.placement === "landing" && !editor.landingPagesOn) {
        throw new FrontPageError("Landing pages are not switched on for your site.");
      }
      return { ...draft, videos: draft.videos.map((v) => (v.id === change.id ? { ...v, placement: change.placement } : v)) };
    case "videoRemove":
      return { ...draft, videos: draft.videos.filter((v) => v.id !== change.id) };
    case "testimonialCount":
      return { ...draft, testimonials: { ...draft.testimonials, count: change.value } };
    case "feedRemove":
      return { ...draft, feeds: draft.feeds.filter((f) => f.id !== change.id) };
    case "columns":
      return { ...draft, articles: { ...draft.articles, columns: change.value } };
    case "count":
      return { ...draft, articles: { ...draft.articles, count: change.value } };
    case "bannerRemove":
      return { ...draft, banner: { ...draft.banner, image: "" } };
    case "bannerDefault":
      return { ...draft, banner: { image: DEFAULT_BANNER, link: draft.banner.link || DEFAULT_BANNER_LINK } };
    case "bannerLink":
      return { ...draft, banner: { ...draft.banner, link: typedLink(change.value) } };
    case "footer":
      return { ...draft, footer: { businessLine: oneLine(change.businessLine), address: oneLine(change.address) } };
    case "legal":
      return { ...draft, legal: { ...draft.legal, [change.page]: change.text.replace(/\r\n/g, "\n").trim() } };
  }
}

export async function changeFrontPage(editor: Editor, change: Change): Promise<FrontPage> {
  return changeDraft(editor.siteId, (draft) => applyChange(draft, change, editor));
}

/** "Add video": reads the link, asks the video site what the video is, and keeps a copy of its picture. */
export async function addVideo(editor: Editor, input: string): Promise<FrontPage> {
  const found = await findVideo(input);
  if (!found) throw new FrontPageError(UNREADABLE_VIDEO);

  return changeDraft(editor.siteId, async (draft, tx) => {
    if (draft.videos.some((v) => v.provider === found.provider && v.videoId === found.videoId)) {
      throw new FrontPageError("That video is already in your list.");
    }
    if (draft.videos.length >= MAX_VIDEOS) {
      throw new FrontPageError(`A front page can hold ${MAX_VIDEOS} videos. Remove one to add another.`);
    }
    const thumbnail = await keepVideoPicture(tx, { siteId: editor.siteId, userId: editor.userId, video: found });
    return {
      ...draft,
      videos: [
        ...draft.videos,
        {
          id: randomUUID(),
          provider: found.provider,
          videoId: found.videoId,
          ...(found.hash ? { hash: found.hash } : {}),
          title: found.title,
          channel: found.channel,
          thumbnail,
          placement: "testimonials" as const,
        },
      ],
    };
  });
}

/** The feed address a web page gives for itself, checked like any typed address. */
async function feedNamedBy(pageUrl: string): Promise<string | null> {
  const page = await feedSource().read(pageUrl);
  if (!page.ok) return null;
  const named = feedLinkInPage(page.body, pageUrl);
  if (!named || named === pageUrl) return null;
  return checkOutsideUrl(named).ok ? named : null;
}

/** "Add feed": the feed must answer and read as a feed before it is kept. */
export async function addFeed(editor: Editor, input: string): Promise<FrontPage> {
  const text = input.trim();
  if (!text) throw new FrontPageError("Enter the address of an RSS feed.");
  const checked = checkOutsideUrl(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
  if (!checked.ok) throw new FrontPageError(refusalMessage(checked.reason));
  let url = checked.url.toString();

  let read = await refreshFeed(editor.siteId, url);
  if (!read.ok) {
    // Perhaps this is the blog's own address. If the page names its feed, use that.
    const named = await feedNamedBy(url);
    const second = named ? await refreshFeed(editor.siteId, named) : null;
    if (!named || !second?.ok) throw new FrontPageError(read.message);
    url = named;
    read = second;
  }

  return changeDraft(editor.siteId, (draft) => {
    if (draft.feeds.some((feed) => feed.url === url)) throw new FrontPageError("That feed is already in your list.");
    if (draft.feeds.length >= MAX_FEEDS) {
      throw new FrontPageError(`A front page can read ${MAX_FEEDS} feeds. Remove one to add another.`);
    }
    const title = read.title || checked.url.hostname.replace(/^www\./, "");
    return { ...draft, feeds: [...draft.feeds, { id: randomUUID(), url, title: title.slice(0, 120) }] };
  });
}

/** "Upload logo (.png)" and "Replace image": the file is stored, then the draft points at it. */
export async function uploadPicture(editor: Editor, kind: "logo" | "banner", file: File): Promise<FrontPage> {
  return changeDraft(editor.siteId, async (draft, tx) => {
    const saved = await saveUpload({ siteId: editor.siteId, purpose: kind, file, uploadedByUserId: editor.userId, db: tx });
    const path = publicFilePath(saved);
    return kind === "logo"
      ? { ...draft, logo: { ...draft.logo, src: path } }
      : { ...draft, banner: { ...draft.banner, image: path } };
  });
}

/** Upload an image for a "Text and image" custom section. */
export async function uploadSectionImage(editor: Editor, sectionId: CustomSectionId, file: File): Promise<FrontPage> {
  return changeDraft(editor.siteId, async (draft, tx) => {
    const target = draft.customSections.find((s) => s.id === sectionId && s.kind === "text-image");
    if (!target) throw new FrontPageError("That section was not found.");
    const saved = await saveUpload({
      siteId: editor.siteId,
      purpose: "section_image",
      file,
      uploadedByUserId: editor.userId,
      db: tx,
    });
    const path = publicFilePath(saved);
    return {
      ...draft,
      customSections: draft.customSections.map((s) =>
        s.id === sectionId && s.kind === "text-image" ? { ...s, image: path } : s,
      ),
    };
  });
}

/** "Publish changes". */
export async function publish(editor: Editor): Promise<FrontPage> {
  const frontPage = await publishFrontPage(editor.siteId, editor.userId);
  // What was kept for feeds no longer in use can go.
  await forgetFeeds(
    editor.siteId,
    frontPage.published.feeds.map((feed) => feed.url),
  ).catch(() => undefined);
  return frontPage;
}
