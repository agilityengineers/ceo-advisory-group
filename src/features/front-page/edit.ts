import "server-only";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { publicFilePath, saveUpload } from "@/server/files";
import { checkOutsideUrl, refusalMessage } from "@/server/services/outside-fetch";
import { videoInfoSource } from "@/server/services/video-info";
import { feedSource } from "@/server/services/feeds";
import { forgetFeeds, refreshFeed } from "./articles";
import { feedLinkInPage } from "./feed-parser";
import {
  DEFAULT_BANNER,
  DEFAULT_BANNER_LINK,
  DEFAULT_LOGO,
  LEGAL_MAX,
  MAX_FEEDS,
  MAX_VIDEOS,
  PLACEMENTS,
  SECTION_IDS,
  TEMPLATES,
  type FrontPageSettings,
  type SectionId,
} from "./settings";
import { changeDraft, publishFrontPage, type FrontPage } from "./store";
import { parseVideoInput, PROVIDER_LABEL } from "./videos";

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
};

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const sectionId = z.enum(SECTION_IDS);

/** One small change, as the screen sends it. */
export const changeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("section"), id: sectionId, on: z.boolean() }),
  z.object({ kind: z.literal("order"), ids: z.array(sectionId).length(SECTION_IDS.length) }),
  z.object({ kind: z.literal("logoShow"), on: z.boolean() }),
  z.object({ kind: z.literal("logoBackground"), value: z.enum(["none", "white"]) }),
  z.object({ kind: z.literal("logoDefault") }),
  z.object({ kind: z.literal("template"), value: z.enum(TEMPLATES) }),
  z.object({ kind: z.literal("chairs"), value: z.enum(["single", "co"]) }),
  z.object({ kind: z.literal("videoPlacement"), id: uuid, placement: z.enum(PLACEMENTS) }),
  z.object({ kind: z.literal("videoRemove"), id: uuid }),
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

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function applyChange(draft: FrontPageSettings, change: Change, editor: Pick<Editor, "coChairsOn">): FrontPageSettings {
  switch (change.kind) {
    case "section":
      return { ...draft, sections: draft.sections.map((s) => (s.id === change.id ? { ...s, on: change.on } : s)) };
    case "order": {
      if (new Set(change.ids).size !== SECTION_IDS.length) throw new FrontPageError("That order is missing a section.");
      const on = new Map(draft.sections.map((s) => [s.id, s.on]));
      return { ...draft, sections: change.ids.map((id: SectionId) => ({ id, on: on.get(id) ?? true })) };
    }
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
      return { ...draft, videos: draft.videos.map((v) => (v.id === change.id ? { ...v, placement: change.placement } : v)) };
    case "videoRemove":
      return { ...draft, videos: draft.videos.filter((v) => v.id !== change.id) };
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
  const parsed = parseVideoInput(input);
  if (!parsed) {
    throw new FrontPageError("That is not a YouTube or Vimeo link we can read. Paste the video's link or its embed code.");
  }
  const source = videoInfoSource();
  const info = await source.lookup(parsed).catch(() => null);
  const picture = info?.thumbnailUrl ? await source.picture(info.thumbnailUrl).catch(() => null) : null;

  return changeDraft(editor.siteId, async (draft, tx) => {
    if (draft.videos.some((v) => v.provider === parsed.provider && v.videoId === parsed.videoId)) {
      throw new FrontPageError("That video is already in your list.");
    }
    if (draft.videos.length >= MAX_VIDEOS) {
      throw new FrontPageError(`A front page can hold ${MAX_VIDEOS} videos. Remove one to add another.`);
    }
    let thumbnail = "";
    if (picture) {
      const extension = picture.contentType === "image/png" ? "png" : picture.contentType === "image/webp" ? "webp" : "jpg";
      const file = new File([new Uint8Array(picture.bytes)], `video-${parsed.videoId}.${extension}`, { type: picture.contentType });
      try {
        const saved = await saveUpload({
          siteId: editor.siteId,
          purpose: "video_thumbnail",
          file,
          uploadedByUserId: editor.userId,
          db: tx,
        });
        thumbnail = publicFilePath(saved);
      } catch {
        // No picture is fine: the card shows "No preview".
      }
    }
    return {
      ...draft,
      videos: [
        ...draft.videos,
        {
          id: randomUUID(),
          ...parsed,
          title: info?.title || `${PROVIDER_LABEL[parsed.provider]} video`,
          channel: info?.channel ?? "",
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
