import "server-only";
import { genericGroupTitle } from "@/features/groups/rules";
import { siteGroups as groupRecords } from "@/features/groups/store";
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { previousAfterPublish } from "@/features/addresses/rules";
import { recordAudit } from "@/server/audit";
import { schema, siteDb, type SiteTx } from "@/server/db/client";
import { publicFilePath, saveUpload, UploadError, type FileRecord } from "@/server/files";
import { recipientChoices } from "@/features/recipients/team";
import { siteDoor, type EventDoor } from "./door";
import {
  DECISIONS,
  draftProblems,
  hasEnded,
  NOBODY_GETS_SIGNUPS,
  placeFor,
  publishProblems,
  readDoc,
  sameDoc,
  seatsLeft,
  shortDates,
  type EventDoc,
  type EventInput,
  type Partner,
  type Photo,
  type Place,
  type Session,
  type SessionSpeaker,
  type SignupDecision,
  type SignupStatus,
} from "./rules";

/**
 * Events: what the Events screen lists, shows and saves, the co-hosts and
 * sign-ups of each event, and what visitors get at /events/<page name>.
 *
 * Save writes the draft; Publish copies it over what visitors see. Work on
 * one event goes through an `EventDoor`: the site's door for the site's
 * own people, and the event's own door for a co-host from another group,
 * so the same code serves both and a co-host's queries can only ever reach
 * that one event.
 */

export class EventError extends Error {
  /** What to mark on the screen, by field name. */
  errors: Record<string, string>;
  constructor(message: string, errors: Record<string, string> = {}) {
    super(message);
    this.name = "EventError";
    this.errors = errors;
  }
}

type Row = typeof schema.events.$inferSelect;
type Site = { id: string; timeZone: string };

const SLUG = /^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/;
const NOT_SAVED = "Nothing was saved yet. Check the fields marked below.";
const NOT_PUBLISHED = "Not published yet. Check the fields marked below.";
const SLUG_TAKEN = "Another event on this site already uses that address. Choose another.";
const SLUG_WAS_TAKEN = "Another event used that address before, and links to it still lead there. Choose another.";
const GONE = "That event is no longer on this site.";
const PARTNERS_OFF = "Partners are not switched on for your site, so they cannot be changed.";

function isUniqueViolation(error: unknown, constraint: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === "object"; depth += 1) {
    const candidate = current as { code?: string; constraint?: string; cause?: unknown };
    if (candidate.code === "23505" && candidate.constraint === constraint) return true;
    current = candidate.cause;
  }
  return false;
}

/* ------------------------------------------------------------------ what the editor offers */

export type ChairChoice = { memberId: string; name: string; role: "chair" | "co_chair" };
/**
 * One of the site's groups, as an event names it: its public name, or
 * "Chief Executive group" until it has one. `internalName` is filled in
 * only for the site's own team, on the editor (never for a co-host or a
 * visitor).
 */
export type GroupChoice = { id: string; name: string; type: string; internalName?: string };
export type SpeakerChoice = { id: string; slug: string; name: string; role: string; photoUrl: string | null; talks: { id: string; title: string; summary: string }[] };

const str = (value: unknown): string => (typeof value === "string" ? value : "");

/** The site's chairs and co-chairs, by name only. */
export async function siteChairs(tx: SiteTx): Promise<ChairChoice[]> {
  const result = await tx.execute(sql`select chair_member_id, chair_role, chair_name from app_event_site_chairs()`);
  return result.rows.map((row) => ({
    memberId: str(row.chair_member_id),
    name: str(row.chair_name),
    role: row.chair_role === "co_chair" ? "co_chair" : "chair",
  }));
}

/** The site's groups, by the name visitors read and type. The function never returns an internal name. */
export async function siteGroups(tx: SiteTx): Promise<GroupChoice[]> {
  const result = await tx.execute(sql`select group_id, group_name, group_type from app_event_site_groups()`);
  return result.rows.map((row) => ({
    id: str(row.group_id),
    name: str(row.group_name).trim() || genericGroupTitle(str(row.group_type)),
    type: str(row.group_type),
  }));
}

/** The site's published speaker pages, with only what visitors can see anyway. */
export async function speakerPages(tx: SiteTx): Promise<SpeakerChoice[]> {
  const result = await tx.execute(sql`select speaker_id, speaker_slug, speaker_page from app_event_speaker_pages()`);
  return result.rows.map((row) => {
    const page = (row.speaker_page && typeof row.speaker_page === "object" ? row.speaker_page : {}) as Record<string, unknown>;
    const photo = page.photo && typeof page.photo === "object" ? str((page.photo as Record<string, unknown>).url) : "";
    const talks = Array.isArray(page.talks) ? page.talks : [];
    return {
      id: str(row.speaker_id),
      slug: str(row.speaker_slug),
      name: str(page.name),
      role: str(page.role),
      photoUrl: photo.startsWith("/files/") ? photo : null,
      talks: talks.flatMap((talk) => {
        if (!talk || typeof talk !== "object") return [];
        const item = talk as Record<string, unknown>;
        return str(item.id) ? [{ id: str(item.id), title: str(item.title), summary: str(item.summary) }] : [];
      }),
    };
  });
}

