import "server-only";
import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { toPublicGroup, type PublicGroup } from "./public";
import { groupDashboardName, internalNameProblems, mentionedInternalName, internalNameProblem, type GroupInput, type LinkTarget } from "./rules";

/**
 * A site's groups, through the site's own door.
 *
 * A group belongs to the site and is led by the chairs ticked on it
 * (`group_chairs`). Everything that names a group's chairs or sends a
 * group's requests asks here. The internal name is in these records for
 * the dashboard; public pages take a `PublicGroup` (`public.ts`), which
 * leaves it out.
 */

export type GroupVerification = {
  status: "none" | "requested" | "verified";
  requestedAt: Date | null;
  verifiedAt: Date | null;
};

export type GroupRecord = {
  id: string;
  /** Private: Vistage's name or number. Dashboard and super admin only. */
  internalName: string;
  publicName: string;
  city: string;
  state: string;
  programId: string | null;
  customType: string;
  /** The type as shown: the program's short name, or what the chair typed. */
  type: string;
  description: string;
  linksTo: LinkTarget;
  sort: number;
  /** "Led by", by membership id, in the site's order of chairs. */
  chairMemberIds: string[];
  verification: GroupVerification | null;
};

export class GroupError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "GroupError";
    this.errors = errors;
  }
}

const CHAIR_ROLES = ["chair", "co_chair"] as const;

/** The site's active chairs and co-chairs, in the site's order: chairs first, then by when they joined. */
export async function siteChairMembers(tx: SiteTx): Promise<{ memberId: string; role: "chair" | "co_chair" }[]> {
  const rows = await tx
    .select({ memberId: schema.siteMembers.id, role: schema.siteMembers.role })
    .from(schema.siteMembers)
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, [...CHAIR_ROLES])))
    .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt));
  return rows.map((row) => ({ memberId: row.memberId, role: row.role === "co_chair" ? "co_chair" : "chair" }));
}

/** Every group of the site, in the site's order. */
export async function siteGroups(tx: SiteTx, options: { ids?: string[] } = {}): Promise<GroupRecord[]> {
  if (options.ids && options.ids.length === 0) return [];
  const rows = await tx
    .select({ group: schema.groups, short: schema.programs.short, verification: schema.groupVerifications })
    .from(schema.groups)
    .leftJoin(schema.programs, eq(schema.programs.id, schema.groups.programId))
    .leftJoin(schema.groupVerifications, eq(schema.groupVerifications.groupId, schema.groups.id))
    .where(options.ids ? inArray(schema.groups.id, options.ids) : undefined)
    .orderBy(asc(schema.groups.sort), asc(schema.groups.createdAt));
  if (rows.length === 0) return [];
  const [links, chairs] = await Promise.all([
    tx
      .select({ groupId: schema.groupChairs.groupId, memberId: schema.groupChairs.memberId })
      .from(schema.groupChairs)
      .where(inArray(schema.groupChairs.groupId, rows.map((row) => row.group.id))),
    siteChairMembers(tx),
  ]);
  const place = new Map(chairs.map((chair, index) => [chair.memberId, index]));
  return rows.map(({ group, short, verification }) => ({
    id: group.id,
    internalName: group.internalName,
    publicName: group.publicName,
    city: group.city,
    state: group.state,
    programId: group.programId,
    customType: group.customType ?? "",
    type: short ?? group.customType ?? "",
    description: group.description ?? "",
    linksTo: group.linksTo,
    sort: group.sort,
    // Only chairs who still lead on the site, in the site's order.
    chairMemberIds: links
      .filter((link) => link.groupId === group.id && place.has(link.memberId))
      .map((link) => link.memberId)
      .sort((a, b) => place.get(a)! - place.get(b)!),
    verification: verification ? { status: verification.status, requestedAt: verification.requestedAt, verifiedAt: verification.verifiedAt } : null,
  }));
}

/**
 * The group a page about a program belongs to: the group of the meeting
 * it promotes when it has one, else the site's first group of that program.
 */
export async function loadPublicGroupFor(siteId: string, input: { programId: string; groupId?: string | null }): Promise<PublicGroup | null> {
  return siteDb(siteId, async (tx) => {
    const group = (await siteGroup(tx, input.groupId)) ?? firstGroupOf(await siteGroups(tx), input.programId);
    return group ? toPublicGroup(group) : null;
  });
}

