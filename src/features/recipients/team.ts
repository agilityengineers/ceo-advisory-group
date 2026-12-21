import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { loadBoardTeam } from "@/features/leads/store";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import type { RecipientChoice } from "./rules";

/**
 * Who on a site's team can get a page's requests: the chairs and
 * co-chairs, and the assistants who can use Guests & leads, where the
 * email's link leads. An assistant who cannot open the board is not
 * offered, and is not sent anything if they lose the screen later.
 */

/** The people a page's "Send requests to" offers, chairs first. */
export async function recipientChoices(tx: SiteTx, siteId: string): Promise<RecipientChoice[]> {
  const team = await loadBoardTeam(tx, siteId);
  return team.flatMap((member): RecipientChoice[] => {
    if (member.role === "assistant" && !member.canUseBoard) return [];
    if (member.role !== "chair" && member.role !== "co_chair" && member.role !== "assistant") return [];
    // A new page ticks every chair, and the assistants who get the board's new-person email.
    return [{ memberId: member.memberId, name: member.name, role: member.role, startsTicked: member.role !== "assistant" || member.notify }];
  });
}

export async function loadRecipientChoices(siteId: string): Promise<RecipientChoice[]> {
  return siteDb(siteId, (tx) => recipientChoices(tx, siteId));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The ids "Send requests to" may hold today. */
export async function recipientIds(tx: SiteTx, siteId: string): Promise<Set<string>> {
  return new Set((await recipientChoices(tx, siteId)).map((choice) => choice.memberId));
}

/**
 * The names a page's form gives: the chairs and co-chairs on its list who
 * are still on the team, chair first, as the site lists them. Never an
 * assistant: assistants do not appear on the site.
 */
export async function namedRecipients(tx: SiteTx, list: string[]): Promise<string[]> {
  const ids = list.filter((id) => UUID.test(id));
  if (ids.length === 0) return [];
  const rows = await tx
    .select({
      role: schema.siteMembers.role,
      userFirst: schema.users.firstName,
      userLast: schema.users.lastName,
      profileFirst: schema.chairProfiles.firstName,
      profileLast: schema.chairProfiles.lastName,
    })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"]), inArray(schema.siteMembers.id, ids)))
    .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt));
  return rows.flatMap((row) => {
    const name = [row.profileFirst, row.profileLast].filter(Boolean).join(" ").trim() || [row.userFirst, row.userLast].filter(Boolean).join(" ").trim();
    return name ? [name] : [];
  });
}
