import "server-only";
import { and, eq, inArray, lte } from "drizzle-orm";
import { schema, siteDb } from "@/server/db/client";
import { feedSource, type FeedSource } from "@/server/services/feeds";
import { refusalMessage } from "@/server/services/outside-fetch";
import { parseFeed, type FeedArticle } from "./feed-parser";
import type { Feed } from "./settings";

/**
 * Articles for the front page, from the site's RSS feeds.
 *
 * What each feed last said is kept in the database. A page read shows
 * what is kept; once that is older than half an hour, the same read asks
 * the feed again afterwards. There is no background timer.
 */

/** How long what a feed said is shown before the feed is asked again. */
export const FEED_FRESH_MS = 30 * 60 * 1000;
/** After a failed try, how long before the next one. */
export const FEED_RETRY_MS = 5 * 60 * 1000;

export type FeedState = { url: string; title: string | null; status: "ok" | "failed" | "new"; error: string | null; count: number };

export type LoadedArticles = {
  articles: FeedArticle[];
  /** Feeds whose kept copy has gone stale. The caller refreshes them once the page is sent. */
  stale: string[];
};

function newestFirst(a: FeedArticle, b: FeedArticle): number {
  return (b.date ?? "").localeCompare(a.date ?? "");
}

/**
 * Asks one feed and keeps the answer. A failed try keeps the articles
 * already held and notes why, so a feed that is down for an hour does not
 * empty the page.
 */
export async function refreshFeed(
  siteId: string,
  url: string,
  source: FeedSource = feedSource(),
  now: Date = new Date(),
): Promise<{ ok: true; title: string; count: number } | { ok: false; message: string }> {
  const answer = await source.read(url);
  const parsed = answer.ok ? parseFeed(answer.body) : null;
  const failure = !answer.ok
    ? refusalMessage(answer.reason)
    : !parsed
      ? "That address is not an RSS feed we can read."
      : null;

  await siteDb(siteId, async (tx) => {
    if (parsed && !failure) {
      const values = { title: parsed.title || null, items: parsed.items, status: "ok" as const, error: null, fetchedAt: now };
      await tx
        .insert(schema.siteFeedCache)
        .values({ siteId, url, ...values })
        .onConflictDoUpdate({ target: [schema.siteFeedCache.siteId, schema.siteFeedCache.url], set: values });
    } else {
      const values = { status: "failed" as const, error: failure, fetchedAt: now };
      await tx
        .insert(schema.siteFeedCache)
        .values({ siteId, url, items: [], ...values })
        .onConflictDoUpdate({ target: [schema.siteFeedCache.siteId, schema.siteFeedCache.url], set: values });
    }
  });
  if (parsed && !failure) return { ok: true, title: parsed.title, count: parsed.items.length };
  return { ok: false, message: failure ?? "That feed could not be read." };
}

/** Refreshes feeds that have gone stale. Quiet on failure: the kept copy stays. */
export async function refreshFeeds(siteId: string, urls: string[], source: FeedSource = feedSource()): Promise<void> {
  for (const url of urls) {
    try {
      await refreshFeed(siteId, url, source);
    } catch (error) {
      console.warn("A feed could not be refreshed:", error instanceof Error ? error.message : error);
    }
  }
}

/**
 * The latest articles across the site's feeds. A feed never read before
 * is read now, so a new feed shows at once; a stale one is handed back in
 * `stale` after being marked as taken, so only one reader refreshes it.
 */
export async function loadArticles(
  siteId: string,
  feeds: Pick<Feed, "url">[],
  count: number,
  options: { source?: FeedSource; now?: Date } = {},
): Promise<LoadedArticles> {
  const urls = [...new Set(feeds.map((feed) => feed.url))];
  if (urls.length === 0) return { articles: [], stale: [] };
  const now = options.now ?? new Date();

  const read = () =>
    siteDb(siteId, (tx) => tx.select().from(schema.siteFeedCache).where(inArray(schema.siteFeedCache.url, urls)));
  let rows = await read();

  const unread = urls.filter((url) => !rows.some((row) => row.url === url));
  if (unread.length > 0) {
    for (const url of unread) await refreshFeed(siteId, url, options.source, now);
    rows = await read();
  }

  const stale: string[] = [];
  for (const row of rows) {
    if (unread.includes(row.url)) continue;
    const staleBefore = new Date(now.getTime() - (row.status === "ok" ? FEED_FRESH_MS : FEED_RETRY_MS));
    if (row.fetchedAt > staleBefore) continue;
    // Mark it as taken. Whoever changes the row gets to refresh it; a reader a moment later does not.
    const taken = await siteDb(siteId, (tx) =>
      tx
        .update(schema.siteFeedCache)
        .set({ fetchedAt: now })
        .where(and(eq(schema.siteFeedCache.url, row.url), lte(schema.siteFeedCache.fetchedAt, staleBefore)))
        .returning({ url: schema.siteFeedCache.url }),
    );
    if (taken.length > 0) stale.push(row.url);
  }

  const seen = new Set<string>();
  const articles = urls
    .flatMap((url) => rows.find((row) => row.url === url)?.items ?? [])
    .filter((article) => (seen.has(article.link) ? false : (seen.add(article.link), true)))
    .sort(newestFirst)
    .slice(0, count);
  return { articles, stale };
}

/** What is known about each feed, for the settings screen. */
export async function loadFeedStates(siteId: string, feeds: Pick<Feed, "url">[]): Promise<FeedState[]> {
  const urls = feeds.map((feed) => feed.url);
  if (urls.length === 0) return [];
  const rows = await siteDb(siteId, (tx) =>
    tx.select().from(schema.siteFeedCache).where(inArray(schema.siteFeedCache.url, urls)),
  );
  return urls.map((url) => {
    const row = rows.find((r) => r.url === url);
    return row
      ? { url, title: row.title, status: row.status, error: row.error, count: row.items.length }
      : { url, title: null, status: "new", error: null, count: 0 };
  });
}

/** Forgets what was kept for feeds a site no longer uses. */
export async function forgetFeeds(siteId: string, keep: string[]): Promise<void> {
  await siteDb(siteId, async (tx) => {
    const rows = await tx.select({ url: schema.siteFeedCache.url }).from(schema.siteFeedCache);
    const gone = rows.map((row) => row.url).filter((url) => !keep.includes(url));
    if (gone.length > 0) await tx.delete(schema.siteFeedCache).where(inArray(schema.siteFeedCache.url, gone));
  });
}
