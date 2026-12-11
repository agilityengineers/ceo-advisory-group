import "server-only";
import type { SiteTx } from "@/server/db/client";
import { publicFilePath, saveUpload } from "@/server/files";
import { videoInfoSource, type VideoPicture } from "@/server/services/video-info";
import { parseVideoInput, PROVIDER_LABEL, type ParsedVideo } from "./videos";

/**
 * Reading a pasted video link the same way wherever a chair adds one (the
 * front page's Videos list, the chair page): only the video's id is
 * kept, the video site is asked once what the video is, and its picture
 * is copied onto this platform.
 */

export type FoundVideo = ParsedVideo & {
  title: string;
  channel: string;
  /** The video's picture as the video site gave it, not yet stored. */
  picture: VideoPicture | null;
};

export const UNREADABLE_VIDEO = "That is not a YouTube or Vimeo link we can read. Paste the video's link or its embed code.";

/** Null when the text is not a YouTube or Vimeo link or embed code. */
export async function findVideo(input: string): Promise<FoundVideo | null> {
  const parsed = parseVideoInput(input);
  if (!parsed) return null;
  const source = videoInfoSource();
  const info = await source.lookup(parsed).catch(() => null);
  const picture = info?.thumbnailUrl ? await source.picture(info.thumbnailUrl).catch(() => null) : null;
  return {
    ...parsed,
    title: info?.title || `${PROVIDER_LABEL[parsed.provider]} video`,
    channel: info?.channel ?? "",
    picture,
  };
}

/** Stores the video's picture for the site and gives its address, or "" when there is none to keep. */
export async function keepVideoPicture(
  tx: SiteTx,
  input: { siteId: string; userId: string; video: FoundVideo },
): Promise<string> {
  const { picture } = input.video;
  if (!picture) return "";
  const extension = picture.contentType === "image/png" ? "png" : picture.contentType === "image/webp" ? "webp" : "jpg";
  const file = new File([new Uint8Array(picture.bytes)], `video-${input.video.videoId}.${extension}`, { type: picture.contentType });
  try {
    const saved = await saveUpload({
      siteId: input.siteId,
      purpose: "video_thumbnail",
      file,
      uploadedByUserId: input.userId,
      db: tx,
    });
    return publicFilePath(saved);
  } catch {
    // No picture is fine: the card shows without one.
    return "";
  }
}