/** One group of the site, or null when there is no such group here. */
export async function siteGroup(tx: SiteTx, id: string | null | undefined): Promise<GroupRecord | null> {
  if (!id) return null;
  return (await siteGroups(tx, { ids: [id] }))[0] ?? null;
}

export async function loadSiteGroups(siteId: string): Promise<GroupRecord[]> {
  return siteDb(siteId, (tx) => siteGroups(tx));
}

/** The site's first group of one program, for a page that has not chosen one. */
export function firstGroupOf(groups: GroupRecord[], programId: string | null | undefined): GroupRecord | null {
  return groups.find((group) => group.programId === programId) ?? null;
}

/** The groups one chair leads, in that chair's own order. */
export async function chairGroups(tx: SiteTx, memberId: string): Promise<GroupRecord[]> {
  const mine = await tx
    .select({ groupId: schema.groupChairs.groupId, sort: schema.groupChairs.sort })
    .from(schema.groupChairs)
    .where(eq(schema.groupChairs.memberId, memberId));
  const order = new Map(mine.map((row) => [row.groupId, row.sort]));
  const groups = await siteGroups(tx, { ids: mine.map((row) => row.groupId) });
  return groups.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) || a.sort - b.sort);
}

/** Every internal name the site has given its groups: what public wording must not print. */
export async function siteInternalNames(tx: SiteTx): Promise<string[]> {
  const rows = await tx.select({ name: schema.groups.internalName }).from(schema.groups);
  return rows.map((row) => row.name).filter((name) => name.trim() !== "");
}

/**
 * Public wording that names a group by its internal name, by field: the
 * caller refuses the save with its own screen's message. Empty when every
 * field is fine.
 */
export async function internalNameErrors(tx: SiteTx, fields: Record<string, string>): Promise<Record<string, string>> {
  return internalNameProblems(fields, await siteInternalNames(tx));
}

/* ------------------------------------------------------------------ one chair's list, as the Chair page screen saves it */

/** The chairs a group is sent with, or, when the screen sent none, the ones it has (every chair for a new group). */
function chairIdsOf(group: GroupInput, stored: Map<string, string[]>, chairs: { memberId: string }[]): string[] {
  if (group.chairIds) return group.chairIds;
  const had = group.id ? stored.get(group.id) : undefined;
  return had ?? chairs.map((chair) => chair.memberId);
}

/** A group needs a type, a chair, and public wording that keeps the internal names private. Problems are named by row. */
async function groupProblems(
  tx: SiteTx,
  groups: GroupInput[],
  options: { coChairsOn: boolean },
): Promise<Record<string, string>> {
  const errors: Record<string, string> = {};
  const programIds = [...new Set(groups.flatMap((group) => (group.programId ? [group.programId] : [])))];
  const programs = programIds.length
    ? await tx
        .select({ id: schema.programs.id })
        .from(schema.programs)
        .where(and(inArray(schema.programs.id, programIds), eq(schema.programs.hasProgram, true)))
    : [];
  const known = new Set(programs.map((program) => program.id));
  const chairs = await siteChairMembers(tx);
  const allowed = new Set(chairs.filter((chair) => options.coChairsOn || chair.role === "chair").map((chair) => chair.memberId));

  // The names being saved count as well as the ones already stored.
  const stored = await tx.select({ id: schema.groups.id, name: schema.groups.internalName }).from(schema.groups);
  const sending = new Set(groups.flatMap((group) => (group.id ? [group.id] : [])));
  const names = [...stored.filter((row) => !sending.has(row.id)).map((row) => row.name), ...groups.map((group) => group.internalName)].filter(Boolean);

  const storedChairs = new Map((await siteGroups(tx)).map((group) => [group.id, group.chairMemberIds]));
  groups.forEach((group, index) => {
    const leaders = chairIdsOf(group, storedChairs, chairs);
    const label = groupDashboardName({ internalName: group.internalName, publicName: group.publicName, type: group.customType || "this" });
    if (group.programId ? !known.has(group.programId) : !group.customType) {
      errors[`groups.${index}`] = `Choose a type for ${label}.`;
    } else if (!leaders.some((id) => allowed.has(id))) {
      errors[`groups.${index}`] = `Tick at least one chair who leads ${label}.`;
    } else {
      const found = mentionedInternalName(`${group.publicName}\n${group.description}`, names);
      if (found) errors[`groups.${index}`] = internalNameProblem(found);
    }
  });
  return errors;
}

