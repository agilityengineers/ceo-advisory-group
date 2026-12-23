import { suggestPageName } from "@/features/chair-page/rules";
import { publicPageName } from "@/features/addresses/rules";
import { VISITOR_NAME } from "@/features/dashboard-landing/invitation";
import { US_STATES } from "@/features/leads/rules";

/**
 * A free chair's page lives on the main domain, at an address made from
 * where their group meets, what kind of group it is and their name:
 *
 *   <main domain>/of/ga/alpharetta/chief-executive/jane-doe
 *
 * The state comes first, as area pages are usually written, and the
 * chair's name always comes last, so two chairs in one city and group
 * type never share an address. The same name twice in the same place gets
 * a number.
 */

/** Every such address starts here. Shorter addresses under it are area pages. */
export const FREE_PREFIX = "/of";
/** The request form's own address, under the page's. */
export const FREE_FORM = "interview";

export type FreePageFacts = {
  /** The chair's name as their page prints it. */
  name: string;
  city: string;
  /** As the chair typed it: "GA" or "Georgia". */
  state: string;
  programId: string | null;
  /** The program's short name, used when the platform has no visitor's name for it. */
  programShort: string | null;
  customType: string | null;
};

const part = (text: string) => publicPageName(text).slice(0, 40).replace(/-+$/g, "");

/** "ga" for "GA", "Georgia" or " georgia ". Anything else as an address word. */
export function stateSegment(state: string): string {
  const typed = state.trim().toLowerCase();
  const found = US_STATES.find(([code, name]) => code.toLowerCase() === typed || name.toLowerCase() === typed);
  return found ? found[0].toLowerCase() : part(state);
}

/** The kind of group in words a visitor would use, never Vistage's own name for it. */
export function typeSegment(facts: Pick<FreePageFacts, "programId" | "programShort" | "customType">): string {
  const named = facts.programId
    ? (VISITOR_NAME[facts.programId] ?? (facts.programShort ?? "").replace(/\bvistage\b/gi, " "))
    : (facts.customType ?? "");
  return part(named) || "ceo-group";
}

/** The address for these facts, without the prefix, or null while something it needs is missing. */
export function freePathFor(facts: FreePageFacts): string | null {
  const state = stateSegment(facts.state);
  const city = part(facts.city);
  const name = suggestPageName(facts.name).slice(0, 60).replace(/-+$/g, "");
  if (!state || !city || !name || name === FREE_FORM) return null;
  return [state, city, typeSegment(facts), name].join("/");
}

/** The same address for the second, third... chair of that name in that place. */
export function numbered(path: string, count: number): string {
  return count <= 1 ? path : `${path}-${count}`;
}

/** What is still missing before a page can have its address, in words for the chair. */
export function missingForAddress(facts: Pick<FreePageFacts, "name" | "city" | "state"> | null): string | null {
  if (!facts || !facts.name.trim()) return "Add your first and last name on Profile & integrations.";
  if (!facts.city.trim() || !stateSegment(facts.state)) return "Add a group with its city and state under Groups you chair, below.";
  return null;
}

/**
 * Reads an address a visitor asked for. Four words under the prefix are a
 * chair's page, and a fifth, "interview", is its request form. Anything
 * else is not a chair's page.
 */
export function readFreePath(pathname: string): { path: string; form: boolean } | null {
  if (!pathname.startsWith(`${FREE_PREFIX}/`)) return null;
  const words = pathname.slice(FREE_PREFIX.length + 1).replace(/\/+$/, "").split("/");
  const form = words.length === 5 && words[4] === FREE_FORM;
  if (words.length !== 4 && !form) return null;
  const page = words.slice(0, 4);
  if (page.some((word) => !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(word))) return null;
  return { path: page.join("/"), form };
}

export function freePagePath(path: string): string {
  return `${FREE_PREFIX}/${path}`;
}
