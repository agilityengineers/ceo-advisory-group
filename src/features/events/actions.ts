"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { emailAddress, fieldErrors, uuid } from "@/features/leads/rules";
import { assertEventAccess, type EventAccess } from "@/server/auth/event-access";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { getViewer } from "@/server/auth/viewer";
import { acceptCoHost, CoHostError, declineCoHost } from "@/server/event-hosts";
import { UploadError } from "@/server/files";
import { coHostInvitationLink } from "@/server/invitations";
import { doorFor, siteDoor, type EventDoor } from "./door";
import { emailAttendee, emailCoHostInvitation } from "./notify";
import { eventSchema, type Photo } from "./rules";
import {
  decideSignup,
  EventError,
  inviteCoHost,
  leaveEvent,
  publishEvent,
  removeCoHost,
  removeEvent,
  saveEvent,
  unpublishEvent,
  uploadEventPicture,
} from "./store";

/**
 * Events actions. Each one proves again, on the server, who the caller
 * is to this event: a member of the site who may edit its events, or a
 * chair from another group who co-hosts this one event. Saving changes the
 * draft; only Publish changes what visitors see.
 */

export type EventState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /** The event that was saved: a new event gets its id here. */
  id?: string;
  /** Set once the event is published: the page name visitors use. */
  publishedSlug?: string;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function refused(error: unknown): EventState {
  if (error instanceof EventError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof UploadError || error instanceof CoHostError) return { ok: false, message: error.message };
  console.error(error);
  return { ok: false, message: SOMETHING_WRONG };
}

const siteSlug = z.string().min(1).max(63);

/** The site's own people, for what only they do: add, take down and remove events. */
async function member(slug: string): Promise<SiteContext> {
  return assertSiteAccess(siteSlug.parse(slug), "events.edit");
}

/** Anyone who may work on this one event: a member, or its co-host. */
async function onEvent(slug: string, eventId: string): Promise<EventAccess> {
  return assertEventAccess(siteSlug.parse(slug), uuid.parse(eventId));
}

function refresh(siteSlugValue: string) {
  revalidatePath(`/dashboard/${siteSlugValue}/events`, "layout");
  revalidatePath("/co-host", "layout");
}

type Working = { door: EventDoor; userId: string; name: string; partnersOn: boolean; slug: string };

/** Who is saving: a member for a new event, anyone on the event for one that exists. */
async function working(slug: string, id: string | null): Promise<Working> {
  if (id === null) {
    const context = await member(slug);
    return { door: siteDoor(context.site.id), userId: context.viewer.userId, name: context.viewer.name, partnersOn: context.features.isOn("event_partners"), slug: context.site.slug };
  }
  const access = await onEvent(slug, id);
  return { door: doorFor(access), userId: access.viewer.userId, name: access.viewer.name, partnersOn: access.features.isOn("event_partners"), slug: access.site.slug };
}

async function save(work: Working, id: string | null, values: unknown): Promise<{ savedId: string } | { refusal: EventState }> {
  const parsed = eventSchema.safeParse(values);
  if (!parsed.success) return { refusal: { ok: false, message: "Nothing was saved yet. Check the fields marked below.", errors: fieldErrors(parsed.error) } };
  const savedId = await saveEvent(work.door, { id, values: parsed.data, actorUserId: work.userId, partnersOn: work.partnersOn });
  return { savedId };
}

const idOrNull = z.union([uuid, z.null()]);

/** "Save draft", and what "Preview page" does first. */
export async function saveEventAction(slug: string, id: string | null, values: unknown): Promise<EventState> {
  try {
    const work = await working(slug, idOrNull.parse(id));
    const saved = await save(work, idOrNull.parse(id), values);
    if ("refusal" in saved) return saved.refusal;
    refresh(work.slug);
    return { ok: true, id: saved.savedId, message: "Draft saved. Visitors see your changes once you publish." };
  } catch (error) {
    return refused(error);
  }
}

/** "Publish event": saves what is on the screen, then makes it what visitors see. */
export async function publishEventAction(slug: string, id: string | null, values: unknown): Promise<EventState> {
  let savedId: string | undefined;
  try {
    const work = await working(slug, idOrNull.parse(id));
    const saved = await save(work, idOrNull.parse(id), values);
    if ("refusal" in saved) return saved.refusal;
    savedId = saved.savedId;
    const published = await publishEvent(work.door, { id: savedId, actorUserId: work.userId });
    refresh(work.slug);
    return { ok: true, id: savedId, publishedSlug: published.slug, message: "Published. This is now what visitors see." };
  } catch (error) {
    // The draft was saved even though it could not be published yet.
    return { ...refused(error), id: savedId };
  }
}