/** Why another event's use of an address keeps this one from it, or null when it is free. Read through a function a co-host may call too. */
async function slugProblem(tx: SiteTx, slug: string, exceptId: string | null): Promise<string | null> {
  const result = await tx.execute(sql`select app_event_slug_use(${slug}, ${exceptId}::uuid) as use`);
  const use = result.rows[0]?.use;
  return use === "used" ? SLUG_TAKEN : use === "old" ? SLUG_WAS_TAKEN : null;
}

/** An assistant the site's own people can tell about sign-ups. */
export type AssistantChoice = { memberId: string; name: string; startsTicked: boolean };

export type EditorChoices = { chairs: ChairChoice[]; groups: GroupChoice[]; speakers: SpeakerChoice[]; assistants: AssistantChoice[] };

/**
 * The site's assistants who can use Guests & leads. Only through the
 * site's own door: a co-host from another group never sees the site's team.
 */
async function siteAssistants(tx: SiteTx, door: EventDoor): Promise<AssistantChoice[]> {
  if (door.eventId) return [];
  return (await recipientChoices(tx, door.siteId)).flatMap((person) =>
    person.role === "assistant" ? [{ memberId: person.memberId, name: person.name, startsTicked: person.startsTicked }] : [],
  );
}

export async function loadEditorChoices(door: EventDoor): Promise<EditorChoices> {
  return door.run(async (tx) => {
    const groups = await siteGroups(tx);
    // The site's own team may see a group's Vistage name or number beside it; a co-host from another group may not.
    if (door.eventId === null) {
      const internal = new Map((await groupRecords(tx)).map((group) => [group.id, group.internalName]));
      for (const group of groups) group.internalName = internal.get(group.id) ?? "";
    }
    return { chairs: await siteChairs(tx), groups, speakers: await speakerPages(tx), assistants: await siteAssistants(tx, door) };
  });
}

/* ------------------------------------------------------------------ the Events screen */

export type SignupCounts = { confirmed: number; requested: number; waitlist: number };

export type EventListItem = {
  id: string;
  name: string;
  /** "Mar 12, 2026", or "Mar 12 to Mar 13, 2026". */
  dates: string;
  slug: string;
  status: "draft" | "published" | "ended";
  hasChanges: boolean;
  counts: SignupCounts;
  /** The seat limit visitors see, or null for no limit. */
  seats: number | null;
};

async function countsFor(tx: SiteTx, eventIds: string[]): Promise<Map<string, SignupCounts>> {
  const counts = new Map<string, SignupCounts>(eventIds.map((id) => [id, { confirmed: 0, requested: 0, waitlist: 0 }]));
  if (eventIds.length === 0) return counts;
  const rows = await tx
    .select({ eventId: schema.eventSignups.eventId, status: schema.eventSignups.status, n: count() })
    .from(schema.eventSignups)
    .where(and(inArray(schema.eventSignups.eventId, eventIds), inArray(schema.eventSignups.status, ["confirmed", "requested", "waitlist"])))
    .groupBy(schema.eventSignups.eventId, schema.eventSignups.status);
  for (const row of rows) {
    const found = counts.get(row.eventId);
    if (found && (row.status === "confirmed" || row.status === "requested" || row.status === "waitlist")) found[row.status] = Number(row.n);
  }
  return counts;
}

/** The doc visitors see, or the draft for an event never published. */
const shown = (row: Row): EventDoc => readDoc(row.status === "published" ? row.published : row.draft);

export async function listEvents(site: Site, now: Date = new Date()): Promise<EventListItem[]> {
  return siteDb(site.id, async (tx) => {
    const rows = await tx.select().from(schema.events).orderBy(desc(schema.events.createdAt));
    const counts = await countsFor(
      tx,
      rows.map((row) => row.id),
    );
    return rows
      .map((row) => {
        const draft = readDoc(row.draft);
        const live = shown(row);
        const ended = row.status === "published" && hasEnded(live, site.timeZone, now);
        return {
          id: row.id,
          name: draft.name || "Untitled event",
          dates: shortDates(live),
          sort: live.startDate || "9999",
          slug: row.slug,
          status: ended ? "ended" : row.status,
          hasChanges: row.status === "published" && !sameDoc(draft, readDoc(row.published)),
          counts: counts.get(row.id) ?? { confirmed: 0, requested: 0, waitlist: 0 },
          seats: live.signup.limitSeats ? live.signup.seats : null,
        } as EventListItem & { sort: string };
      })
      .sort((a, b) => a.sort.localeCompare(b.sort))
      .map(({ sort, ...item }) => (void sort, item));
  });
}

