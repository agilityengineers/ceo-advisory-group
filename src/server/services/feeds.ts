import "server-only";
import { env } from "@/server/env";
import { fakeWorld } from "./fake-world";
import { checkOutsideUrl, fetchOutside, type FetchRefusal } from "./outside-fetch";

/**
 * Reading an RSS feed from the address a chair gave. The real source goes
 * through the guarded fetch; the stand-in answers from the pretend world.
 */

export type FeedAnswer = { ok: true; body: string } | { ok: false; reason: FetchRefusal };

export interface FeedSource {
  read(url: string): Promise<FeedAnswer>;
}

/** Feeds are small. A megabyte is far more than a real one needs. */
const FEED_MAX_BYTES = 1024 * 1024;
const FEED_TIMEOUT_MS = 6_000;

const liveFeeds: FeedSource = {
  async read(url) {
    const result = await fetchOutside(url, {
      maxBytes: FEED_MAX_BYTES,
      timeoutMs: FEED_TIMEOUT_MS,
      accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1",
    });
    if (!result.ok) return result;
    return { ok: true, body: result.body.toString("utf8") };
  },
};

const fakeFeeds: FeedSource = {
  async read(url) {
    fakeWorld().calls.push(`feed.read ${url}`);
    // The same address rules as the real thing, so tests meet the same refusals.
    const checked = checkOutsideUrl(url);
    if (!checked.ok) return checked;
    const body = fakeWorld().feeds[checked.url.toString()] ?? fakeWorld().feeds[url];
    return body ? { ok: true, body } : { ok: false, reason: "not_found" };
  },
};

export function feedSource(): FeedSource {
  return env().SERVICES_MODE === "fake" ? fakeFeeds : liveFeeds;
}