/**
 * Saves the list of groups one chair sees, and the groups' own fields:
 * a group is the site's, so a change here is a change for every chair
 * who leads it. A group the chair took off their list is left to the
 * chairs who still lead it, and removed once nobody does. Returns the
 * chair's list as stored.
 */
export async function saveGroupsOfChair(
  tx: SiteTx,
  input: { siteId: string; memberId: string; groups: GroupInput[]; coChairsOn: boolean },
): Promise<GroupRecord[]> {
  const { siteId, memberId, groups } = input;
  const errors = await groupProblems(tx, groups, { coChairsOn: input.coChairsOn });
  if (Object.keys(errors).length > 0) throw new GroupError("Nothing was saved yet. Check the groups marked below.", errors);

  const chairs = await siteChairMembers(tx);
  const allowed = new Set(chairs.filter((chair) => input.coChairsOn || chair.role === "chair").map((chair) => chair.memberId));
  const before = await chairGroups(tx, memberId);
  const known = new Map((await siteGroups(tx)).map((group) => [group.id, group]));
  const storedChairs = new Map([...known.values()].map((group) => [group.id, group.chairMemberIds]));
  const now = new Date();
  const kept: string[] = [];

  for (const [sort, group] of groups.entries()) {
    const fields = {
      internalName: group.internalName,
      publicName: group.publicName,
      city: group.city,
      state: group.state,
      programId: group.programId,
      customType: group.programId ? null : group.customType,
      description: group.description || null,
      linksTo: group.linksTo,
      updatedAt: now,
    };
    // A group of another site matches nothing behind this door, and is made anew.
    let id = group.id && known.has(group.id) ? group.id : null;
    if (id) {
      await tx.update(schema.groups).set(fields).where(eq(schema.groups.id, id));
    } else {
      const made = await tx
        .insert(schema.groups)
        .values({ siteId, ...fields, sort: known.size + sort })
        .returning({ id: schema.groups.id });
      id = made[0].id;
    }
    kept.push(id);

    // "Led by": the ticks as sent, for chairs who may lead. A co-chair
    // ticked while Co-chairs is off keeps their place until it is back on.
    const ticked = chairIdsOf(group, storedChairs, chairs).filter((chairId) => allowed.has(chairId));
    const keepHidden = (known.get(id)?.chairMemberIds ?? []).filter((chairId) => !allowed.has(chairId));
    const leaders = [...new Set([...ticked, ...keepHidden])];
    await tx
      .delete(schema.groupChairs)
      .where(and(eq(schema.groupChairs.groupId, id), leaders.length ? notInArray(schema.groupChairs.memberId, leaders) : undefined));
    for (const leader of leaders) {
      const row = { siteId, groupId: id, memberId: leader, sort: leader === memberId ? sort : known.size + sort };
      // Only this chair's own place in their list changes: another chair keeps their order.
      if (leader === memberId) {
        await tx
          .insert(schema.groupChairs)
          .values(row)
          .onConflictDoUpdate({ target: [schema.groupChairs.groupId, schema.groupChairs.memberId], set: { sort } });
      } else {
        await tx.insert(schema.groupChairs).values(row).onConflictDoNothing();
      }
    }
  }

  // Groups taken off this chair's list: this chair no longer leads them.
  const dropped = before.filter((group) => !kept.includes(group.id)).map((group) => group.id);
  if (dropped.length > 0) {
    await tx.delete(schema.groupChairs).where(and(eq(schema.groupChairs.memberId, memberId), inArray(schema.groupChairs.groupId, dropped)));
  }
  await removeLeaderless(tx, [...dropped, ...kept]);
  return chairGroups(tx, memberId);
}

/** A group nobody leads any more is removed, with its verification. Its meeting pages keep their type. */
async function removeLeaderless(tx: SiteTx, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const led = await tx
    .selectDistinct({ groupId: schema.groupChairs.groupId })
    .from(schema.groupChairs)
    .where(inArray(schema.groupChairs.groupId, ids));
  const stillLed = new Set(led.map((row) => row.groupId));
  const gone = ids.filter((id) => !stillLed.has(id));
  if (gone.length > 0) await tx.delete(schema.groups).where(inArray(schema.groups.id, gone));
}