/* ------------------------------------------------------------------ one event in the editor */

export type CoHostRow = { id: string; email: string; name: string; status: "pending" | "accepted" };

export type EventSetup = {
  id: string;
  status: "draft" | "published";
  draft: EventDoc;
  liveSlug: string;
  hasChanges: boolean;
  /** Chairs from other groups invited to co-host, while invited or co-hosting. */
  coHosts: CoHostRow[];
  counts: SignupCounts;
};

async function coHostsOf(tx: SiteTx, eventId: string): Promise<CoHostRow[]> {
  const rows = await tx
    .select()
    .from(schema.eventHosts)
    .where(and(eq(schema.eventHosts.eventId, eventId), inArray(schema.eventHosts.status, ["pending", "accepted"])))
    .orderBy(asc(schema.eventHosts.createdAt));
  return rows.map((row) => ({ id: row.id, email: row.email, name: row.name || row.email, status: row.status === "accepted" ? "accepted" : "pending" }));
}

export async function loadEventSetup(door: EventDoor, id: string): Promise<EventSetup | null> {
  return door.run(async (tx) => {
    const row = (await tx.select().from(schema.events).where(eq(schema.events.id, id)).limit(1))[0];
    if (!row) return null;
    const draft = readDoc(row.draft);
    return {
      id: row.id,
      status: row.status,
      draft,
      liveSlug: row.slug,
      hasChanges: row.status === "published" && !sameDoc(draft, readDoc(row.published)),
      coHosts: await coHostsOf(tx, row.id),
      counts: (await countsFor(tx, [row.id])).get(row.id) ?? { confirmed: 0, requested: 0, waitlist: 0 },
    };
  });
}

/** Files the event names, checked to be this site's own and of the right kind. */
async function ownPictures(tx: SiteTx, ids: string[]): Promise<Map<string, FileRecord>> {
  const wanted = [...new Set(ids)];
  if (wanted.length === 0) return new Map();
  const rows = await tx.select().from(schema.files).where(inArray(schema.files.id, wanted));
  return new Map(rows.map((row) => [row.id, row]));
}

function pictureOf(files: Map<string, FileRecord>, photo: { fileId: string } | null, purpose: string): Photo | null {
  const file = photo ? files.get(photo.fileId) : undefined;
  return file && file.purpose === purpose && file.visibility === "public" ? { fileId: file.id, url: publicFilePath(file) } : null;
}

/**
 * The checked event as it will be stored: only the site's own chairs,
 * groups, speaker pages and pictures, and a partner speaker only while the
 * partner is listed. Partners cannot change while the feature is off.
 */
async function tidy(tx: SiteTx, door: EventDoor, values: EventInput, before: EventDoc | null, partnersOn: boolean): Promise<EventDoc> {
  const [chairs, groups, speakers] = await Promise.all([siteChairs(tx), siteGroups(tx), speakerPages(tx)]);
  // A co-host cannot see the site's assistants, so the list stays as the site's own people left it.
  const assistantIds = door.eventId ? null : new Set((await siteAssistants(tx, door)).map((person) => person.memberId));
  const chairIds = new Set(chairs.map((chair) => chair.memberId));
  const groupIds = new Set(groups.map((group) => group.id));
  const pages = new Map(speakers.map((speaker) => [speaker.id, speaker]));

  let partners: EventInput["partners"] | Partner[] = values.partners;
  if (!partnersOn) {
    const kept = before?.partners ?? [];
    if (JSON.stringify(readDoc({ partners: values.partners }).partners) !== JSON.stringify(readDoc({ partners: kept }).partners)) {
      throw new EventError(PARTNERS_OFF);
    }
    partners = kept;
  }
  const files = await ownPictures(tx, [
    ...partners.flatMap((partner) => (partner.logo ? [partner.logo.fileId] : [])),
    ...values.recapPhotos.map((photo) => photo.fileId),
  ]);
  const partnerIds = new Set(partners.map((partner) => partner.id));
  const speaker = (chosen: SessionSpeaker): SessionSpeaker => {
    if (chosen.kind === "chair") return chairIds.has(chosen.memberId) ? chosen : { kind: "none" };
    if (chosen.kind === "page") {
      const page = pages.get(chosen.speakerId);
      // A page taken down since keeps the name it had.
      if (page) return { kind: "page", speakerId: page.id, name: page.name };
      const kept = before?.sessions.find((session) => session.speaker.kind === "page" && session.speaker.speakerId === chosen.speakerId);
      return kept ? kept.speaker : { kind: "none" };
    }
    if (chosen.kind === "partner") return partnerIds.has(chosen.partnerId) ? chosen : { kind: "none" };
    return chosen;
  };
  return readDoc({
    ...values,
    audience: { ...values.audience, groupIds: values.audience.groupIds.filter((id) => groupIds.has(id)) },
    sessions: values.sessions.map((session): Session => ({ ...session, speaker: speaker(session.speaker as SessionSpeaker) })),
    partners: partners.map((partner) => ({ ...partner, logo: pictureOf(files, partner.logo, "partner_logo") })),
    hostMemberIds: values.hostMemberIds.filter((id) => chairIds.has(id)),
    alsoSendTo: assistantIds ? values.alsoSendTo.filter((id) => assistantIds.has(id)) : (before?.alsoSendTo ?? []),
    sections: partnersOn ? values.sections : { ...values.sections, partners: before?.sections.partners ?? values.sections.partners },
    recapPhotos: values.recapPhotos.flatMap((photo) => pictureOf(files, photo, "event_photo") ?? []),
  });
}