export async function unpublishEventAction(slug: string, id: string): Promise<EventState> {
  try {
    const context = await member(slug);
    await unpublishEvent({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context.site.slug);
    return { ok: true, message: "Taken down. Visitors can no longer open the event page. Your draft and sign-ups are kept." };
  } catch (error) {
    return refused(error);
  }
}

export async function removeEventAction(slug: string, id: string): Promise<EventState> {
  try {
    const context = await member(slug);
    await removeEvent({ siteId: context.site.id, id: uuid.parse(id), actorUserId: context.viewer.userId });
    refresh(context.site.slug);
    return { ok: true, message: "Removed. The people who signed up are still on your Guests & leads board." };
  } catch (error) {
    return refused(error);
  }
}

export type PictureState = { ok: boolean; message?: string; photo?: Photo };

/** A partner's logo or a recap photo. Logos only while partners are switched on for the site. */
export async function uploadEventPictureAction(slug: string, id: string | null, formData: FormData): Promise<PictureState> {
  try {
    const work = await working(slug, idOrNull.parse(id));
    const kind = z.enum(["logo", "photo"]).parse(formData.get("kind"));
    if (kind === "logo" && !work.partnersOn) return { ok: false, message: "Partners are not switched on for your site." };
    const file = formData.get("file");
    if (!(file instanceof File)) return { ok: false, message: "Choose a picture to upload." };
    const photo = await uploadEventPicture(work.door, { kind, file, uploadedByUserId: work.userId });
    return { ok: true, photo };
  } catch (error) {
    return { ok: false, message: refused(error).message };
  }
}

/* ------------------------------------------------------------------ co-hosts */

/** "Invite another chair to co-host": only the host site's chair or co-chair may give someone access. */
export async function inviteCoHostAction(slug: string, eventId: string, email: string): Promise<EventState> {
  try {
    const access = await onEvent(slug, eventId);
    if (!access.isChair) throw new NotAllowedError("Only the site's chair or co-chair can invite another chair.");
    const address = emailAddress.safeParse(z.string().max(300).parse(email));
    if (!address.success) return { ok: false, message: "Enter the chair's email address.", errors: { invite: "Enter an email address, such as chair@email.com." } };
    const invited = await inviteCoHost({ siteId: access.site.id, eventId: access.eventId, email: address.data, actorUserId: access.viewer.userId });
    await emailCoHostInvitation({
      site: access.site,
      to: invited.email,
      inviter: access.viewer.name,
      eventName: invited.eventName,
      link: await coHostInvitationLink(invited.email),
    });
    refresh(access.site.slug);
    return { ok: true, message: `Invite sent to ${invited.email}. They can work on this event once they accept.` };
  } catch (error) {
    return refused(error);
  }
}

/** The host site's chair or co-chair takes a co-host's access away. */
export async function removeCoHostAction(slug: string, eventId: string, hostId: string): Promise<EventState> {
  try {
    const access = await onEvent(slug, eventId);
    if (!access.isChair) throw new NotAllowedError("Only the site's chair or co-chair can remove a co-host.");
    await removeCoHost({ siteId: access.site.id, eventId: access.eventId, hostId: uuid.parse(hostId), actorUserId: access.viewer.userId });
    refresh(access.site.slug);
    return { ok: true, message: "Removed. They can no longer open this event." };
  } catch (error) {
    return refused(error);
  }
}

/** A co-host leaves the event. */
export async function leaveEventAction(slug: string, eventId: string): Promise<EventState> {
  try {
    const access = await onEvent(slug, eventId);
    if (access.kind !== "cohost" || !access.hostId) throw new NotAllowedError("Only a co-host can leave an event.");
    await leaveEvent(doorFor(access), { eventId: access.eventId, hostId: access.hostId, actorUserId: access.viewer.userId });
    refresh(access.site.slug);
    return { ok: true, message: "You no longer co-host this event." };
  } catch (error) {
    return refused(error);
  }
}

export async function acceptCoHostAction(hostId: string): Promise<EventState & { href?: string }> {
  try {
    const viewer = await getViewer();
    if (!viewer) throw new NotAllowedError("Sign in to continue.");
    const accepted = await acceptCoHost(viewer, uuid.parse(hostId));
    revalidatePath("/co-host", "layout");
    return { ok: true, message: "Accepted. The event is open to you now.", href: `/co-host/${accepted.siteSlug}/${accepted.eventId}` };
  } catch (error) {
    return refused(error);
  }
}

export async function declineCoHostAction(hostId: string): Promise<EventState> {
  try {
    const viewer = await getViewer();
    if (!viewer) throw new NotAllowedError("Sign in to continue.");
    await declineCoHost(viewer, uuid.parse(hostId));
    revalidatePath("/co-host", "layout");
    return { ok: true, message: "Declined. The host has not been told; you can ask them to invite you again." };
  } catch (error) {
    return refused(error);
  }
}

/* ------------------------------------------------------------------ sign-ups */

const DECISION_DONE = {
  approve: "Approved. They have a seat and get a confirmation email.",
  decline: "Declined. They get an email to say so.",
  seat: "Moved to a seat. They get a confirmation email.",
  cancel: "Cancelled. The seat is free again, and they get an email to say so.",
} as const;

/** Approve, Decline, Move from the waitlist to a seat, or Cancel a seat. */
export async function decideSignupAction(slug: string, eventId: string, signupId: string, decision: string): Promise<EventState> {
  try {
    const access = await onEvent(slug, eventId);
    const chosen = z.enum(["approve", "decline", "seat", "cancel"]).parse(decision);
    const decided = await decideSignup(doorFor(access), {
      eventId: access.eventId,
      signupId: uuid.parse(signupId),
      decision: chosen,
      actor: { userId: access.viewer.userId, name: access.viewer.name },
    });
    await emailAttendee({ site: access.site, to: decided.email, name: decided.name, status: decided.status, doc: decided.event, slug: decided.slug, decided: true });
    refresh(access.site.slug);
    return { ok: true, message: DECISION_DONE[chosen] };
  } catch (error) {
    return refused(error);
  }
}
