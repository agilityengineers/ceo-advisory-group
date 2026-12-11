import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { schema, siteDb } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { publicFilePath } from "@/server/files";

/**
 * What Profile & integrations shows about the site's chairs. Each chair
 * and co-chair has their own profile; domain, email and integrations are
 * shared by the site and come from the server core.
 */

export type ChairOption = { memberId: string; name: string; role: SiteRole };

export type ProfileView = {
  memberId: string;
  firstName: string;
  lastName: string;
  title: string;
  company: string;
  phone: string;
  publicEmail: string;
  cityState: string;
  linkedinUrl: string;
  bookingUrl: string;
  shortBio: string;
  photoUrl: string | null;
};

/** The site's chair and co-chairs, chair first. */
export async function loadChairs(siteId: string): Promise<ChairOption[]> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({
        memberId: schema.siteMembers.id,
        role: schema.siteMembers.role,
        email: schema.users.email,
        userFirst: schema.users.firstName,
        userLast: schema.users.lastName,
        profileFirst: schema.chairProfiles.firstName,
        profileLast: schema.chairProfiles.lastName,
      })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .leftJoin(schema.chairProfiles, eq(schema.chairProfiles.memberId, schema.siteMembers.id))
      .where(and(eq(schema.siteMembers.status, "active"), inArray(schema.siteMembers.role, ["chair", "co_chair"])))
      .orderBy(asc(schema.siteMembers.role), asc(schema.siteMembers.createdAt)),
  );
  return rows.map((row) => ({
    memberId: row.memberId,
    role: row.role,
    name:
      [row.profileFirst, row.profileLast].filter(Boolean).join(" ").trim() ||
      [row.userFirst, row.userLast].filter(Boolean).join(" ").trim() ||
      row.email,
  }));
}

export async function loadProfile(siteId: string, memberId: string): Promise<ProfileView> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ profile: schema.chairProfiles, photo: schema.files })
      .from(schema.chairProfiles)
      .leftJoin(schema.files, eq(schema.files.id, schema.chairProfiles.photoFileId))
      .where(eq(schema.chairProfiles.memberId, memberId))
      .limit(1),
  );
  const profile = rows[0]?.profile;
  const photo = rows[0]?.photo;
  return {
    memberId,
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    title: profile?.title ?? "",
    company: profile?.company ?? "",
    phone: profile?.phone ?? "",
    publicEmail: profile?.publicEmail ?? "",
    cityState: profile?.cityState ?? "",
    linkedinUrl: profile?.linkedinUrl ?? "",
    bookingUrl: profile?.bookingUrl ?? "",
    shortBio: profile?.shortBio ?? "",
    photoUrl: photo ? publicFilePath(photo) : null,
  };
}

/** True once a chair's own profile has both names: the sign that set-up has begun. */
export async function profileHasName(siteId: string, memberId: string): Promise<boolean> {
  const rows = await siteDb(siteId, (tx) =>
    tx
      .select({ firstName: schema.chairProfiles.firstName, lastName: schema.chairProfiles.lastName })
      .from(schema.chairProfiles)
      .where(eq(schema.chairProfiles.memberId, memberId))
      .limit(1),
  );
  return Boolean(rows[0]?.firstName?.trim() && rows[0]?.lastName?.trim());
}
