import "server-only";
import { env } from "@/server/env";
import { fakeWorld } from "./fake-world";
import { fetchOutside } from "./outside-fetch";

/**
 * What a video site says about one of its videos: the title, the channel
 * and a picture. Asked once, when a chair adds the video, through the
 * sites' public oEmbed addresses (youtube.com/oembed and
 * vimeo.com/api/oembed.json, as documented in December 2026). The picture
 * is copied onto this platform so a visitor's browser asks the video site
 * for nothing until they press play.
 */

export type VideoRef = { provider: "youtube" | "vimeo"; videoId: string; hash?: string };
export type VideoInfo = { title: string; channel: string; thumbnailUrl: string | null };
export type VideoPicture = { bytes: Buffer; contentType: "image/jpeg" | "image/png" | "image/webp" };

export interface VideoInfoSource {
  lookup(video: VideoRef): Promise<VideoInfo | null>;
  picture(url: string): Promise<VideoPicture | null>;
}

const OEMBED_HOSTS = ["www.youtube.com", "vimeo.com"];
/** The only places a video's picture is ever fetched from. */
const PICTURE_HOSTS = ["i.ytimg.com", "i.vimeocdn.com"];
const PICTURE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

function oembedUrl(video: VideoRef): string {
  if (video.provider === "youtube") {
    const watch = `https://www.youtube.com/watch?v=${video.videoId}`;
    return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`;
  }
  const page = `https://vimeo.com/${video.videoId}${video.hash ? `/${video.hash}` : ""}`;
  return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(page)}`;
}

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

const liveVideoInfo: VideoInfoSource = {
  async lookup(video) {
    const result = await fetchOutside(oembedUrl(video), {
      allowHosts: OEMBED_HOSTS,
      maxBytes: 64 * 1024,
      timeoutMs: 5_000,
      accept: "application/json",
    });
    if (!result.ok) return null;
    let data: Record<string, unknown>;
    try {
      data = JSON.parse(result.body.toString("utf8")) as Record<string, unknown>;
    } catch {
      return null;
    }
    const thumbnail = text(data.thumbnail_url, 500);
    return {
      title: text(data.title, 200),
      channel: text(data.author_name, 120),
      thumbnailUrl: thumbnail || null,
    };
  },
  async picture(url) {
    const result = await fetchOutside(url, {
      allowHosts: PICTURE_HOSTS,
      maxBytes: 2 * 1024 * 1024,
      timeoutMs: 5_000,
      accept: "image/jpeg, image/png",
    });
    if (!result.ok) return null;
    const contentType = PICTURE_TYPES.find((type) => result.contentType.startsWith(type));
    return contentType ? { bytes: result.body, contentType } : null;
  },
};

// A real one-pixel PNG, standing in for a video's picture.
const FAKE_PICTURE = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

const fakeVideoInfo: VideoInfoSource = {
  async lookup(video) {
    fakeWorld().calls.push(`video.lookup ${video.provider} ${video.videoId}`);
    if (video.videoId.includes("unknown") || video.videoId.startsWith("404")) return null;
    const noPicture = video.videoId.includes("nopreview") || video.videoId.startsWith("999");
    return {
      title: `Sample ${video.provider === "youtube" ? "YouTube" : "Vimeo"} video ${video.videoId}`,
      channel: "Sample Channel",
      thumbnailUrl: noPicture ? null : `https://${PICTURE_HOSTS[video.provider === "youtube" ? 0 : 1]}/fake/${video.videoId}.png`,
    };
  },
  async picture(url) {
    fakeWorld().calls.push(`video.picture ${url}`);
    return { bytes: FAKE_PICTURE, contentType: "image/png" };
  },
};

export function videoInfoSource(): VideoInfoSource {
  return env().SERVICES_MODE === "fake" ? fakeVideoInfo : liveVideoInfo;
}
