import "server-only";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { siteDoor } from "@/features/events/door";
import { hasEnded, readDoc as readEventDoc } from "@/features/events/rules";
import { readDoc as readMeetingDoc } from "@/features/meetings/rules";
import { isPast } from "@/features/meetings/store";
import { recordAudit } from "@/server/audit";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { recipientOffers, type OfferAnswer, type OfferChair, type OfferPage, type RecipientOffer } from "./rules";

/**
 * The question a Group meeting pages or Events screen asks when a chair or
 * co-chair took their role after one of the site's upcoming pages was
 * made: should the page send them its requests too?
 *
 * Nothing is changed by itself. What visitors see changes only when a
 * chair answers "add": then the person is added to the page's list in the
 * published copy and in the draft, so the form names them and the next
 * Publish keeps them. "Leave as is" changes no page. Either answer is
 * kept, so the question is asked once per person and page.
 */

export type OfferKind = "meeting" | "event";

export class OfferError extends Error {}

type Site = { id: string; timeZone: string };

/** The site's chairs and co-chairs, with when they took their role and the programs of the groups they lead. */
async function chairsOf(tx: SiteTx): Promise<OfferChair[]> {
  const rows = await tx
    .select({
      memberId: schema.siteMembers.id,
      role: schema.siteMembers.role,
      roleSince: schema.siteMembers.roleSince,
      email: schema.users.email,
      userFirst: schema.users.firstName,
      userLast: schema.users.lastName,
      profileFirst: schema.chairProfiles.firstName,
      profileLast: schema.chairProfiles.lastName,
    })
    .from(schema.siteMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
    .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
    .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])));
  // The groups each chair leads: a group is the site's, and its chairs are the ones ticked on it.
  const groups = await tx
    .select({ memberId: schema.groupChairs.memberId, programId: schema.groups.programId })
    .from(schema.groupChairs)
    .innerJoin(schema.groups, eq(schema.groups.id, schema.groupChairs.groupId));
  return rows.map((row) => ({
    memberId: row.memberId,
    name:
      [row.profileFirst, row.profileLast].filter(Boolean).join(" ").trim() ||
      [row.userFirst, row.userLast].filter(Boolean).join(" ").trim() ||
      row.email,
    role: row.role === "co_chair" ? "co_chair" : "chair",
    roleSince: row.roleSince,
    programIds: groups.flatMap((group) => (group.memberId === row.memberId && group.programId ? [group.programId] : [])),
  }));
}

async function meetingPages(tx: SiteTx, site: Site, now: Date): Promise<OfferPage[]> {
  const rows = await tx
    .select({ page: schema.meetingPages, hasProgram: schema.programs.hasProgram })
    .from(schema.meetingPages)
    .innerJoin(schema.programs, eq(schema.programs.id, schema.meetingPages.programId))
    .where(eq(schema.meetingPages.status, "published"));
  return rows.map(({ page, hasProgram }) => {
    const doc = readMeetingDoc(page.published);
    return {
      id: page.id,
      title: doc.headline,
      date: doc.date,
      // A custom event belongs to no group.
      programId: hasProgram ? doc.programId : null,
      createdAt: page.createdAt,
      upcoming: Boolean(doc.date) && !isPast(doc.date, site.timeZone, now),
      recipients: doc.sendTo,
    };
  });
}

async function eventPages(tx: SiteTx, site: Site, now: Date): Promise<OfferPage[]> {
  const rows = await tx.select().from(schema.events).where(eq(schema.events.status, "published"));
  return rows.map((row) => {
    const doc = readEventDoc(row.published);
    return {
      id: row.id,
      title: doc.name,
      date: doc.startDate,
      programId: null,
      createdAt: row.createdAt,
      upcoming: Boolean(doc.startDate) && !hasEnded(doc, site.timeZone, now),
      recipients: doc.hostMemberIds,
    };
  });
}

