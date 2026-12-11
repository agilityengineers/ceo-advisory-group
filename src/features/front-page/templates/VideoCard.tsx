"use client";

import { useState } from "react";
import type { Video } from "../settings";
import { playerUrl, watchUrl } from "../videos";

/**
 * A video as drawn: its picture with a play button. The player itself,
 * and with it anything the video site sets in the visitor's browser,
 * loads only after the visitor presses play. With scripts off the card is
 * a plain link to the video.
 */
export function VideoCard(props: {
  video: Pick<Video, "provider" | "videoId" | "hash" | "title" | "channel" | "thumbnail">;
  showTitle?: boolean;
  /**
   * The play button in the site's own accent colour, as the chair page
   * draws it, with the video's title beneath when there is no picture.
   */
  accentPlay?: boolean;
}) {
  const { video } = props;
  const [playing, setPlaying] = useState(false);
  const title = video.title || "Video";

  if (playing) {
    return (
      <div className="yt">
        <iframe
          src={playerUrl(video)}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
    );
  }

  // The first word of the channel's name stands in for its round badge.
  const badge = video.channel.split(/[\s,]+/)[0]?.slice(0, 8).toUpperCase() ?? "";

  return (
    <a
      className="yt"
      href={watchUrl(video)}
      // With the title printed on the card, the card's own words name it.
      aria-label={props.showTitle ? undefined : `Play video: ${title}`}
      onClick={(event) => {
        // A new-tab click still opens the video on its own site.
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        setPlaying(true);
      }}
    >
      {video.thumbnail ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="yt-img" src={video.thumbnail} alt="" />
      ) : null}
      {props.showTitle ? (
        <span className="yt-title">
          {badge ? (
            <span className="yt-avatar" aria-hidden="true">
              {badge}
            </span>
          ) : null}
          <span className="yt-text">
            <span className="yt-name">
              <span className="sr-only">Play video: </span>
              {title}
            </span>
            {video.channel ? <span className="yt-chan">{video.channel}</span> : null}
          </span>
        </span>
      ) : null}
      {props.accentPlay ? (
        <span className="yt-accent" aria-hidden="true">
          <svg width="76" height="54" viewBox="0 0 68 48">
            <rect width="68" height="48" rx="12" fill="#ffb400" />
            <path d="M45 24 27 14v20z" fill="#10202d" />
          </svg>
          {video.thumbnail ? null : <span className="yt-accent-title">{title}</span>}
        </span>
      ) : (
      <span className="yt-play" aria-hidden="true">
        <svg width="68" height="48" viewBox="0 0 68 48">
          <path
            d="M66.5 7.7c-.8-2.9-2.5-5.4-5.4-6.2C55.8.1 34 0 34 0S12.2.1 6.9 1.5C4 2.3 2.3 4.8 1.5 7.7.1 13 0 24 0 24s.1 11 1.5 16.3c.8 2.9 2.5 5.4 5.4 6.2C12.2 47.9 34 48 34 48s21.8-.1 27.1-1.5c2.9-.8 4.6-3.3 5.4-6.2C67.9 35 68 24 68 24s-.1-11-1.5-16.3z"
            fill="#f03"
          />
          <path d="M45 24 27 14v20" fill="#fff" />
        </svg>
      </span>
      )}
    </a>
  );
}
