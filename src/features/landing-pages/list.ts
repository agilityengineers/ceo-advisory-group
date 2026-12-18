/**
 * How "Your landing pages" is organized: what a chair can find, show and
 * arrange the list by, and the groups it is then drawn in.
 *
 * The list is the owner's addition to the Landing pages screen and is
 * not in the drawing beyond its table. No server imports here on
 * purpose: the screen and the tests both read it.
 */

/** What the list needs to know about one page. `LandingListItem` in store.ts has all of it. */
export type ListedPage = {
  id: string;
  /** "Manufacturing CEOs · North Atlanta". */
  title: string;
  /** The page name in /for/<slug>. */
  slug: string;
  /** "Chief Executive · $5M to $20M". */
  audience: string;
  status: "draft" | "published";
  /** Published, with a draft that says something else. */
  hasChanges: boolean;
  visits: number;
  interviewClicks: number;
  /** As the chair typed it: "Manufacturing". */
  industry: string;
  /** The area as the page names it: "North Atlanta". */
  area: string;
  /** The group type's short name: "Chief Executive". */
  groupType: string;
  /** Where the group type sits in the platform's order. */
  groupOrder: number;
};

/* ------------------------------------------------------------------ show */

export const SHOWS = ["all", "published", "draft", "changes"] as const;
export type Show = (typeof SHOWS)[number];
export const SHOW_LABEL: Record<Show, string> = {
  all: "Every page",
  published: "Published",
  draft: "Drafts",
  changes: "Changes not published",
};

export type PageCounts = Record<Show, number>;

export function countPages(pages: readonly ListedPage[]): PageCounts {
  const counts: PageCounts = { all: pages.length, published: 0, draft: 0, changes: 0 };
  for (const page of pages) {
    counts[page.status] += 1;
    if (page.hasChanges) counts.changes += 1;
  }
  return counts;
}

function shows(page: ListedPage, show: Show): boolean {
  if (show === "changes") return page.hasChanges;
  return show === "all" || page.status === show;
}

/* ------------------------------------------------------------------ arrange by */

/**
 * The first three put the list under headings, one for each of the three
 * things a page is made for. The last three keep it as one list.
 */
export const ARRANGES = ["group", "industry", "area", "newest", "visits", "clicks"] as const;
export type Arrange = (typeof ARRANGES)[number];
export const ARRANGE_LABEL: Record<Arrange, string> = {
  group: "Group type",
  industry: "Industry",
  area: "Local area",
  newest: "Newest first",
  visits: "Most visits",
  clicks: "Most interview clicks",
};

/** One heading and the pages under it. `label` is empty when the list is one list. */
export type PageGroup<T extends ListedPage> = { key: string; label: string; pages: T[] };

const tidy = (value: string) => value.trim().replace(/\s+/g, " ");
const fold = (value: string) => tidy(value).toLowerCase();
const byText = (a: string, b: string) => a.localeCompare(b, "en", { sensitivity: "base", numeric: true });
const capital = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

/** Every word typed is somewhere in what a page is called, who it is for or where it lives. */
function matches(page: ListedPage, words: string[]): boolean {
  if (words.length === 0) return true;
  const text = fold([page.title, page.industry, page.area, page.groupType, page.audience, page.slug].join(" "));
  return words.every((word) => text.includes(word));
}

const byTitle = (a: ListedPage, b: ListedPage) => byText(a.title, b.title) || byText(a.slug, b.slug);

/** Pages visitors can open come first, busiest first; a draft has no counts to show, so it comes after. */
function byCount(count: (page: ListedPage) => number, then: (page: ListedPage) => number) {
  return (a: ListedPage, b: ListedPage) => {
    const live = Number(b.status === "published") - Number(a.status === "published");
    if (live !== 0) return live;
    if (a.status === "published") return count(b) - count(a) || then(b) - then(a) || byTitle(a, b);
    return byTitle(a, b);
  };
}

/** The same heading whatever the capitals or spaces it was typed with. A page with nothing to go under shares "rest". */
const headingKey = (label: string) => (fold(label) ? `h:${fold(label)}` : "rest");

/** Pages under headings, with the pages that have nothing to go under last. */
function underHeadings<T extends ListedPage>(
  pages: T[],
  heading: (page: T) => string,
  order: (a: PageGroup<T>, b: PageGroup<T>) => number,
  within: (a: T, b: T) => number,
): PageGroup<T>[] {
  const groups = new Map<string, PageGroup<T>>();
  for (const page of pages) {
    const label = tidy(heading(page));
    const key = headingKey(label);
    const group = groups.get(key);
    if (group) group.pages.push(page);
    else groups.set(key, { key, label: capital(label) || "Other pages", pages: [page] });
  }
  const sorted = [...groups.values()].sort((a, b) => Number(a.key === "rest") - Number(b.key === "rest") || order(a, b));
  for (const group of sorted) group.pages.sort(within);
  return sorted;
}

/**
 * The list as the screen draws it: only the pages the chair asked to
 * see, in the order asked for. `pages` arrives newest first, which is
 * what "Newest first" keeps. A group with nothing in it is left out, so
 * an empty answer means nothing matched.
 */
export function arrangePages<T extends ListedPage>(pages: readonly T[], options: { find?: string; show?: Show; arrange?: Arrange }): PageGroup<T>[] {
  const words = fold(options.find ?? "").split(" ").filter(Boolean);
  const show = options.show ?? "all";
  const wanted = pages.filter((page) => shows(page, show) && matches(page, words));
  if (wanted.length === 0) return [];

  const byLabel = (a: PageGroup<T>, b: PageGroup<T>) => byText(a.label, b.label);
  switch (options.arrange ?? "group") {
    case "group": {
      const order = new Map(wanted.map((page) => [headingKey(page.groupType), page.groupOrder]));
      return underHeadings(wanted, (page) => page.groupType, (a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0) || byLabel(a, b), byTitle);
    }
    case "industry":
      return underHeadings(wanted, (page) => page.industry, byLabel, (a, b) => byText(a.area, b.area) || a.groupOrder - b.groupOrder || byTitle(a, b));
    case "area":
      return underHeadings(wanted, (page) => page.area, byLabel, (a, b) => byText(a.industry, b.industry) || a.groupOrder - b.groupOrder || byTitle(a, b));
    case "visits":
      return [{ key: "all", label: "", pages: [...wanted].sort(byCount((page) => page.visits, (page) => page.interviewClicks)) }];
    case "clicks":
      return [{ key: "all", label: "", pages: [...wanted].sort(byCount((page) => page.interviewClicks, (page) => page.visits)) }];
    case "newest":
      return [{ key: "all", label: "", pages: wanted }];
  }
}

/* ------------------------------------------------------------------ wording */

/** "1 page" or "7 pages". */
export function pagesText(count: number): string {
  return count === 1 ? "1 page" : `${count} pages`;
}

/**
 * The line above the list: how many pages there are and how many of
 * them visitors can open, or how many of them are showing.
 */
export function summaryText(counts: PageCounts, shown: number): string {
  if (counts.all === 0) return "";
  if (shown < counts.all) return `Showing ${shown} of ${pagesText(counts.all)}.`;
  if (counts.all === 1) return counts.published === 1 ? "1 page, published." : "1 page, a draft.";
  if (counts.draft === 0) return `${counts.all} pages, all published.`;
  if (counts.published === 0) return `${counts.all} pages, all drafts.`;
  return `${counts.all} pages: ${counts.published} published, ${counts.draft} ${counts.draft === 1 ? "draft" : "drafts"}.`;
}