/** The speaker pages a document's sessions name. */
const pagesIn = (doc: EventDoc): Set<string> =>
  new Set(doc.sessions.flatMap((session) => (session.speaker.kind === "page" ? [session.speaker.speakerId] : [])));

/**
 * Keeps the speakers' "Attached to" in step with the sessions: a speaker
 * page added to a session is attached to the event, and one taken off
 * every session is detached. A speaker attached from the Speakers screen
 * without a session is left alone.
 */
async function syncSpeakers(tx: SiteTx, siteId: string, eventId: string, before: EventDoc | null, after: EventDoc, actorUserId: string) {
  const had = before ? pagesIn(before) : new Set<string>();
  const has = pagesIn(after);
  const added = [...has].filter((id) => !had.has(id));
  const gone = [...had].filter((id) => !has.has(id));
  if (added.length > 0) {
    await tx
      .insert(schema.speakerAttachments)
      .values(added.map((speakerId) => ({ siteId, speakerId, kind: "event" as const, eventId, createdByUserId: actorUserId })))
      .onConflictDoNothing();
  }
  if (gone.length > 0) {
    await tx
      .delete(schema.speakerAttachments)
      .where(and(eq(schema.speakerAttachments.eventId, eventId), inArray(schema.speakerAttachments.speakerId, gone)));
  }
}

/**
 * Saves the draft of an event: a new event when `id` is empty, which only
 * the site's own people can make. What visitors see does not change,
 * except that an event nobody can see yet takes its new address at once.
 */
export async function saveEvent(door: EventDoor, input: { id: string | null; values: EventInput; actorUserId: string; partnersOn: boolean }): Promise<string> {
  const { siteId } = door;
  if (!input.id && door.eventId) throw new EventError("Only the site's own hosts can add an event.");
  try {
    return await door.run(async (tx) => {
      const existing = input.id ? (await tx.select().from(schema.events).where(eq(schema.events.id, input.id)).limit(1).for("update"))[0] : undefined;
      if (input.id && !existing) throw new EventError(GONE);
      const before = existing ? readDoc(existing.draft) : null;
      const doc = await tidy(tx, door, input.values, before, input.partnersOn);
      const errors = draftProblems(doc);
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, input.id);
      if (taken) errors.slug = taken;
      if (Object.keys(errors).length > 0) throw new EventError(NOT_SAVED, errors);

      if (!existing) {
        const [made] = await tx
          .insert(schema.events)
          .values({ siteId, slug: doc.slug, status: "draft", draft: doc, createdByUserId: input.actorUserId })
          .returning({ id: schema.events.id });
        await syncSpeakers(tx, siteId, made.id, null, doc, input.actorUserId);
        await recordAudit({ siteId, actorUserId: input.actorUserId, action: "event.created", targetType: "event", targetId: made.id, metadata: { slug: doc.slug } }, tx);
        return made.id;
      }
      const unseen = existing.status === "draft";
      await tx
        .update(schema.events)
        .set({ draft: doc, updatedAt: new Date(), ...(unseen ? { slug: doc.slug } : {}) })
        .where(eq(schema.events.id, existing.id));
      await syncSpeakers(tx, siteId, existing.id, before, doc, input.actorUserId);
      return existing.id;
    });
  } catch (error) {
    if (isUniqueViolation(error, "events_site_slug_key")) throw new EventError(NOT_SAVED, { slug: SLUG_TAKEN });
    throw error;
  }
}

