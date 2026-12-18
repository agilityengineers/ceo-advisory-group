import { describe, expect, it } from "vitest";
import { articleDate, feedDate, parseFeed, plainText } from "@/features/front-page/feed-parser";
import {
  defaultSettings,
  firstSiteSettings,
  readSettings,
  sameSettings,
  SECTION_IDS,
  type Placement,
  type Video,
} from "@/features/front-page/settings";
import { dealVideos, displayLink, parseVideoInput, playerUrl, watchUrl } from "@/features/front-page/videos";
import { buildView, PUBLIC_LINKS } from "@/features/front-page/view";
import type { PublicChair } from "@/features/front-page/chairs";
import {
  checkOutsideUrl,
  fetchOutside,
  isPublicAddress,
  type Resolver,
  type Transport,
  type TransportResponse,
} from "@/server/services/outside-fetch";

/** Rules of the front page that need no database. */

describe("video links", () => {
  const youtube = (videoId: string) => ({ provider: "youtube", videoId });

  it.each([
    ["https://www.youtube.com/watch?v=CtKW6apsGS4", "CtKW6apsGS4"],
    ["https://youtube.com/watch?v=CtKW6apsGS4&t=42s", "CtKW6apsGS4"],
    ["http://www.youtube.com/watch?feature=share&v=_s6LU4f7iCo", "_s6LU4f7iCo"],
    ["youtube.com/watch?v=-aHPCXLaE-c", "-aHPCXLaE-c"],
    ["https://m.youtube.com/watch?v=CtKW6apsGS4", "CtKW6apsGS4"],
    ["https://youtu.be/CtKW6apsGS4", "CtKW6apsGS4"],
    ["https://youtu.be/CtKW6apsGS4?si=abcDEF", "CtKW6apsGS4"],
    ["https://www.youtube.com/embed/CtKW6apsGS4", "CtKW6apsGS4"],
    ["https://www.youtube-nocookie.com/embed/CtKW6apsGS4?rel=0", "CtKW6apsGS4"],
    ["https://www.youtube.com/shorts/CtKW6apsGS4", "CtKW6apsGS4"],
    ["https://www.youtube.com/live/CtKW6apsGS4", "CtKW6apsGS4"],
    ["  https://www.youtube.com/watch?v=CtKW6apsGS4  ", "CtKW6apsGS4"],
  ])("reads the YouTube link %s", (link, id) => {
    expect(parseVideoInput(link)).toEqual(youtube(id));
  });

  it.each([
    ["https://vimeo.com/76979871", { provider: "vimeo", videoId: "76979871" }],
    ["vimeo.com/76979871", { provider: "vimeo", videoId: "76979871" }],
    ["https://vimeo.com/76979871/abc123def4", { provider: "vimeo", videoId: "76979871", hash: "abc123def4" }],
    ["https://player.vimeo.com/video/76979871", { provider: "vimeo", videoId: "76979871" }],
    ["https://player.vimeo.com/video/76979871?h=abc123def4&badge=0", { provider: "vimeo", videoId: "76979871", hash: "abc123def4" }],
    ["https://vimeo.com/channels/staffpicks/76979871", { provider: "vimeo", videoId: "76979871" }],
    ["https://vimeo.com/groups/motion/videos/76979871", { provider: "vimeo", videoId: "76979871" }],
  ])("reads the Vimeo link %s", (link, expected) => {
    expect(parseVideoInput(link)).toEqual(expected);
  });

  it("reads the video out of an embed code and keeps nothing else from it", () => {
    const youtubeCode =
      '<iframe width="560" height="315" src="https://www.youtube.com/embed/CtKW6apsGS4?si=x&amp;start=3" title="YouTube video player" frameborder="0" onload="alert(1)" allowfullscreen></iframe>';
    expect(parseVideoInput(youtubeCode)).toEqual(youtube("CtKW6apsGS4"));

    const vimeoCode =
      '<div style="padding:56.25% 0 0 0;position:relative;"><iframe src="https://player.vimeo.com/video/76979871?h=abc123def4&amp;title=0" frameborder="0"></iframe></div><script src="https://player.vimeo.com/api/player.js"></script>';
    expect(parseVideoInput(vimeoCode)).toEqual({ provider: "vimeo", videoId: "76979871", hash: "abc123def4" });

    const single = "<iframe src='https://www.youtube.com/embed/CtKW6apsGS4'></iframe>";
    expect(parseVideoInput(single)).toEqual(youtube("CtKW6apsGS4"));
  });

  it.each([
    "",
    "not a link",
    "https://example.com/watch?v=CtKW6apsGS4",
    "https://www.youtube.com.evil.example/watch?v=CtKW6apsGS4",
    "https://evilyoutube.com/watch?v=CtKW6apsGS4",
    "https://www.youtube.com@evil.example/watch?v=CtKW6apsGS4",
    "https://user:pass@www.youtube.com/watch?v=CtKW6apsGS4",
    "https://www.youtube.com:8443/watch?v=CtKW6apsGS4",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch?v=CtKW6apsGS4extra",
    "https://www.youtube.com/watch",
    "https://www.youtube.com/channel/UC123",
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/embed/CtKW6apsGS4/extra",
    "https://youtu.be/",
    "https://vimeo.com/",
    "https://vimeo.com/about",
    "https://vimeo.com/76979871/NOT-A-HASH",
    "https://player.vimeo.com/video/76979871?h=<script>",
    "https://vimeo.com.evil.example/76979871",
    "javascript:alert(1)",
    "data:text/html,<iframe src='https://www.youtube.com/embed/CtKW6apsGS4'>",
    "ftp://www.youtube.com/watch?v=CtKW6apsGS4",
    "<script>alert(1)</script>",
    '<iframe src="javascript:alert(1)"></iframe>',
    '<iframe src="https://evil.example/embed/CtKW6apsGS4"></iframe>',
    '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
    '<img src="https://www.youtube.com/embed/CtKW6apsGS4">',
    "https://www.youtube.com/watch?v=CtKW6apsGS4 <script>alert(1)</script>",
    "x".repeat(3000),
  ])("refuses %s", (input) => {
    expect(parseVideoInput(input)).toBeNull();
  });

  it("builds the player and the plain link from the id alone", () => {
    const video = { provider: "youtube" as const, videoId: "CtKW6apsGS4" };
    expect(playerUrl(video)).toBe("https://www.youtube-nocookie.com/embed/CtKW6apsGS4?autoplay=1&rel=0");
    expect(watchUrl(video)).toBe("https://www.youtube.com/watch?v=CtKW6apsGS4");
    expect(displayLink(video)).toBe("youtube.com/watch?v=CtKW6apsGS4");

    const unlisted = { provider: "vimeo" as const, videoId: "76979871", hash: "abc123def4" };
    expect(playerUrl(unlisted)).toBe("https://player.vimeo.com/video/76979871?h=abc123def4&autoplay=1&dnt=1");
    expect(watchUrl(unlisted)).toBe("https://vimeo.com/76979871/abc123def4");
    expect(displayLink({ provider: "vimeo", videoId: "76979871" })).toBe("vimeo.com/76979871");
  });
});

