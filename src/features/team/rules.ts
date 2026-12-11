import {
  ASSISTANT_DEFAULT,
  CAPABILITY_SCREEN,
  capabilitiesFor,
  type Capability,
} from "@/server/auth/permissions";
import type { SiteRole } from "@/server/db/schema";

/**
 * Who may do what on Team & access. These are the owner's rules, in one
 * place, used both to decide which controls a row shows and to refuse on
 * the server:
 *
 *   - Only the super admin removes a chair or co-chair, or makes a
 *     co-chair an assistant.
 *   - Chairs remove assistants, and so may an assistant who has been
 *     given this screen.
 *   - Nobody removes themselves.
 *   - Only a chair, a co-chair or the super admin invites a co-chair or
 *     changes what an assistant may use.
 */

export type TeamActor = {
  isSuperAdmin: boolean;
  /** A chair, a co-chair, or the super admin. */
  isChair: boolean;
  /** The actor's own membership row, if they have one on this site. */
  memberId: string | null;
};

export type TeamTarget = {
  kind: "member" | "invitation";
  id: string;
  role: SiteRole;
};

/** The roles this screen lists. Trusted Advisors have their own screen. */
export const TEAM_ROLES: readonly SiteRole[] = ["chair", "co_chair", "assistant"];

function isSelf(actor: TeamActor, target: TeamTarget): boolean {
  return target.kind === "member" && target.id === actor.memberId;
}

export function canRemove(actor: TeamActor, target: TeamTarget): boolean {
  if (isSelf(actor, target)) return false;
  if (target.role === "assistant") return true;
  if (target.kind === "invitation" && target.role === "co_chair") return actor.isChair;
  // A chair or co-chair, or the invitation that makes someone the site's chair.
  return actor.isSuperAdmin;
}

export function canInvite(actor: TeamActor, role: SiteRole, coChairsOn: boolean): boolean {
  if (role === "assistant") return true;
  if (role === "co_chair") return actor.isChair && coChairsOn;
  return false;
}

/** The roles a person's row may be changed to. Empty means the role is shown as plain text. */
export function roleChoices(actor: TeamActor, target: TeamTarget, coChairsOn: boolean): SiteRole[] {
  if (isSelf(actor, target) || target.role === "chair" || !actor.isChair) return [];
  if (target.role === "co_chair") {
    // Someone who has not signed in yet is not a co-chair yet.
    return target.kind === "invitation" || actor.isSuperAdmin ? ["co_chair", "assistant"] : [];
  }
  return coChairsOn ? ["co_chair", "assistant"] : [];
}

export function canChangeAccess(actor: TeamActor, target: TeamTarget): boolean {
  return actor.isChair && target.role === "assistant" && !isSelf(actor, target);
}

/** The "Can manage" column. */
export function describeAccess(role: SiteRole, grants: readonly string[] | null): string {
  if (role === "chair") return "Everything";
  if (role === "co_chair") return "Everything, the same as the chair";
  const held = capabilitiesFor(role, grants);
  const isDefault = held.length === ASSISTANT_DEFAULT.length && ASSISTANT_DEFAULT.every((c) => held.includes(c));
  if (isDefault) return "Group meeting pages and guest requests";
  if (held.length === 0) return "Nothing yet";
  const names = held.map((c: Capability) => CAPABILITY_SCREEN[c] ?? c);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
