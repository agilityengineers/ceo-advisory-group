import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import { saveUpload } from "@/server/files";
import { settleFreeAddress } from "@/server/free-pages";

/**
 * Saving one chair's profile. A profile belongs to one chair or co-chair
 * of one site; the member is looked up through the site's own door, so a
 * member id from another site finds nothing.
 */

const text = (max: number) => z.string().trim().max(max, `Keep this to ${max} characters or fewer.`);

/** A link someone typed: accepts "linkedin.com/in/me" and stores it with https://. */
const link = z
  .string()
  .trim()
  .max(500, "That link is too long.")
  .transform((value, context) => {
    if (!value) return "";
    const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    try {
      const url = new URL(withScheme);
      if (!url.hostname.includes(".")) throw new Error("no dot");
      return url.toString();
    } catch {
      context.addIssue({ code: "custom", message: "Enter the full link, such as https://example.com/you." });
      return z.NEVER;
    }
  });

export const profileSchema = z.object({
  firstName: text(80),
  lastName: text(80),
  title: text(120),
  company: text(160),
  phone: text(40),
  publicEmail: z
    .string()
    .trim()
    .max(254)
    .pipe(z.union([z.literal(""), z.email("Enter an email address, such as you@example.com.")])),
  cityState: text(120),
  linkedinUrl: link,
  bookingUrl: link,
  shortBio: text(1000),
});

export type ProfileInput = z.infer<typeof profileSchema>;

export class ProfileError extends Error {}

export async function saveProfile(input: {
  siteId: string;
  memberId: string;
  values: ProfileInput;
  photo?: File | null;
  actorUserId: string;
}): Promise<void> {
  const { siteId, memberId, values, actorUserId } = input;
  const empty = (value: string) => value || null;

  await siteDb(siteId, async (tx) => {
    const member = await tx
      .select({ id: schema.siteMembers.id })
      .from(schema.siteMembers)
      .where(
        and(
          eq(schema.siteMembers.id, memberId),
          eq(schema.siteMembers.status, "active"),
          inArray(schema.siteMembers.role, ["chair", "co_chair"]),
        ),
      )
      .limit(1);
    if (!member[0]) throw new ProfileError("That chair is not part of this site.");

    const photo =
      input.photo && input.photo.size > 0
        ? await saveUpload({ siteId, purpose: "profile_photo", file: input.photo, uploadedByUserId: actorUserId, db: tx })
        : null;

    const fields = {
      firstName: empty(values.firstName),
      lastName: empty(values.lastName),
      title: empty(values.title),
      company: empty(values.company),
      phone: empty(values.phone),
      publicEmail: empty(values.publicEmail.toLowerCase()),
      cityState: empty(values.cityState),
      linkedinUrl: empty(values.linkedinUrl),
      bookingUrl: empty(values.bookingUrl),
      shortBio: empty(values.shortBio),
      ...(photo ? { photoFileId: photo.id } : {}),
      updatedAt: new Date(),
    };
    await tx
      .insert(schema.chairProfiles)
      .values({ siteId, memberId, ...fields })
      .onConflictDoUpdate({ target: schema.chairProfiles.memberId, set: fields });
    await recordAudit(
      { siteId, actorUserId, action: "profile.saved", targetType: "member", targetId: memberId },
      tx,
    );
  });
  // A free account's page is addressed by its chair's name, which may have just changed.
  await settleFreeAddress(siteId);
}
