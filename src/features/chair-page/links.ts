/**
 * Where "About the chair" goes.
 *
 * Every place a site names a chair (the front page today; "Your host" on
 * meeting pages, events, speaker pages, landing pages and the Trusted
 * Advisors page later) asks `chairLink` and nothing else. No server
 * imports here, so templates and tests can use it.
 */

/** The chair's own choice on the Chair page screen, as stored. Null until they have saved one. */
export type ChairPageRef = { mode: "own" | "vistage"; slug: string };

export type ChairLink = {
  href: string;
  /** True for the page on vistage.com: it opens in a new tab, so visitors keep the site open. */
  external: boolean;
};

export type ChairForLink = {
  page?: ChairPageRef | null;
  vistageUrl?: string | null;
};

export function chairPagePath(slug: string): string {
  return `/chair/${slug}`;
}

/**
 * The link for one chair, or null when there is nothing to link to:
 * the Chair page feature is off, the chair has not saved a choice, or
 * they chose the Vistage page and gave no link.
 *
 * `origin` is for pages shown away from the site's own address, such as
 * the front page preview: the chair page only exists on the site itself.
 */
export function chairLink(chair: ChairForLink, options: { chairPageOn: boolean; origin?: string }): ChairLink | null {
  if (!options.chairPageOn || !chair.page) return null;
  if (chair.page.mode === "own") {
    return { href: `${options.origin ?? ""}${chairPagePath(chair.page.slug)}`, external: false };
  }
  const vistage = webLink(chair.vistageUrl);
  return vistage ? { href: vistage, external: true } : null;
}

/** A link is only ever shown if it is a web link. */
export function webLink(raw: string | null | undefined): string {
  if (!raw) return "";
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}