/**
 * "Publish event": makes the saved draft what visitors see. An event that
 * moves to a new address keeps its old one, which leads to the new one.
 * From now on the address is the chair's: it no longer follows the name
 * or the date.
 */
export async function publishEvent(door: EventDoor, input: { id: string; actorUserId: string }): Promise<{ slug: string }> {
  try {
    return await door.run(async (tx) => {
      const existing = (await tx.select().from(schema.events).where(eq(schema.events.id, input.id)).limit(1).for("update"))[0];
      if (!existing) throw new EventError(GONE);
      const doc = { ...readDoc(existing.draft), slugTyped: true };
      const errors = publishProblems(doc);
      const taken = errors.slug ? null : await slugProblem(tx, doc.slug, input.id);
      if (taken) errors.slug = taken;
      // Somebody on the lists may have left the team since the draft was saved. A co-host's door sees only the chairs.
      if (!errors.hosts) {
        const live = new Set([...(await siteChairs(tx)).map((chair) => chair.memberId), ...(await siteAssistants(tx, door)).map((person) => person.memberId)]);
        const assistantsKept = door.eventId ? doc.alsoSendTo.length > 0 : false;
        if (!assistantsKept && ![...doc.hostMemberIds, ...doc.alsoSendTo].some((memberId) => live.has(memberId))) errors.hosts = NOBODY_GETS_SIGNUPS;
      }
      if (Object.keys(errors).length > 0) throw new EventError(NOT_PUBLISHED, errors);
      const now = new Date();
      // The address visitors used until now: the last published copy's, whether or not the event is up today.
      const live = existing.published ? readDoc(existing.published).slug || existing.slug : null;
      await tx
        .update(schema.events)
        .set({
          status: "published",
          draft: doc,
          published: doc,
          slug: doc.slug,
          previousSlugs: previousAfterPublish(existing.previousSlugs, live, doc.slug),
          publishedAt: now,
          publishedByUserId: input.actorUserId,
          updatedAt: now,
        })
        .where(eq(schema.events.id, input.id));
      await recordAudit(
        {
          siteId: door.siteId,
          actorUserId: input.actorUserId,
          action: "event.published",
          targetType: "event",
          targetId: input.id,
          metadata: { slug: doc.slug, ...(live && live !== doc.slug ? { movedFrom: live } : {}) },
        },
        tx,
      );
      return { slug: doc.slug };
    });
  } catch (error) {
    if (isUniqueViolation(error, "events_site_slug_key")) throw new EventError(NOT_PUBLISHED, { slug: SLUG_TAKEN });
    throw error;
  }
}

/** Takes a published event down. Its draft, sign-ups and co-hosts are kept. */
export async function unpublishEvent(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.events)
      .set({ status: "draft", updatedAt: new Date() })
      .where(and(eq(schema.events.id, input.id), eq(schema.events.status, "published")))
      .returning({ draft: schema.events.draft });
    if (updated.length === 0) return;
    const drafted = readDoc(updated[0].draft);
    if (drafted.slug && !(await slugProblem(tx, drafted.slug, input.id))) {
      await tx.update(schema.events).set({ slug: drafted.slug }).where(eq(schema.events.id, input.id));
    }
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "event.unpublished", targetType: "event", targetId: input.id }, tx);
  });
}

/** Removes an event, its sign-ups and its co-hosts. The people who signed up stay on the Guests & leads board. */
export async function removeEvent(input: { siteId: string; id: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const removed = await tx.delete(schema.events).where(eq(schema.events.id, input.id)).returning({ slug: schema.events.slug });
    if (removed.length === 0) return;
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "event.removed", targetType: "event", targetId: input.id, metadata: { slug: removed[0].slug } },
      tx,
    );
  });
}

/** A partner's logo or a recap photo, uploaded from the editor. Kept now; the page uses it once saved. */
export async function uploadEventPicture(door: EventDoor, input: { kind: "logo" | "photo"; file: File; uploadedByUserId: string }): Promise<Photo> {
  const saved = await door.run((tx) =>
    saveUpload({
      siteId: door.siteId,
      purpose: input.kind === "logo" ? "partner_logo" : "event_photo",
      file: input.file,
      visibility: "public",
      uploadedByUserId: input.uploadedByUserId,
      db: tx,
    }),
  );
  return { fileId: saved.id, url: publicFilePath(saved) };
}

/* ------------------------------------------------------------------ co-hosts from other groups */

export type Invited = { hostId: string; email: string; eventName: string; resent: boolean };