async function answersOf(tx: SiteTx, kind: OfferKind): Promise<OfferAnswer[]> {
  const rows = await tx
    .select()
    .from(schema.recipientAnswers)
    .where(isNotNull(kind === "meeting" ? schema.recipientAnswers.meetingPageId : schema.recipientAnswers.eventId));
  return rows.map((row) => ({ memberId: row.memberId, pageId: (kind === "meeting" ? row.meetingPageId : row.eventId) ?? "", answeredAt: row.answeredAt }));
}

/** An event's work goes through the site's own event door; a meeting page's through the site's. */
function inSite<T>(siteId: string, kind: OfferKind, fn: (tx: SiteTx) => Promise<T>): Promise<T> {
  return kind === "event" ? siteDoor(siteId).run(fn) : siteDb(siteId, fn);
}

async function offersIn(tx: SiteTx, site: Site, kind: OfferKind, now: Date): Promise<RecipientOffer[]> {
  const [chairs, pages, answers] = await Promise.all([
    chairsOf(tx),
    kind === "meeting" ? meetingPages(tx, site, now) : eventPages(tx, site, now),
    answersOf(tx, kind),
  ]);
  return recipientOffers({ chairs, pages, answers });
}

/** The questions to ask on the Group meeting pages or Events screen. */
export async function loadRecipientOffers(site: Site, kind: OfferKind, now: Date = new Date()): Promise<RecipientOffer[]> {
  return inSite(site.id, kind, (tx) => offersIn(tx, site, kind, now));
}

const withMember = (list: unknown, memberId: string): string[] => {
  const ids = Array.isArray(list) ? list.filter((id): id is string => typeof id === "string") : [];
  return ids.includes(memberId) ? ids : [...ids, memberId];
};

/**
 * A chair's answer about one person. Only the pages the screen showed and
 * that are still asked about are answered: a page published, removed or
 * answered since is left alone. Returns the titles of the pages answered.
 */
export async function answerRecipientOffer(input: {
  site: Site;
  kind: OfferKind;
  memberId: string;
  pageIds: string[];
  answer: "added" | "left";
  actorUserId: string;
  now?: Date;
}): Promise<{ name: string; pages: string[] }> {
  const { site, kind, memberId, answer, actorUserId } = input;
  const now = input.now ?? new Date();
  return inSite(site.id, kind, async (tx) => {
    const offer = (await offersIn(tx, site, kind, now)).find((candidate) => candidate.memberId === memberId);
    const pages = offer ? offer.pages.filter((page) => input.pageIds.includes(page.id)) : [];
    if (!offer || pages.length === 0) throw new OfferError("These pages were already answered for. Nothing was changed.");

    for (const page of pages) {
      if (answer === "added") {
        const table = kind === "meeting" ? schema.meetingPages : schema.events;
        const field = kind === "meeting" ? "sendTo" : "hostMemberIds";
        const row = (await tx.select({ draft: table.draft, published: table.published }).from(table).where(eq(table.id, page.id)).limit(1).for("update"))[0];
        if (!row?.published) continue;
        await tx
          .update(table)
          .set({
            draft: { ...row.draft, [field]: withMember(row.draft[field], memberId) },
            published: { ...row.published, [field]: withMember(row.published[field], memberId) },
            updatedAt: now,
          })
          .where(eq(table.id, page.id));
      }
      await tx
        .insert(schema.recipientAnswers)
        .values({
          siteId: site.id,
          memberId,
          meetingPageId: kind === "meeting" ? page.id : null,
          eventId: kind === "event" ? page.id : null,
          answer,
          answeredByUserId: actorUserId,
          answeredAt: now,
        })
        .onConflictDoUpdate({
          target: kind === "meeting" ? [schema.recipientAnswers.meetingPageId, schema.recipientAnswers.memberId] : [schema.recipientAnswers.eventId, schema.recipientAnswers.memberId],
          set: { answer, answeredByUserId: actorUserId, answeredAt: now },
        });
      await recordAudit(
        {
          siteId: site.id,
          actorUserId,
          action: `${kind}.recipient_${answer === "added" ? "added" : "left_out"}`,
          targetType: kind === "meeting" ? "meeting_page" : "event",
          targetId: page.id,
          metadata: { memberId },
        },
        tx,
      );
    }
    return { name: offer.name, pages: pages.map((page) => page.title) };
  });
}
