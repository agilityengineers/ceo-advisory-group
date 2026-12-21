import { genericGroupTitle, groupPublicName, groupPublicNameStart, type LinkTarget } from "./rules";

/**
 * A group as a visitor may see it. It has no internal name: the only way
 * a group reaches a public page, a public action's answer or an email to
 * someone outside the team is through `toPublicGroup`.
 */
export type PublicGroup = {
  id: string;
  /** The public name, or the generic wording ("our Trusted Advisor group"). */
  name: string;
  /** The same, starting a sentence ("Our Trusted Advisor group"). */
  nameStart: string;
  /** True when the chair gave a public name. */
  named: boolean;
  /** For a heading: the public name, or "Chief Executive group" until there is one. */
  title: string;
  type: string;
  programId: string | null;
  city: string;
  state: string;
  description: string;
  linksTo: LinkTarget;
  /** The chairs who lead it, by membership id, in the site's order. */
  chairMemberIds: string[];
};

export function toPublicGroup(group: {
  id: string;
  publicName: string;
  type: string;
  programId: string | null;
  city: string;
  state: string;
  description: string;
  linksTo: LinkTarget;
  chairMemberIds: string[];
}): PublicGroup {
  return {
    id: group.id,
    name: groupPublicName(group),
    nameStart: groupPublicNameStart(group),
    named: group.publicName.trim() !== "",
    title: group.publicName.trim() || genericGroupTitle(group.type),
    type: group.type,
    programId: group.programId,
    city: group.city,
    state: group.state,
    description: group.description,
    linksTo: group.linksTo,
    chairMemberIds: [...group.chairMemberIds],
  };
}

/** "Alpharetta, GA" for a group, or empty. */
export function groupPlace(group: Pick<PublicGroup, "city" | "state">): string {
  return [group.city.trim(), group.state.trim()].filter(Boolean).join(", ");
}

/**
 * The chairs a page that belongs to a group names: the group's chairs,
 * in the site's order. With no group, or a group none of whose chairs
 * has signed in yet, the page names every chair it was given.
 */
export function groupChairsOf<T extends { memberId?: string }>(chairs: T[], group: Pick<PublicGroup, "chairMemberIds"> | null | undefined): T[] {
  if (!group) return chairs;
  const leading = chairs.filter((chair) => chair.memberId !== undefined && group.chairMemberIds.includes(chair.memberId));
  return leading.length > 0 ? leading : chairs;
}