/**
 * "Invite another chair to co-host". The invitation is a row on the host
 * site for that one event; nothing else of the site opens to them. Someone
 * who already belongs to the site uses their own dashboard instead.
 */
export async function inviteCoHost(input: { siteId: string; eventId: string; email: string; actorUserId: string }): Promise<Invited> {
  const email = input.email.trim().toLowerCase();
  return siteDb(input.siteId, async (tx) => {
    const event = (await tx.select().from(schema.events).where(eq(schema.events.id, input.eventId)).limit(1))[0];
    if (!event) throw new EventError(GONE);
    const member = await tx
      .select({ id: schema.siteMembers.id })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .where(and(eq(schema.users.email, email), eq(schema.siteMembers.status, "active")))
      .limit(1);
    if (member[0]) throw new EventError("That person is already part of your site, so they can work on events from their own dashboard.");
    const existing = (
      await tx
        .select()
        .from(schema.eventHosts)
        .where(and(eq(schema.eventHosts.eventId, input.eventId), eq(schema.eventHosts.email, email)))
        .limit(1)
    )[0];
    if (existing?.status === "accepted") throw new EventError(`${existing.name || email} already co-hosts this event.`);
    let hostId: string;
    if (existing) {
      await tx
        .update(schema.eventHosts)
        .set({ status: "pending", userId: null, name: null, homeSiteId: null, homeMemberId: null, invitedByUserId: input.actorUserId, createdAt: new Date(), acceptedAt: null, endedAt: null })
        .where(eq(schema.eventHosts.id, existing.id));
      hostId = existing.id;
    } else {
      const [made] = await tx
        .insert(schema.eventHosts)
        .values({ siteId: input.siteId, eventId: input.eventId, email, invitedByUserId: input.actorUserId })
        .returning({ id: schema.eventHosts.id });
      hostId = made.id;
    }
    await recordAudit({ siteId: input.siteId, actorUserId: input.actorUserId, action: "event.cohost_invited", targetType: "event", targetId: input.eventId, metadata: { hostId } }, tx);
    return { hostId, email, eventName: readDoc(event.draft).name || "an event", resent: Boolean(existing) };
  });
}

/** The host site's chair takes a co-host's access away, or withdraws an invitation. */
export async function removeCoHost(input: { siteId: string; eventId: string; hostId: string; actorUserId: string }): Promise<void> {
  await siteDb(input.siteId, async (tx) => {
    const updated = await tx
      .update(schema.eventHosts)
      .set({ status: "removed", endedAt: new Date() })
      .where(and(eq(schema.eventHosts.id, input.hostId), eq(schema.eventHosts.eventId, input.eventId), inArray(schema.eventHosts.status, ["pending", "accepted"])))
      .returning({ id: schema.eventHosts.id });
    if (updated.length === 0) throw new EventError("That chair no longer co-hosts this event.");
    await recordAudit(
      { siteId: input.siteId, actorUserId: input.actorUserId, action: "event.cohost_removed", targetType: "event", targetId: input.eventId, metadata: { hostId: input.hostId } },
      tx,
    );
  });
}

/** A co-host leaves the event. Their access ends at once. */
export async function leaveEvent(door: EventDoor, input: { eventId: string; hostId: string; actorUserId: string }): Promise<void> {
  await door.run(async (tx) => {
    const updated = await tx
      .update(schema.eventHosts)
      .set({ status: "left", endedAt: new Date() })
      .where(and(eq(schema.eventHosts.id, input.hostId), eq(schema.eventHosts.eventId, input.eventId), eq(schema.eventHosts.status, "accepted")))
      .returning({ id: schema.eventHosts.id });
    if (updated.length === 0) throw new EventError("You no longer co-host this event.");
    await recordAudit({ siteId: door.siteId, actorUserId: input.actorUserId, action: "event.cohost_left", targetType: "event", targetId: input.eventId, metadata: { hostId: input.hostId } }, tx);
  });
}

/* ------------------------------------------------------------------ sign-ups */

export type SignupRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company: string;
  title: string;
  attendeeType: string;
  groupName: string;
  status: SignupStatus;
  createdAt: string;
  decidedAt: string | null;
  decidedBy: string;
};

export type SignupList = {
  eventName: string;
  slug: string;
  published: boolean;
  /** The seat limit visitors see, or null for no limit. */
  seats: number | null;
  waitlist: boolean;
  mode: EventDoc["signup"]["mode"];
  counts: SignupCounts;
  rows: SignupRow[];
};

