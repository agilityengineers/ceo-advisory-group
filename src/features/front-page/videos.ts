import type { Video, VideoCount } from "./settings";

/**
 * Reading a video link or an embed code.
 *
 * A chair pastes whatever the video site gave them. Only the video's id
 * is kept; the player address is built again from that id, so nothing
 * that was pasted is ever put on the page as markup.
 */

export type ParsedVideo = { provider: "youtube" | "vimeo"; videoId: string; hash?: string };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{5,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,20}$/;

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com"]);

/** The address inside an embed code's iframe, or the text itself when it is a plain link. */
function linkFrom(input: string): string | null {
  const text = input.trim();
  if (!text || text.length > 2000) return null;
  // An embed code is markup from its first character; anything else holding markup is not a link.
  if (text.startsWith("<") && /<\s*iframe\b/i.test(text)) {
    const src = /<\s*iframe\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(text);
    const found = src?.[1] ?? src?.[2];
    return found ? found.replace(/&amp;/g, "&").trim() : null;
  }
  // Any other markup is not a link.
  if (/[<>"'\s]/.test(text)) return null;
  return text;
}

function parseUrl(link: string): URL | null {
  const withScheme = link.startsWith("//") ? `https:${link}` : /^[a-z][a-z0-9+.-]*:/i.test(link) ? link : `https://${link}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  // A name before an @ can make a link look like it goes somewhere it does not.
  if (url.username || url.password || url.port) return null;
  return url;
}

export function parseVideoInput(input: string): ParsedVideo | null {
  const link = linkFrom(input);
  if (!link) return null;
  const url = parseUrl(link);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") {
    return parts.length === 1 && YOUTUBE_ID.test(parts[0]) ? { provider: "youtube", videoId: parts[0] } : null;
  }
  if (YOUTUBE_HOSTS.has(host)) {
    let id: string | null = null;
    if (parts.length === 1 && parts[0] === "watch") id = url.searchParams.get("v");
    else if (parts.length === 2 && ["embed", "shorts", "live", "v"].includes(parts[0])) id = parts[1];
    return id && YOUTUBE_ID.test(id) ? { provider: "youtube", videoId: id } : null;
  }
  if (host === "player.vimeo.com") {
    if (parts.length !== 2 || parts[0] !== "video" || !VIMEO_ID.test(parts[1])) return null;
    const hash = url.searchParams.get("h");
    if (hash && !VIMEO_HASH.test(hash)) return null;
    return { provider: "vimeo", videoId: parts[1], ...(hash ? { hash } : {}) };
  }
  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/123, vimeo.com/123/abcdef (unlisted), vimeo.com/channels/name/123, vimeo.com/groups/name/videos/123
    if (parts.length === 1 && VIMEO_ID.test(parts[0])) return { provider: "vimeo", videoId: parts[0] };
    if (parts.length === 2 && VIMEO_ID.test(parts[0]) && VIMEO_HASH.test(parts[1])) {
      return { provider: "vimeo", videoId: parts[0], hash: parts[1] };
    }
    if (parts.length === 3 && parts[0] === "channels" && VIMEO_ID.test(parts[2])) return { provider: "vimeo", videoId: parts[2] };
    if (parts.length === 4 && parts[0] === "groups" && parts[2] === "videos" && VIMEO_ID.test(parts[3])) {
      return { provider: "vimeo", videoId: parts[3] };
    }
    return null;
  }
  return null;
}

type VideoRef = Pick<Video, "provider" | "videoId" | "hash">;

/** Where the video plays on its own site. The play button links here when scripts are off. */
export function watchUrl(video: VideoRef): string {
  if (video.provider === "youtube") return `https://www.youtube.com/watch?v=${video.videoId}`;
  return `https://vimeo.com/${video.videoId}${video.hash ? `/${video.hash}` : ""}`;
}

/**
 * The player, loaded only after a visitor presses play. YouTube's
 * no-cookie address and Vimeo's do-not-track setting keep the visit private.
 */
export function playerUrl(video: VideoRef): string {
  if (video.provider === "youtube") {
    return `https://www.youtube-nocookie.com/embed/${video.videoId}?autoplay=1&rel=0`;
  }
  const hash = video.hash ? `h=${video.hash}&` : "";
  return `https://player.vimeo.com/video/${video.videoId}?${hash}autoplay=1&dnt=1`;
}

/** The link as the Videos table prints it, without the scheme. */
export function displayLink(video: VideoRef): string {
  return watchUrl(video).replace(/^https:\/\/(www\.)?/, "");
}

export const PROVIDER_LABEL: Record<Video["provider"], string> = { youtube: "YouTube", vimeo: "Vimeo" };

/**
 * The member videos one visit shows, dealt from the videos a page may
 * show. Rows are always full: three, or six when the chair asked for six
 * and there are six to show. With more videos than that, each visit gets
 * its own set, picked at random and in a random order. With no more than
 * the number shown there is nothing to pick, so they keep the order of
 * the Videos list.
 */
export function dealVideos<T>(pool: readonly T[], want: VideoCount, random: () => number = Math.random): T[] {
  const size = want === 6 && pool.length >= 6 ? 6 : 3;
  if (pool.length <= size) return [...pool];
  const deck = [...pool];
  // The first `size` places of a shuffle: each takes one of the videos not yet dealt.
  for (let index = 0; index < size; index += 1) {
    const left = deck.length - index;
    const roll = Math.floor(random() * left);
    // A source that strays outside 0 to 1 still lands on a video not yet dealt.
    const pick = index + (roll >= 0 && roll < left ? roll : 0);
    [deck[index], deck[pick]] = [deck[pick], deck[index]];
  }
  return deck.slice(0, size);
}