describe("reading a feed", () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
  <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
    <channel>
      <title>Articles &amp; News</title>
      <link>https://news.example.com/</link>
      <item>
        <title><![CDATA[Unlocking CEO Leadership <b>Potential</b>]]></title>
        <link>https://news.example.com/unlocking</link>
        <pubDate>Wed, 04 Nov 2026 23:30:00 -0500</pubDate>
        <description>&lt;p&gt;Discover how a peer group &lt;script&gt;alert(1)&lt;/script&gt;helps &amp;amp; guides.&lt;/p&gt;</description>
        <media:content url="https://news.example.com/img/one.webp" medium="image" />
      </item>
      <item>
        <title>Second &#8211; post</title>
        <link>http://news.example.com/second</link>
        <pubDate>Sat, 31 Oct 2026 09:00:00 GMT</pubDate>
        <content:encoded><![CDATA[<img src="https://news.example.com/img/two.jpg" onerror="alert(1)"><p>Body text</p>]]></content:encoded>
        <enclosure url="http://news.example.com/img/plain-http.jpg" type="image/jpeg" />
      </item>
      <item>
        <title>A script link</title>
        <link>javascript:alert(1)</link>
      </item>
      <item>
        <title></title>
        <link>https://news.example.com/untitled</link>
      </item>
    </channel>
  </rss>`;

  it("takes the title, link, date, words and picture of each post", () => {
    const feed = parseFeed(rss);
    expect(feed?.title).toBe("Articles & News");
    expect(feed?.items).toEqual([
      {
        title: "Unlocking CEO Leadership Potential",
        link: "https://news.example.com/unlocking",
        excerpt: "Discover how a peer group helps & guides.",
        image: "https://news.example.com/img/one.webp",
        // The day as the feed wrote it, whatever the time zone.
        date: "2026-11-04",
      },
      {
        title: "Second – post",
        link: "http://news.example.com/second",
        excerpt: "Body text",
        // A plain http picture is passed over for the https one inside the post.
        image: "https://news.example.com/img/two.jpg",
        date: "2026-10-31",
      },
    ]);
  });

  it("leaves no markup in any field", () => {
    const feed = parseFeed(rss);
    const text = JSON.stringify(feed);
    expect(text).not.toMatch(/<|>|script|onerror|javascript:/i);
  });

  it("reads an Atom feed", () => {
    const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Atom News</title>
      <entry><title type="html">First &lt;em&gt;entry&lt;/em&gt;</title>
        <link rel="self" href="https://atom.example.com/self"/><link rel="alternate" href="https://atom.example.com/first"/>
        <published>2026-10-29T08:00:00Z</published><summary>Short words</summary></entry></feed>`;
    expect(parseFeed(atom)).toEqual({
      title: "Atom News",
      items: [{ title: "First entry", link: "https://atom.example.com/first", excerpt: "Short words", image: null, date: "2026-10-29" }],
    });
  });

  it("refuses what is not a feed, and a feed that defines its own entities", () => {
    expect(parseFeed("<html><body>Just a page</body></html>")).toBeNull();
    expect(parseFeed("")).toBeNull();
    const bomb = `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]><rss><channel><title>&b;</title></channel></rss>`;
    expect(parseFeed(bomb)).toBeNull();
  });

  it("keeps at most thirty posts and shortens long text", () => {
    const items = Array.from({ length: 80 }, (_, i) => `<item><title>Post ${i}</title><link>https://n.example.com/${i}</link><description>${"word ".repeat(300)}</description></item>`);
    const feed = parseFeed(`<rss><channel><title>Many</title>${items.join("")}</channel></rss>`);
    expect(feed?.items).toHaveLength(30);
    expect(feed?.items[0].excerpt.length).toBeLessThanOrEqual(400);
    expect(feed?.items[0].excerpt.endsWith("…")).toBe(true);
  });

  it("turns text with hidden control characters and stacked escapes into plain words", () => {
    expect(plainText("a\u0000b\u202ec &amp;lt;b&amp;gt;bold&amp;lt;/b&amp;gt;", 100)).toBe("a b c bold");
    expect(plainText("<style>p{}</style>Hello<!-- note --> world", 100)).toBe("Hello world");
  });

  it("reads dates and prints them the way the original site does", () => {
    expect(feedDate("Wed, 04 Nov 2026 23:30:00 -0500")).toBe("2026-11-04");
    expect(feedDate("2026-10-31T01:00:00+09:00")).toBe("2026-10-31");
    expect(feedDate("October 27, 2026")).toBe("2026-10-27");
    expect(feedDate("someday")).toBeNull();
    expect(articleDate("2026-11-04")).toBe("November 04.2026");
    expect(articleDate(null)).toBe("");
  });
});