export async function listSignups(door: EventDoor, eventId: string): Promise<SignupList | null> {
  return door.run(async (tx) => {
    const event = (await tx.select().from(schema.events).where(eq(schema.events.id, eventId)).limit(1))[0];
    if (!event) return null;
    const doc = shown(event);
    const rows = await tx.select().from(schema.eventSignups).where(eq(schema.eventSignups.eventId, eventId)).orderBy(asc(schema.eventSignups.createdAt));
    return {
      eventName: readDoc(event.draft).name || "Untitled event",
      slug: event.slug,
      published: event.status === "published",
      seats: doc.signup.limitSeats ? doc.signup.seats : null,
      waitlist: doc.signup.waitlist,
      mode: doc.signup.mode,
      counts: (await countsFor(tx, [eventId])).get(eventId) ?? { confirmed: 0, requested: 0, waitlist: 0 },
      rows: rows.map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        phone: row.phone ?? "",
        company: row.company ?? "",
        title: row.title ?? "",
        attendeeType: row.attendeeType ?? "",
        groupName: row.groupName ?? "",
        status: row.status,
        createdAt: row.createdAt.toISOString(),
        decidedAt: row.decidedAt?.toISOString() ?? null,
        decidedBy: row.decidedByName ?? "",
      })),
    };
  });
}

export type Decided = { name: string; email: string; status: SignupStatus; event: EventDoc; slug: string };

/**
 * Approve, Decline, Move from the waitlist to a seat, or Cancel a seat.
 * A seat is only given while one is left.
 */
export async function decideSignup(
  door: EventDoor,
  input: { eventId: string; signupId: string; decision: SignupDecision; actor: { userId: string; name: string } },
): Promise<Decided> {
  const rule = DECISIONS[input.decision];
  return door.run(async (tx) => {
    const event = (await tx.select().from(schema.events).where(eq(schema.events.id, input.eventId)).limit(1).for("update"))[0];
    if (!event) throw new EventError(GONE);
    const signup = (
      await tx
        .select()
        .from(schema.eventSignups)
        .where(and(eq(schema.eventSignups.id, input.signupId), eq(schema.eventSignups.eventId, input.eventId)))
        .limit(1)
    )[0];
    if (!signup) throw new EventError("That sign-up is no longer on this event.");
    if (!rule.from.includes(signup.status)) throw new EventError("That sign-up changed while you were looking. Reload the page to see where it stands.");
    const doc = shown(event);
    if (rule.takesSeat) {
      const confirmed = (await countsFor(tx, [event.id])).get(event.id)?.confirmed ?? 0;
      if (seatsLeft(doc.signup, confirmed) === 0) throw new EventError("Every seat is taken. Cancel a seat or raise the number of seats first.");
    }
    await tx
      .update(schema.eventSignups)
      .set({ status: rule.to, decidedAt: new Date(), decidedByUserId: input.actor.userId, decidedByName: input.actor.name, updatedAt: new Date() })
      .where(eq(schema.eventSignups.id, signup.id));
    await recordAudit(
      { siteId: door.siteId, actorUserId: input.actor.userId, action: `event.signup_${input.decision}`, targetType: "event", targetId: event.id, metadata: { signupId: signup.id } },
      tx,
    );
    return { name: signup.name, email: signup.email, status: rule.to, event: doc, slug: event.slug };
  });
}

/* ------------------------------------------------------------------ what visitors see */

export type PublicEvent = {
  id: string;
  slug: string;
  doc: EventDoc;
  ended: boolean;
  counts: SignupCounts;
  /** Seats left, or null when the event does not limit seats. */
  seatsLeft: number | null;
  /** Where a sign-up would go now, or null when the event is full with no waitlist. */
  place: Place | null;
  /** The site's groups by id, for "Open to" and the sign-up form. */
  groups: GroupChoice[];
  /** The site's chairs by membership id, for "Hosted by" and the schedule. */
  chairs: ChairChoice[];
  /** Chairs from other groups who co-host, accepted. */
  coHosts: { id: string; name: string; homeSiteId: string | null; homeMemberId: string | null }[];
};

async function toPublic(tx: SiteTx, row: Row, which: "published" | "draft", site: Site, now: Date): Promise<PublicEvent> {
  const doc = readDoc(which === "published" ? row.published : row.draft);
  const counts = (await countsFor(tx, [row.id])).get(row.id) ?? { confirmed: 0, requested: 0, waitlist: 0 };
  const hosts = await tx
    .select()
    .from(schema.eventHosts)
    .where(and(eq(schema.eventHosts.eventId, row.id), eq(schema.eventHosts.status, "accepted")))
    .orderBy(asc(schema.eventHosts.acceptedAt));
  return {
    id: row.id,
    slug: which === "published" ? row.slug : doc.slug,
    doc,
    ended: hasEnded(doc, site.timeZone, now),
    counts,
    seatsLeft: seatsLeft(doc.signup, counts.confirmed),
    place: placeFor(doc.signup, counts.confirmed),
    groups: await siteGroups(tx),
    chairs: await siteChairs(tx),
    coHosts: hosts.map((host) => ({ id: host.id, name: host.name || "A Vistage chair", homeSiteId: host.homeSiteId, homeMemberId: host.homeMemberId })),
  };
}

