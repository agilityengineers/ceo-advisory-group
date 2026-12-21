/**
 * The industry list: one list for the whole platform, kept by the super
 * admin on All chair sites. Group meeting forms ("Industries you serve"),
 * landing pages and Trusted Advisor profiles all offer it.
 *
 * What a person chose is kept as the words they chose, so renaming or
 * removing an industry later never changes anybody's answers.
 *
 * No server imports here on purpose: the screens, the public pages and
 * the tests all read it.
 */

/** The list a new platform starts with. The super admin can change it. */
export const STARTING_INDUSTRIES = [
  "Agriculture",
  "Construction",
  "Distribution and wholesale",
  "Education",
  "Energy and utilities",
  "Financial services",
  "Government and public sector",
  "Healthcare",
  "Hospitality and food service",
  "Manufacturing",
  "Media and entertainment",
  "Nonprofit",
  "Professional services",
  "Real estate",
  "Retail and consumer goods",
  "Technology and software",
  "Transportation and logistics",
] as const;

export const MAX_INDUSTRIES = 60;
export const INDUSTRY_MAX = 60;

/** The most industries one answer may hold, the "Other" one included. */
export const MAX_CHOSEN_INDUSTRIES = 20;

/** An industry as typed: one line, no commas (they separate a list when it is printed). */
export function cleanIndustry(value: string): string {
  return value.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, INDUSTRY_MAX);
}

/** The list as the super admin typed it, one per line: no repeats, no empty lines. */
export function industriesFrom(typed: string | readonly string[], max = MAX_INDUSTRIES): string[] {
  const items = typeof typed === "string" ? typed.split(/\r?\n/) : typed;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const name = cleanIndustry(String(item));
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= max) break;
  }
  return out;
}

/** Reads a stored list of chosen industries, whatever was stored. */
export function readIndustries(value: unknown): string[] {
  return Array.isArray(value) ? industriesFrom(value.filter((item): item is string => typeof item === "string"), MAX_CHOSEN_INDUSTRIES) : [];
}

/** "Manufacturing, Construction and Healthcare". */
export function industriesText(industries: readonly string[]): string {
  if (industries.length <= 1) return industries[0] ?? "";
  return `${industries.slice(0, -1).join(", ")} and ${industries[industries.length - 1]}`;
}

/** A short line for a card: "Serves Manufacturing, Construction and 2 more". */
export function servesLine(industries: readonly string[], shown = 2): string {
  if (industries.length === 0) return "";
  if (industries.length <= shown + 1) return `Serves ${industriesText(industries)}`;
  return `Serves ${industries.slice(0, shown).join(", ")} and ${industries.length - shown} more`;
}
