import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { schema, siteDb } from "@/server/db/client";
import { publicFilePath } from "@/server/files";
import type { ChairPageRef } from "@/features/chair-page/links";

/**
 * The chair, or chair and co-chair, as visitors see them: only what a
 * chair chose to put on their profile.
 */
export type PublicChair = {
  /** Their membership on the site, for pages that pick chairs one by one. */
  memberId?: string;
  /** A co-chair is left off every page while the Co-chairs feature is off. */
  role?: "chair" | "co_chair";
  name: string;
  title: string;
  phone: string;
  /** The address the chair chose for people to write to. */
  email: string;
  bio: string;
  linkedinUrl: string;
  vistageUrl: string;
  bookingUrl: string;
  photoUrl: string | null;
  /** "Alpharetta, GA", from the chair's profile. Only some pages print it. */
  city?: string;
  /**
   * What the chair chose on the Chair page screen, or null until they
   * have saved a choice. Turn it into a link with `chairLink`, which also
   * asks whether the Chair page feature is on.
   */
  page?: ChairPageRef | null;
};

/** The profile a chair starts with, carried on their invitation until they first sign in. */
export type StarterProfile = {
  firstName?: string;
  lastName?: string;
  title?: string;
  phone?: string;
  publicEmail?: string;
  shortBio?: string;
  linkedinUrl?: string;
  vistageUrl?: string;
  bookingUrl?: string;
};

const DEFAULT_TITLE = "Vistage Chair";

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** A link is only ever shown if it is a web link. */
const link = (value: unknown): string => {
  const raw = text(value);
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
};

/** An email address is only ever shown if it reads as one. */
const emailAddress = (value: unknown): string => {
  const raw = text(value).toLowerCase();
  return /^[^@\s<>"']+@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(raw) && raw.length <= 254 ? raw : "";
};

export function readStarterProfile(meta: Record<string, unknown> | null | undefined): StarterProfile | null {
  const raw = meta?.profile;
  if (!raw || typeof raw !== "object") return null;
  const profile = raw as Record<string, unknown>;
  const found: StarterProfile = {
    firstName: text(profile.firstName),
    lastName: text(profile.lastName),
    title: text(profile.title),
    phone: text(profile.phone),
    publicEmail: emailAddress(profile.publicEmail),
    shortBio: text(profile.shortBio),
    linkedinUrl: link(profile.linkedinUrl),
    vistageUrl: link(profile.vistageUrl),
    bookingUrl: link(profile.bookingUrl),
  };
  return found.firstName || found.lastName ? found : null;
}

/** The site's chair and co-chairs for the public pages, chair first. */
export async function loadPublicChairs(siteId: string): Promise<PublicChair[]> {
  return siteDb(siteId, async (tx) => {
    const rows = await tx
      .select({
        memberId: schema.siteMembers.id,
        role: schema.siteMembers.role,
        profile: schema.chairProfiles,
        photo: schema.files,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
        pageMode: schema.chairPages.mode,
        pageSlug: schema.chairPages.slug,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .leftJoin(schema.files, eq(schema.files.id, schema.chairProfiles.photoFileId))
      .leftJoin(schema.chairPages, eq(schema.chairPages.memberId, schema.siteMembers.id))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt));

    const chairs = rows
      .map(({ memberId, role, profile, photo, userFirst, userLast, pageMode, pageSlug }) => ({
        memberId,
        role: role === "co_chair" ? ("co_chair" as const) : ("chair" as const),
        name:
          [profile?.firstName, profile?.lastName].filter(Boolean).join(" ").trim() ||
          [userFirst, userLast].filter(Boolean).join(" ").trim(),
        title: text(profile?.title) || DEFAULT_TITLE,
        phone: text(profile?.phone),
        email: text(profile?.publicEmail),
        bio: text(profile?.shortBio),
        linkedinUrl: link(profile?.linkedinUrl),
        vistageUrl: link(profile?.vistageUrl),
        bookingUrl: link(profile?.bookingUrl),
        photoUrl: photo && photo.visibility === "public" ? publicFilePath(photo) : null,
        city: text(profile?.cityState),
        page: pageMode && pageSlug ? { mode: pageMode, slug: pageSlug } : null,
      }))
      .filter((chair) => chair.name);
    if (rows.length > 0) return chairs;

    // Nobody has signed in yet: show the chair the site was set up for.
    const invited = await tx
      .select({ meta: schema.invitations.meta, role: schema.invitations.role })
      .from(schema.invitations)
      .where(and(eq(schema.invitations.status, "pending"), inArray(schema.invitations.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.invitations.role), asc(schema.invitations.createdAt));
    return invited.flatMap(({ meta }) => {
      const starter = readStarterProfile(meta);
      if (!starter) return [];
      return [
        {
          name: [starter.firstName, starter.lastName].filter(Boolean).join(" "),
          title: starter.title || DEFAULT_TITLE,
          phone: starter.phone ?? "",
          email: starter.publicEmail ?? "",
          bio: starter.shortBio ?? "",
          linkedinUrl: starter.linkedinUrl ?? "",
          vistageUrl: starter.vistageUrl ?? "",
          bookingUrl: starter.bookingUrl ?? "",
          photoUrl: null,
        },
      ];
    });
  });
}

/** A phone number as a link a phone can dial. Empty when there are too few digits to dial. */
export function telHref(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) return "";
  if (phone.trim().startsWith("+")) return `tel:+${digits}`;
  if (digits.length === 10) return `tel:+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `tel:+${digits}`;
  return `tel:${digits}`;
}