/**
 * The event at /events/<page name>, or null when visitors have nothing to
 * see there: no such event on this site, or it has not been published. An
 * event that has ended stays up. The caller checks the feature switch.
 */
export async function loadPublicEvent(site: Site, slug: string, now: Date = new Date()): Promise<PublicEvent | null> {
  if (!SLUG.test(slug)) return null;
  return siteDb(site.id, async (tx) => {
    const row = (
      await tx
        .select()
        .from(schema.events)
        .where(and(eq(schema.events.slug, slug), eq(schema.events.status, "published")))
        .limit(1)
    )[0];
    return row ? toPublic(tx, row, "published", site, now) : null;
  });
}

/** The draft as visitors would see it, for the private preview. */
export async function loadEventPreview(site: Site, id: string, now: Date = new Date()): Promise<PublicEvent | null> {
  return siteDb(site.id, async (tx) => {
    const row = (await tx.select().from(schema.events).where(eq(schema.events.id, id)).limit(1))[0];
    return row ? toPublic(tx, row, "draft", site, now) : null;
  });
}

export type TakenSignup =
  | { outcome: "placed"; place: Place; signupId: string; duplicate: boolean; event: EventDoc; eventId: string; slug: string }
  | { outcome: "closed"; reason: "gone" | "ended" | "full" };

/**
 * Takes one sign-up. The event is held while the seats are counted, so two
 * people cannot both take the last seat. Someone already signed up gets
 * the answer they had before, and nothing is added twice.
 */
export async function takeSignup(
  site: Site,
  input: { slug: string; name: string; email: string; phone: string; company: string; title: string; attendeeType: string; groupName: string },
  now: Date = new Date(),
): Promise<TakenSignup> {
  if (!SLUG.test(input.slug)) return { outcome: "closed", reason: "gone" };
  return siteDb(site.id, async (tx) => {
    const event = (
      await tx
        .select()
        .from(schema.events)
        .where(and(eq(schema.events.slug, input.slug), eq(schema.events.status, "published")))
        .limit(1)
        .for("update")
    )[0];
    if (!event) return { outcome: "closed", reason: "gone" };
    const doc = readDoc(event.published);
    if (hasEnded(doc, site.timeZone, now)) return { outcome: "closed", reason: "ended" };
    const earlier = (
      await tx
        .select()
        .from(schema.eventSignups)
        .where(
          and(
            eq(schema.eventSignups.eventId, event.id),
            eq(schema.eventSignups.email, input.email),
            inArray(schema.eventSignups.status, ["confirmed", "requested", "waitlist"]),
          ),
        )
        .limit(1)
    )[0];
    if (earlier) {
      return { outcome: "placed", place: earlier.status as Place, signupId: earlier.id, duplicate: true, event: doc, eventId: event.id, slug: event.slug };
    }
    const confirmed = (await countsFor(tx, [event.id])).get(event.id)?.confirmed ?? 0;
    const place = placeFor(doc.signup, confirmed);
    if (!place) return { outcome: "closed", reason: "full" };
    const [made] = await tx
      .insert(schema.eventSignups)
      .values({
        siteId: site.id,
        eventId: event.id,
        name: input.name,
        email: input.email,
        phone: input.phone || null,
        company: input.company || null,
        title: input.title || null,
        attendeeType: input.attendeeType || null,
        groupName: input.groupName || null,
        status: place,
        consentAt: now,
      })
      .returning({ id: schema.eventSignups.id });
    return { outcome: "placed", place, signupId: made.id, duplicate: false, event: doc, eventId: event.id, slug: event.slug };
  });
}

/** Ties a sign-up to the person it put on the Guests & leads board. */
export async function linkSignupToLead(siteId: string, signupId: string, leadId: string): Promise<void> {
  await siteDb(siteId, (tx) => tx.update(schema.eventSignups).set({ leadId }).where(eq(schema.eventSignups.id, signupId)));
}

/** The co-hosts who get an event's sign-up emails: those with access now. */
export async function coHostEmails(siteId: string, eventId: string): Promise<string[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ email: schema.eventHosts.email })
      .from(schema.eventHosts)
      .where(and(eq(schema.eventHosts.eventId, eventId), eq(schema.eventHosts.status, "accepted"))),
  );
  return rows.map((row) => row.email);
}

export { siteDoor, UploadError };
