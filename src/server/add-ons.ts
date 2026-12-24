import "server-only";
import { and, asc, eq, inArray, min, or } from "drizzle-orm";
import { STARTING_ADD_ONS } from "@/features/add-ons/catalogue.data";
import { addOnShown, linkHost, type AddOnCard } from "@/features/add-ons/rules";
import { outreachStage } from "@/features/admin/outreach/rules";
import { platformDb, schema } from "@/server/db/client";
import { publicFilePath } from "@/server/files";

/**
 * The narrow door a chair's Add-ons page uses into the platform's add-on
 * list and Chair outreach. Feature code may not open the platform's
 * database itself, so these functions answer exactly what the page needs
 * and nothing more: no other chair's name or address ever leaves here.
 */

/** Adds the add-ons the platform starts with, once. An edit by the super admin is never undone. */
export async function ensureStartingAddOns() {
  const db = platformDb();
  for (const addOn of STARTING_ADD_ONS) {
    await db
      .insert(schema.addOns)
      .values({
        seedKey: addOn.seedKey,
        name: addOn.name,
        description: addOn.description,
        link: addOn.link,
        picturePath: addOn.picturePath,
        promoted: addOn.promoted,
        audience: "joined",
        sort: addOn.sort,
      })
      .onConflictDoNothing({ target: schema.addOns.seedKey });
  }
}

/**
 * When each address first held a chair or co-chair membership. A
 * membership exists only once the person has signed in and claimed their
 * invitation, so this is when they joined.
 */
export async function memberSinceByEmail(emails: string[]): Promise<Map<string, Date>> {
  const found = new Map<string, Date>();
  if (emails.length === 0) return found;
  const rows = await platformDb()
    .select({ email: schema.users.email, since: min(schema.siteMembers.createdAt) })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .where(
      and(
        inArray(schema.users.email, emails),
        eq(schema.siteMembers.status, "active"),
        inArray(schema.siteMembers.role, ["chair", "co_chair"]),
      ),
    )
    .groupBy(schema.users.email);
  for (const row of rows) if (row.since) found.set(row.email, row.since);
  return found;
}

type ChairRow = typeof schema.outreachChairs.$inferSelect;

/** A chair's stage, from their row and when they first held a membership. */
export function stageOfChair(chair: ChairRow, memberSince: Date | null) {
  return outreachStage({
    override: chair.stageOverride,
    overrideAt: chair.stageOverrideAt,
    joinedAt: chair.joinedAt,
    memberSince,
    feedbackAt: chair.feedbackAt,
  });
}

/**
 * True when one of the site's chairs or co-chairs is at the Gave feedback
 * stage of Chair outreach: matched by email address, or by the site they
 * made through their join link. Worked out each time it is asked.
 */
export async function siteGaveFeedback(siteId: string): Promise<boolean> {
  const db = platformDb();
  const members = await db
    .select({ email: schema.users.email })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .where(
      and(
        eq(schema.siteMembers.siteId, siteId),
        eq(schema.siteMembers.status, "active"),
        inArray(schema.siteMembers.role, ["chair", "co_chair"]),
      ),
    );
  const emails = members.map((m) => m.email);
  const chairs = await db
    .select()
    .from(schema.outreachChairs)
    .where(
      emails.length > 0
        ? or(inArray(schema.outreachChairs.email, emails), eq(schema.outreachChairs.joinedSiteId, siteId))
        : eq(schema.outreachChairs.joinedSiteId, siteId),
    );
  if (chairs.length === 0) return false;
  const since = await memberSinceByEmail(chairs.map((c) => c.email));
  return chairs.some((chair) => stageOfChair(chair, since.get(chair.email) ?? null) === "feedback");
}

type AddOnRow = typeof schema.addOns.$inferSelect;

/** Where an add-on's logo and picture are served from. */
async function imageUrls(rows: AddOnRow[]): Promise<Map<string, string>> {
  const ids = rows.flatMap((row) => [row.logoFileId, row.pictureFileId]).filter((id): id is string => Boolean(id));
  const urls = new Map<string, string>();
  if (ids.length === 0) return urls;
  const found = await platformDb()
    .select({ id: schema.files.id, filename: schema.files.filename, visibility: schema.files.visibility })
    .from(schema.files)
    .where(inArray(schema.files.id, ids));
  for (const file of found) if (file.visibility === "public") urls.set(file.id, publicFilePath(file));
  return urls;
}

/** Every add-on in the super admin's order. */
export async function listAddOnRows(): Promise<AddOnRow[]> {
  return platformDb().select().from(schema.addOns).orderBy(asc(schema.addOns.sort), asc(schema.addOns.createdAt));
}

/** The add-ons as cards, with their images. */
export async function addOnCards(rows: AddOnRow[]): Promise<AddOnCard[]> {
  const urls = await imageUrls(rows);
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    link: row.link,
    host: linkHost(row.link),
    logoUrl: row.logoFileId ? (urls.get(row.logoFileId) ?? null) : null,
    pictureUrl: row.pictureFileId ? (urls.get(row.pictureFileId) ?? null) : row.picturePath,
  }));
}

/** What one site's Add-ons page lists: the add-ons switched on whose audience includes the site. */
export async function addOnsForSite(siteId: string, has: readonly string[] = []): Promise<AddOnCard[]> {
  // `has` is the add-ons this site already has (src/server/billing.ts): those are always listed,
  // even one that is hidden from chairs or kept for chairs who gave feedback.
  const all = await listAddOnRows();
  const rows = all.filter((row) => row.promoted || has.includes(row.id));
  if (rows.length === 0) return [];
  const needsFeedback = rows.some((row) => row.audience === "feedback");
  const gaveFeedback = needsFeedback ? await siteGaveFeedback(siteId) : false;
  return addOnCards(rows.filter((row) => has.includes(row.id) || addOnShown(row, gaveFeedback)));
}

/** One add-on, only if the site's Add-ons page lists it. */
export async function findShownAddOn(siteId: string, addOnId: string): Promise<AddOnCard | null> {
  return (await addOnsForSite(siteId)).find((card) => card.id === addOnId) ?? null;
}

/**
 * Records "Ask about this" for one add-on, from one site, on one day.
 * False when the site has already asked about it that day.
 */
export async function recordAddOnAsk(input: { addOnId: string; siteId: string; userId: string; day: string }): Promise<boolean> {
  const inserted = await platformDb()
    .insert(schema.addOnAsks)
    .values({ addOnId: input.addOnId, askingSiteId: input.siteId, askedByUserId: input.userId, askedOn: input.day })
    .onConflictDoNothing()
    .returning({ id: schema.addOnAsks.id });
  return inserted.length > 0;
}

/** Takes back an ask whose email could not be sent, so the chair can try again today. */
export async function forgetAddOnAsk(input: { addOnId: string; siteId: string; day: string }) {
  await platformDb()
    .delete(schema.addOnAsks)
    .where(
      and(
        eq(schema.addOnAsks.addOnId, input.addOnId),
        eq(schema.addOnAsks.askingSiteId, input.siteId),
        eq(schema.addOnAsks.askedOn, input.day),
      ),
    );
}
