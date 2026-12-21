import { PAGE_NAME_MAX, suggestPageName } from "@/features/chair-page/rules";

/**
 * The rules every page address on a site follows: group meeting pages
 * (/meetings/...), events (/events/...) and landing pages (/for/...).
 *
 *  - A suggested address says what the page is and when: the group's
 *    public name, or the meeting type, then the month and year.
 *  - No address carries an internal Vistage group name or number, such
 *    as "CE 1234": everyone who sees a link can read it.
 *  - Once visitors have seen an address it is the chair's to change, and
 *    the old one keeps working: Publish records it with the page
 *    (`previous_slugs`) and the request proxy answers it with a
 *    permanent redirect (`moved.ts`).
 *
 * No server imports here on purpose: the set-up screens, the stores and
 * the tests all read it.
 */

/** Vistage's own codes for its programs, as they start an internal group name: "CE 1234", "KE-567", "TA4321". */
const PROGRAM_CODES = ["ce", "ceo", "ke", "sb", "ta", "al", "el", "vi"];
/** Words that, followed by a number, name a group internally: "Vistage 1234", "Group 2045". */
const GROUP_WORDS = ["vistage", "group", "grp"];

/** Group numbers run to three digits or more: "CE 10" is more likely a page's own count. */
const NUMBER = /^\d{3,6}$/;
const YEAR = /^(19|20)\d{2}$/;
const CODED = new RegExp(`^(${PROGRAM_CODES.join("|")})\\d{3,6}$`);

/** How many of the words from `index` on make an internal group name: 0 when they do not. */
function internalAt(words: readonly string[], index: number): number {
  const word = words[index];
  const next = words[index + 1] ?? "";
  if (CODED.test(word)) return 1;
  if (PROGRAM_CODES.includes(word) && NUMBER.test(next)) return 2;
  // "Group 2027" is more likely a year than a group number.
  if (GROUP_WORDS.includes(word) && NUMBER.test(next) && !YEAR.test(next)) return 2;
  return 0;
}

/**
 * The internal Vistage group name or number in an address or a name,
 * as it appears there ("ce-4321"), or null when there is none.
 */
export function internalGroupName(text: string): string | null {
  const words = suggestPageName(text).split("-").filter(Boolean);
  for (let index = 0; index < words.length; index += 1) {
    const length = internalAt(words, index);
    if (length) return words.slice(index, index + length).join("-");
  }
  return null;
}

/** Text as an address, with any internal Vistage group name or number left out: "Alpharetta CE 4321" becomes "alpharetta". */
export function publicPageName(text: string): string {
  const words = suggestPageName(text).split("-").filter(Boolean);
  const kept: string[] = [];
  for (let index = 0; index < words.length; index += 1) {
    const length = internalAt(words, index);
    if (length) index += length - 1;
    else kept.push(words[index]);
  }
  return kept.join("-");
}

/** What is wrong with an address that names a group internally, in plain words, or null. */
export function internalNameProblem(slug: string): string | null {
  const found = internalGroupName(slug);
  if (!found) return null;
  return `Leave out "${found}". It looks like an internal Vistage group name or number, and everyone who sees the link can read it.`;
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

/** "january 2027" for 2027-01-19, or empty when there is no date. */
export function monthAndYear(date: string): string {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
  if (!match) return "";
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${month} ${match[1]}` : "";
}

/**
 * A suggested address: the name, then the month and year when there is a
 * date, with no internal group name in it. "CEO Peer Group" on 2027-01-19
 * becomes "ceo-peer-group-january-2027". A name that already says its
 * year keeps just the name. Empty when nothing is left.
 */
export function suggestAddress(name: string, date: string): string {
  const base = publicPageName(name);
  if (!base) return "";
  const when = monthAndYear(date);
  const hasYear = base.split("-").some((word) => YEAR.test(word));
  const tail = when && !hasYear ? suggestPageName(when) : "";
  // The month and year always fit, and room is kept for the "-2" a taken name is given.
  const room = PAGE_NAME_MAX - 3 - (tail ? tail.length + 1 : 0);
  return [base.slice(0, room).replace(/-+$/g, ""), tail].filter(Boolean).join("-");
}

/**
 * The address a page now has once it is published at `next`, and the
 * old addresses that lead to it. The address visitors used until now is
 * kept; one the page takes back is no longer an old one.
 */
export function previousAfterPublish(previous: readonly string[], live: string | null, next: string): string[] {
  const kept = previous.filter((slug) => slug !== next);
  if (live && live !== next && !kept.includes(live)) kept.push(live);
  return kept;
}

/** The note under a published page's address while the chair is changing it. */
export function movingNote(input: { address: string; liveSlug: string; folder: string }): string {
  return `Links you have already shared to ${input.address}/${input.folder}/${input.liveSlug} will change when you publish. Visitors who use the old address are sent to the new one.`;
}

/** The three kinds of page with an address of their own, by the folder in their address. */
export const PAGE_FOLDERS = ["meetings", "events", "for"] as const;
export type PageFolder = (typeof PAGE_FOLDERS)[number];

const ASKED = /^\/(meetings|events|for)\/([a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?)\/?$/;

/** The page address a visitor asked for, "/meetings/trusted-advisor", or null for any other path. */
export function pageAddressAsked(pathname: string): { folder: PageFolder; slug: string } | null {
  const match = ASKED.exec(pathname);
  return match ? { folder: match[1] as PageFolder, slug: match[2] } : null;
}