describe("fetching an address a chair typed", () => {
  it("accepts only https addresses on a named public host", () => {
    expect(checkOutsideUrl("https://news.example.com/feed.xml").ok).toBe(true);
    expect(checkOutsideUrl("https://news.example.com:443/feed").ok).toBe(true);
    for (const [url, reason] of [
      ["http://news.example.com/feed.xml", "not_https"],
      ["ftp://news.example.com/feed.xml", "not_https"],
      ["file:///etc/passwd", "not_https"],
      ["not a url", "bad_url"],
      ["https://user:secret@news.example.com/feed", "bad_url"],
      ["https://news.example.com:8443/feed", "bad_url"],
      ["https://127.0.0.1/feed", "private_address"],
      ["https://10.0.0.5/feed", "private_address"],
      ["https://[::1]/feed", "private_address"],
      ["https://2130706433/feed", "private_address"],
      ["https://localhost/feed", "private_address"],
      ["https://intranet/feed", "private_address"],
      ["https://db.internal/feed", "private_address"],
      ["https://printer.local/feed", "private_address"],
    ] as const) {
      expect(checkOutsideUrl(url), url).toEqual({ ok: false, reason });
    }
  });

  it("tells public addresses from private, loopback and link-local ones", () => {
    for (const address of ["93.184.216.34", "8.8.8.8", "2606:2800:220:1:248:1893:25c8:1946"]) {
      expect(isPublicAddress(address), address).toBe(true);
    }
    for (const address of [
      "127.0.0.1",
      "127.8.9.1",
      "10.1.2.3",
      "172.16.0.1",
      "172.31.255.254",
      "192.168.1.1",
      "169.254.169.254",
      "100.64.0.1",
      "0.0.0.0",
      "224.0.0.1",
      "255.255.255.255",
      "::1",
      "::",
      "fe80::1",
      "fc00::1",
      "fd12:3456::1",
      "ff02::1",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:7f00:1",
      "64:ff9b::7f00:1",
      "2002:7f00:1::",
      // The old way of writing IPv4 inside IPv6, and the mapped form spelled out in full.
      "::7f00:1",
      "::127.0.0.1",
      "::a00:1",
      "0:0:0:0:0:ffff:7f00:1",
      "not-an-address",
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  const publicResolver: Resolver = async () => [{ address: "93.184.216.34", family: 4 }];
  const answer = (overrides: Partial<TransportResponse> = {}): TransportResponse => ({
    status: 200,
    headers: { "content-type": "application/rss+xml" },
    body: Buffer.from("<rss></rss>"),
    tooLarge: false,
    ...overrides,
  });

  it("connects to the very address it checked", async () => {
    const seen: string[] = [];
    const transport: Transport = async (request) => {
      seen.push(`${request.url.hostname} at ${request.address.address}`);
      return answer();
    };
    const result = await fetchOutside("https://news.example.com/feed.xml", { resolver: publicResolver, transport });
    expect(result).toMatchObject({ ok: true, contentType: "application/rss+xml", finalUrl: "https://news.example.com/feed.xml" });
    expect(seen).toEqual(["news.example.com at 93.184.216.34"]);
  });

  it("asks nothing of the network for an address it refuses", async () => {
    let asked = 0;
    const resolver: Resolver = async () => {
      asked += 1;
      return [{ address: "93.184.216.34", family: 4 }];
    };
    const transport: Transport = async () => {
      asked += 1;
      return answer();
    };
    expect(await fetchOutside("http://news.example.com/feed", { resolver, transport })).toEqual({ ok: false, reason: "not_https" });
    expect(await fetchOutside("https://169.254.169.254/latest/meta-data", { resolver, transport })).toEqual({
      ok: false,
      reason: "private_address",
    });
    expect(asked).toBe(0);
  });

  it("refuses a name that leads to a private address, even beside a public one", async () => {
    let connected = false;
    const transport: Transport = async () => {
      connected = true;
      return answer();
    };
    for (const addresses of [
      [{ address: "10.0.0.8", family: 4 as const }],
      [{ address: "127.0.0.1", family: 4 as const }],
      [{ address: "::1", family: 6 as const }],
      [
        { address: "93.184.216.34", family: 4 as const },
        { address: "192.168.0.10", family: 4 as const },
      ],
    ]) {
      const result = await fetchOutside("https://rebind.example.com/feed", { resolver: async () => addresses, transport });
      expect(result).toEqual({ ok: false, reason: "private_address" });
    }
    expect(connected).toBe(false);
  });

  it("checks every redirect the same way, and follows only a few", async () => {
    const toPrivate: Transport = async () => answer({ status: 302, headers: { location: "https://10.0.0.8/secret" } });
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: toPrivate })).toEqual({
      ok: false,
      reason: "private_address",
    });

    const toHttp: Transport = async () => answer({ status: 301, headers: { location: "http://news.example.com/feed" } });
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: toHttp })).toEqual({
      ok: false,
      reason: "not_https",
    });

    // A redirect to a public name that resolves to a private address.
    const resolver: Resolver = async (host) =>
      host === "inside.example.com" ? [{ address: "172.16.4.4", family: 4 }] : [{ address: "93.184.216.34", family: 4 }];
    const toInside: Transport = async () => answer({ status: 307, headers: { location: "https://inside.example.com/feed" } });
    expect(await fetchOutside("https://news.example.com/feed", { resolver, transport: toInside })).toEqual({
      ok: false,
      reason: "private_address",
    });

    let hops = 0;
    const loop: Transport = async (request) => {
      hops += 1;
      return answer({ status: 302, headers: { location: `https://news.example.com/hop-${hops}?from=${request.url.pathname}` } });
    };
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: loop })).toEqual({
      ok: false,
      reason: "too_many_redirects",
    });
    expect(hops).toBe(4);

    const moved: Transport = async (request) =>
      request.url.pathname === "/old" ? answer({ status: 301, headers: { location: "/new" } }) : answer();
    expect(await fetchOutside("https://news.example.com/old", { resolver: publicResolver, transport: moved })).toMatchObject({
      ok: true,
      finalUrl: "https://news.example.com/new",
    });
  });

  it("stops at the size limit, at the time limit and on an error page", async () => {
    const big: Transport = async (request) => answer({ body: Buffer.alloc(request.maxBytes), tooLarge: true });
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: big, maxBytes: 1000 })).toEqual({
      ok: false,
      reason: "too_large",
    });

    const slow: Transport = () => new Promise(() => undefined);
    const started = Date.now();
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: slow, timeoutMs: 60 })).toEqual({
      ok: false,
      reason: "timeout",
    });
    expect(Date.now() - started).toBeLessThan(2000);

    const slowName: Resolver = () => new Promise(() => undefined);
    expect(await fetchOutside("https://news.example.com/feed", { resolver: slowName, timeoutMs: 60 })).toEqual({ ok: false, reason: "timeout" });

    const missing: Transport = async () => answer({ status: 404 });
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: missing })).toEqual({
      ok: false,
      reason: "bad_status",
    });

    const broken: Transport = async () => {
      throw new Error("socket hang up");
    };
    expect(await fetchOutside("https://news.example.com/feed", { resolver: publicResolver, transport: broken })).toEqual({
      ok: false,
      reason: "failed",
    });

    const unknown: Resolver = async () => {
      throw new Error("ENOTFOUND");
    };
    expect(await fetchOutside("https://nowhere.example.com/feed", { resolver: unknown })).toEqual({ ok: false, reason: "not_found" });
  });

  it("can be held to a short list of hosts", async () => {
    const transport: Transport = async () => answer();
    const options = { resolver: publicResolver, transport, allowHosts: ["i.ytimg.com"] };
    expect((await fetchOutside("https://i.ytimg.com/vi/x/hqdefault.jpg", options)).ok).toBe(true);
    expect(await fetchOutside("https://elsewhere.example.com/x.jpg", options)).toEqual({ ok: false, reason: "private_address" });
  });
});

