import { z } from "zod";
import { line, uuid } from "@/features/leads/rules";

/**
 * A site's groups: the rules that need no database.
 *
 * A group has two names. Its internal name is Vistage's own name or
 * number for it ("TA 01533"): private, shown only on the dashboard and
 * the super admin's screens. Its public name ("Alpharetta Trusted
 * Advisors") is what visitors read. Until the chair gives one, public
 * pages use the generic wording made here, from the group's type.
 */

export const LINK_TARGETS = ["meeting", "advisors"] as const;
export type LinkTarget = (typeof LINK_TARGETS)[number];

export const MAX_GROUPS = 12;
export const GROUP_NAME_MAX = 120;

/** "Trusted Advisor" gives "our Trusted Advisor group". A type the chair typed is used as written. */
export function genericGroupName(type: string): string {
  const kind = type.trim();
  if (!kind) return "our group";
  return /\bgroup$/i.test(kind) ? `our ${kind}` : `our ${kind} group`;
}

/** "Trusted Advisor" gives "Trusted Advisor group", for a heading. */
export function genericGroupTitle(type: string): string {
  const kind = type.trim();
  if (!kind) return "Our group";
  return /\bgroup$/i.test(kind) ? kind : `${kind} group`;
}

/** What visitors read for a group: its public name, or the generic wording until it has one. */
export function groupPublicName(group: { publicName: string; type: string }): string {
  return group.publicName.trim() || genericGroupName(group.type);
}

/** The same, starting a sentence: "Our Trusted Advisor group". */
export function groupPublicNameStart(group: { publicName: string; type: string }): string {
  const name = groupPublicName(group);
  return group.publicName.trim() ? name : name.charAt(0).toUpperCase() + name.slice(1);
}

/** How the dashboard names a group: its internal name, else its public name, else its type. */
export function groupDashboardName(group: { internalName: string; publicName: string; type: string }): string {
  return group.internalName.trim() || group.publicName.trim() || `${group.type.trim() || "Unnamed"} group`;
}

/* ------------------------------------------------------------------ keeping internal names private */

const normalise = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Whether an internal name is the kind that must never be printed: one
 * that carries a Vistage group number. A name of words only ("Alpharetta
 * CEOs") is often what the chair would call the group in public too, so
 * it is not refused.
 */
export function isPrivateIdentifier(internalName: string): boolean {
  return /\d{3,}/.test(internalName);
}

/**
 * The first private internal name that `text` mentions, or null. A name
 * matches as whole words ("TA 01533"), written together ("TA01533"), or
 * by its group number alone ("01533").
 */
export function mentionedInternalName(text: string, internalNames: string[]): string | null {
  const words = ` ${normalise(text)} `;
  if (words.trim() === "") return null;
  const compact = words.replace(/ /g, "");
  for (const name of internalNames) {
    if (!isPrivateIdentifier(name)) continue;
    const said = normalise(name);
    if (!said) continue;
    if (words.includes(` ${said} `) || compact.includes(said.replace(/ /g, ""))) return name.trim();
    for (const number of said.match(/\d{3,}/g) ?? []) {
      if (words.includes(` ${number} `)) return name.trim();
    }
  }
  return null;
}

/** The plain message for wording that names a group by its internal name. */
export function internalNameProblem(name: string): string {
  return `This names a group by its Vistage name or number (${name}), which is private. Use the group's public name instead.`;
}

/**
 * Checks several fields of public wording at once. Returns the problems
 * by field name, empty when every field is fine.
 */
export function internalNameProblems(fields: Record<string, string>, internalNames: string[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [field, value] of Object.entries(fields)) {
    const found = mentionedInternalName(value, internalNames);
    if (found) errors[field] = internalNameProblem(found);
  }
  return errors;
}

/* ------------------------------------------------------------------ what the screens send */


export const groupSchema = z.object({
  /** Set for a group that is already stored. */
  id: uuid.optional(),
  /** Private: Vistage's name or number for the group. */
  internalName: line(GROUP_NAME_MAX).default(""),
  /** What visitors read. Empty means the generic wording. */
  publicName: line(GROUP_NAME_MAX).default(""),
  city: line(80).default(""),
  state: line(40).default(""),
  /** One of the Vistage programs, or null for a type the chair typed. */
  programId: z.union([z.string().regex(/^[a-z0-9_]{1,20}$/), z.null()]),
  customType: line(60),
  description: line(300),
  linksTo: z.enum(LINK_TARGETS),
  /**
   * "Led by": the chairs and co-chairs who lead the group, by membership
   * id. Left out (Get started asks no such question): every chair for a
   * new group, the ticks it has for a stored one.
   */
  chairIds: z.array(uuid).max(10).optional(),
});
export type GroupInput = z.infer<typeof groupSchema>;
