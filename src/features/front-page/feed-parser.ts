/**
 * Reading an RSS or Atom feed.
 *
 * A feed is somebody else's text. Nothing in it is trusted: every field is
 * reduced to plain words (markup removed), links must be web links, and
 * pictures must be https. The page then prints the words as text.
 *
 * Written by hand rather than with an XML library on purpose: it never
 * expands entities a feed defines for itself, so a feed cannot make it
 * balloon, and it only looks for the handful of fields the page shows.
 */

export type FeedArticle = {
  title: string;
  link: string;
  excerpt: string;
  image: string | null;
  /** YYYY-MM-DD, or null when the feed did not say. */
  date: string | null;
};

export type ParsedFeed = { title: string; items: FeedArticle[] };

const MAX_ITEMS = 30;
const TITLE_MAX = 200;
const EXCERPT_MAX = 400;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  copy: "©",
  reg: "®",
  trade: "™",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      // Control characters and anything outside Unicode are dropped.
      if (!Number.isFinite(code) || code < 32 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return "";
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? whole;
  });
}

function unwrapCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

/** Plain words from a field that may hold markup, escaped or not. */
export function plainText(raw: string, max: number): string {
  let text = unwrapCdata(raw);
  // Feeds often escape their markup, sometimes twice, so decode and strip, then do it again.
  for (let pass = 0; pass < 2; pass += 1) {
    text = decodeEntities(text)
      .replace(/<(script|style|iframe|object|svg|noscript)\b[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ");
  }
  // Whatever angle brackets are left are not markup, and are not kept.
  text = text.replace(/[<>]/g, " ");
  // Control characters, and the invisible ones that can reorder or hide text, become spaces.
  text = text.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

function webLink(raw: string | null | undefined, httpsOnly: boolean): string | null {
  if (!raw) return null;
  const text = decodeEntities(unwrapCdata(raw)).trim();
  if (!text || text.length > 1000) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && (httpsOnly || url.protocol !== "http:")) return null;
  if (url.username || url.password) return null;
  return url.toString();
}

/** The text between a tag's opening and closing, first match. */
function inner(block: string, tag: string): string | null {
  const name = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}\\s*>`, "i").exec(block);
  return found ? found[1] : null;
}

function attribute(tag: string, name: string): string | null {
  const found = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(tag);
  return found ? (found[1] ?? found[2] ?? null) : null;
}

function openingTags(block: string, tag: string): string[] {
  const name = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return block.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) ?? [];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * The day a post was published, as the feed wrote it. The day is read
 * from the text itself, so a post dated the 4th stays the 4th whatever
 * time zone the server is in.
 */
export function feedDate(raw: string | null): string | null {
  if (!raw) return null;
  const text = plainText(raw, 80);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) return valid(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  const rfc = /(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})/.exec(text);
  if (rfc) {
    const month = MONTHS.indexOf(rfc[2].toLowerCase());
    if (month >= 0) return valid(Number(rfc[3]), month + 1, Number(rfc[1]));
  }
  const us = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(text);
  if (us) {
    const month = MONTHS.indexOf(us[1].toLowerCase());
    if (month >= 0) return valid(Number(us[3]), month + 1, Number(us[2]));
  }
  return null;
}

function valid(year: number, month: number, day: number): string | null {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function pictureFrom(block: string, body: string): string | null {
  for (const tag of openingTags(block, "media:thumbnail")) {
    const link = webLink(attribute(tag, "url"), true);
    if (link) return link;
  }
  for (const tag of [...openingTags(block, "media:content"), ...openingTags(block, "enclosure")]) {
    const type = (attribute(tag, "type") ?? "").toLowerCase();
    const medium = (attribute(tag, "medium") ?? "").toLowerCase();
    const url = attribute(tag, "url");
    const looksLikePicture = type.startsWith("image/") || medium === "image" || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url ?? "");
    if (!looksLikePicture) continue;
    const link = webLink(url, true);
    if (link) return link;
  }
  // Otherwise the first picture inside the post itself.
  const html = decodeEntities(unwrapCdata(body));
  const img = /<img\b[^>]*>/i.exec(html);
  if (img) return webLink(attribute(img[0], "src"), true);
  return null;
}

function atomLink(block: string): string | null {
  const tags = openingTags(block, "link");
  const alternate = tags.find((tag) => (attribute(tag, "rel") ?? "alternate").toLowerCase() === "alternate") ?? tags[0];
  return alternate ? attribute(alternate, "href") : null;
}

export function parseFeed(xml: string): ParsedFeed | null {
  if (typeof xml !== "string" || xml.length === 0) return null;
  // A feed that defines its own entities is refused rather than expanded.
  if (/<!ENTITY/i.test(xml)) return null;

  const isAtom = /<feed\b[^>]*>/i.test(xml) && /<entry\b/i.test(xml);
  const isRss = /<(rss|rdf:RDF)\b/i.test(xml) || /<channel\b/i.test(xml);
  if (!isAtom && !isRss) return null;

  const blocks: string[] = isAtom
    ? (xml.match(/<entry\b[\s\S]*?<\/entry\s*>/gi) ?? [])
    : (xml.match(/<item\b[\s\S]*?<\/item\s*>/gi) ?? []);
  const first = blocks[0];
  const head = first ? xml.slice(0, xml.indexOf(first)) : xml;
  const title = plainText(inner(head, "title") ?? "", 120);

  const items: FeedArticle[] = [];
  for (const block of blocks.slice(0, MAX_ITEMS)) {
    const itemTitle = plainText(inner(block, "title") ?? "", TITLE_MAX);
    const link = webLink(isAtom ? atomLink(block) : (inner(block, "link") ?? atomLink(block)), false);
    if (!itemTitle || !link) continue;
    const summary = inner(block, "description") ?? inner(block, "summary") ?? "";
    const body = inner(block, "content:encoded") ?? inner(block, "content") ?? "";
    items.push({
      title: itemTitle,
      link,
      excerpt: plainText(summary || body, EXCERPT_MAX),
      image: pictureFrom(block, `${summary} ${body}`),
      date: feedDate(inner(block, "pubDate") ?? inner(block, "published") ?? inner(block, "dc:date") ?? inner(block, "updated")),
    });
  }
  return { title, items };
}

/**
 * The feed a web page points to, if it names one. People often paste
 * their blog's address rather than its feed's; a blog usually says where
 * its feed is in a <link rel="alternate"> tag.
 */
export function feedLinkInPage(html: string, pageUrl: string): string | null {
  if (typeof html !== "string" || !/<html\b|<head\b|<!doctype html/i.test(html.slice(0, 2000))) return null;
  for (const tag of openingTags(html.slice(0, 200_000), "link")) {
    const rel = (attribute(tag, "rel") ?? "").toLowerCase();
    const type = (attribute(tag, "type") ?? "").toLowerCase();
    if (!rel.split(/\s+/).includes("alternate") || !/^application\/(rss|atom)\+xml/.test(type)) continue;
    const href = attribute(tag, "href");
    if (!href) continue;
    try {
      const url = new URL(decodeEntities(href).trim(), pageUrl);
      if (url.protocol === "https:") return url.toString();
    } catch {
      // Not an address: keep looking.
    }
  }
  return null;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "November 04.2026": the way the original site prints a post's date. */
export function articleDate(date: string | null): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date ?? "");
  if (!parts) return "";
  return `${MONTH_NAMES[Number(parts[2]) - 1]} ${parts[3]}.${parts[1]}`;
}