describe("the member videos one visit shows", () => {
  const pool = ["a", "b", "c", "d", "e", "f", "g", "h"];
  /** "Random" numbers a test can read: the same list, over and over. */
  const from = (...values: number[]) => {
    let next = 0;
    return () => values[next++ % values.length];
  };

  it("keeps the order of the Videos list when there is nothing to pick", () => {
    expect(dealVideos([], 3)).toEqual([]);
    expect(dealVideos(["a", "b"], 3)).toEqual(["a", "b"]);
    expect(dealVideos(["a", "b", "c"], 3)).toEqual(["a", "b", "c"]);
    expect(dealVideos(["a", "b"], 6)).toEqual(["a", "b"]);
    expect(dealVideos(pool.slice(0, 6), 6)).toEqual(pool.slice(0, 6));
  });

  it("always shows full rows: three, or six once there are six to show", () => {
    expect(dealVideos(pool, 3, from(0))).toHaveLength(3);
    expect(dealVideos(pool, 6, from(0))).toHaveLength(6);
    // Six asked for with four or five to show: one row of three.
    expect(dealVideos(pool.slice(0, 5), 6, from(0))).toHaveLength(3);
    expect(dealVideos(pool.slice(0, 4), 6, from(0))).toHaveLength(3);
  });

  it("picks where the random source points, and never the same video twice", () => {
    expect(dealVideos(pool, 3, from(0))).toEqual(["a", "b", "c"]);
    expect(dealVideos(pool, 3, from(0.999))).toEqual(["h", "a", "b"]);
    expect(dealVideos(pool, 6, from(0.5, 0.25))).toEqual(["e", "c", "f", "a", "g", "b"]);
    // A source that strays outside 0 to 1 still deals videos from the list.
    for (const stray of [1, 7, -3, Number.NaN]) {
      const dealt = dealVideos(pool, 6, () => stray);
      expect(new Set(dealt).size).toBe(6);
      expect(dealt.every((video) => pool.includes(video))).toBe(true);
    }
    // The list the chair keeps is left as it was.
    expect(pool).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  it("gives every video its turn over many visits", () => {
    const seen = new Set<string>();
    for (let visit = 0; visit < 300; visit += 1) {
      const dealt = dealVideos(pool, 3);
      expect(new Set(dealt).size).toBe(3);
      for (const video of dealt) seen.add(video);
    }
    expect([...seen].sort()).toEqual(pool);
  });
});

describe("front page settings", () => {
  it("starts a new chair site with the general Vistage videos, no hero video, no feed and the default logo", () => {
    const settings = defaultSettings();
    expect(settings.template).toBe("classic");
    expect(settings.chairsMode).toBe("single");
    expect(settings.videos.map((v) => v.placement)).toEqual(["platform", "testimonials", "testimonials", "testimonials", "meeting"]);
    expect(settings.videos.some((v) => v.placement === "hero")).toBe(false);
    expect(settings.feeds).toEqual([]);
    expect(settings.logo).toEqual({ show: true, src: "/brand/cag-logo.png", background: "none" });
    expect(settings.sections.map((s) => s.id)).toEqual([...SECTION_IDS]);
    expect(settings.sections.every((s) => s.on)).toBe(true);
    expect(settings.articles).toEqual({ columns: 3, count: 6 });
    // Member testimonials starts with one row of three.
    expect(settings.testimonials).toEqual({ count: 3 });
  });

  it("starts the first site as drawn: the six videos by place, the newsletter feed, two columns, the footer", () => {
    const settings = firstSiteSettings();
    expect(settings.template).toBe("classic");
    expect(settings.videos.map((v) => [v.videoId, v.placement])).toEqual([
      ["-aHPCXLaE-c", "hero"],
      ["Meps5POt3Fk", "platform"],
      ["CtKW6apsGS4", "testimonials"],
      ["_s6LU4f7iCo", "testimonials"],
      ["qnm40Eai5AA", "testimonials"],
      ["wVnd0OF2FMM", "meeting"],
    ]);
    expect(settings.feeds.map((f) => f.url)).toEqual(["https://ceo-advisory-group.com/newsletter"]);
    expect(settings.articles).toEqual({ columns: 2, count: 6 });
    expect(settings.banner.image).toBe("/front-page/promo-banner.jpg");
    expect(settings.footer.businessLine).toBe("an Agility Engineers, LLC Brand");
    expect(settings.footer.address).toBe("11877 Douglas Rd, Suite 102, #328, Alpharetta, GA 30005");
  });

  it("reads an old or damaged document without failing, filling in what is missing", () => {
    expect(readSettings(null)).toMatchObject({ template: "classic", videos: [] });
    expect(readSettings({ template: "nonsense" }).template).toBe("classic");
    // A document from before Member testimonials had a number shows three, as it always did.
    expect(readSettings({ template: "modern" }).testimonials).toEqual({ count: 3 });
    expect(readSettings({ testimonials: { count: 6 } }).testimonials).toEqual({ count: 6 });
    // A number that is not three or six is no document of ours.
    expect(readSettings({ template: "modern", testimonials: { count: 4 } })).toMatchObject({ template: "classic", testimonials: { count: 3 } });
    const partial = readSettings({ template: "midnight", sections: [{ id: "articles", on: false }, { id: "articles", on: true }] });
    expect(partial.template).toBe("midnight");
    // Each section once: the stored one first, the rest added in the drawn order.
    expect(partial.sections.map((s) => s.id)).toEqual(["articles", ...SECTION_IDS.filter((id) => id !== "articles")]);
    expect(partial.sections[0].on).toBe(false);
  });

  it("refuses a picture or video that is not one of ours", () => {
    const bad = readSettings({ logo: { src: "https://evil.example/logo.png" } });
    expect(bad.logo.src).toBe("/brand/cag-logo.png");
    const script = readSettings({ banner: { image: "javascript:alert(1)" } });
    expect(script.banner.image).toBe("/front-page/promo-banner.jpg");
  });

  it("knows when two documents give the same page", () => {
    const a = defaultSettings();
    const b = JSON.parse(JSON.stringify(a));
    expect(sameSettings(a, b)).toBe(true);
    expect(sameSettings(a, { ...b, template: "modern" })).toBe(false);
  });
});

describe("what a template is given to draw", () => {
  const chair = (name: string, extra: Partial<PublicChair> = {}): PublicChair => ({
    name,
    title: "Vistage Chair",
    phone: "(404) 555-0100",
    email: "",
    bio: "A bio.",
    linkedinUrl: "",
    vistageUrl: "",
    bookingUrl: "",
    photoUrl: null,
    ...extra,
  });
  const article = { title: "A post", link: "https://n.example.com/a", excerpt: "", image: null, date: "2026-10-01" };
  const base = { siteName: "Alpha CEO Group", links: PUBLIC_LINKS, now: new Date("2026-12-11T12:00:00Z") };

  it("draws the sections that are on, in the chair's order, and only when there is something to show", () => {
    const settings = firstSiteSettings();
    const full = buildView({ ...base, settings, chairs: [chair("Ann Lee")], articles: [article] });
    // One chair: no co-chairs section.
    expect(full.sections).toEqual(["vistage", "platform", "testimonials", "banner", "meeting", "articles", "closing"]);
    expect(full.year).toBe(2026);
    expect(full.videos.hero?.videoId).toBe("-aHPCXLaE-c");
    expect(full.videos.testimonials).toHaveLength(3);

    const noArticles = buildView({ ...base, settings, chairs: [chair("Ann Lee")], articles: [] });
    expect(noArticles.sections).not.toContain("articles");

    const reordered = buildView({
      ...base,
      settings: {
        ...settings,
        sections: [
          { id: "articles", on: true },
          { id: "meeting", on: true },
          { id: "vistage", on: false },
          { id: "cochairs", on: true },
          { id: "platform", on: true },
          { id: "testimonials", on: true },
          { id: "banner", on: true },
          { id: "closing", on: true },
        ],
        banner: { image: "", link: "" },
        videos: settings.videos.filter((v) => v.placement !== "testimonials"),
      },
      chairs: [chair("Ann Lee")],
      articles: [article],
    });
    // No banner picture, no testimonial videos, Vistage bar off.
    expect(reordered.sections).toEqual(["articles", "meeting", "platform", "closing"]);
  });

  it("deals three or six member videos from the Testimonials videos, and keeps a landing page's video off the front page", () => {
    const more = (n: number, placement: Placement = "testimonials"): Video => ({
      id: `00000000-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`,
      provider: "youtube",
      videoId: `more${n}`.padEnd(11, "x"),
      title: `Member story ${n}`,
      channel: "",
      thumbnail: "",
      placement,
    });
    const start = defaultSettings();
    // Eight Testimonials videos and one kept for landing pages.
    const settings = { ...start, videos: [...start.videos, more(1), more(2), more(3), more(4), more(5), more(9, "landing")] };
    const testimonials = settings.videos.filter((video) => video.placement === "testimonials").map((video) => video.videoId);
    expect(testimonials).toHaveLength(8);
    const draw = (count: 3 | 6, random: () => number, videos = settings.videos) =>
      buildView({ ...base, settings: { ...settings, videos, testimonials: { count } }, chairs: [], articles: [], random }).videos;

    expect(draw(3, () => 0).testimonials.map((video) => video.videoId)).toEqual(testimonials.slice(0, 3));
    expect(draw(3, () => 0.999).testimonials.map((video) => video.videoId)).toEqual([testimonials[7], testimonials[0], testimonials[1]]);
    const six = draw(6, () => 0.5).testimonials.map((video) => video.videoId);
    expect(new Set(six).size).toBe(6);
    expect(six.every((videoId) => testimonials.includes(videoId))).toBe(true);
    // Six asked for, five to show: one full row.
    expect(draw(6, () => 0, settings.videos.filter((video) => !["more4xxxxxx", "more5xxxxxx", "more3xxxxxx"].includes(video.videoId))).testimonials).toHaveLength(3);
    // With no number given, each visit is dealt afresh, from the Testimonials videos only.
    const visit = buildView({ ...base, settings, chairs: [], articles: [] }).videos;
    expect(visit.testimonials).toHaveLength(3);
    expect(visit.testimonials.every((video) => video.placement === "testimonials")).toBe(true);
    // The other places keep their one video.
    expect(visit.platform?.videoId).toBe("Meps5POt3Fk");
    expect(visit.meeting?.videoId).toBe("wVnd0OF2FMM");
    expect(visit.hero).toBeNull();
  });

  it("shows two chairs only when the site is set to co-chairs, has two, and the feature is on", () => {
    const co = { ...defaultSettings(), chairsMode: "co" as const };
    const two = [chair("Ann Lee"), chair("Ben Ray")];
    expect(buildView({ ...base, settings: co, chairs: two, articles: [] })).toMatchObject({ co: true, chairs: [{ name: "Ann Lee" }, { name: "Ben Ray" }] });
    expect(buildView({ ...base, settings: co, chairs: two, articles: [] }).sections).toContain("cochairs");

    const one = buildView({ ...base, settings: co, chairs: [chair("Ann Lee")], articles: [] });
    expect(one.co).toBe(false);
    expect(one.sections).not.toContain("cochairs");

    const featureOff = buildView({ ...base, settings: co, chairs: two, articles: [], coChairsOn: false });
    expect(featureOff.co).toBe(false);
    expect(featureOff.chairs).toHaveLength(1);

    const single = buildView({ ...base, settings: defaultSettings(), chairs: two, articles: [] });
    expect(single.chairs.map((c) => c.name)).toEqual(["Ann Lee"]);
  });

  it("uses a banner link only when it is a web link", () => {
    const settings = { ...defaultSettings(), banner: { image: "/front-page/promo-banner.jpg", link: "javascript:alert(1)" } };
    expect(buildView({ ...base, settings, chairs: [], articles: [] }).banner.link).toBe("");
  });
});
