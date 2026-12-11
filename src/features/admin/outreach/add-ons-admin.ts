import "server-only";
import { eq, max } from "drizzle-orm";
import { addOnSchema, type AddOnAudience, type AddOnCard, type AddOnInput } from "@/features/add-ons/rules";
import { addOnCards, listAddOnRows } from "@/server/add-ons";
import { recordAudit } from "@/server/audit";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { saveUpload } from "@/server/files";
import { OutreachError } from "./store";

/**
 * The super admin's list of add-ons: switch one on or off, choose who
 * sees it, edit it, or add another. A new add-on needs no change to any
 * screen: every chair's Add-ons page lists whatever is here.
 */

export type AdminAddOn = AddOnCard & { seedKey: string | null; promoted: boolean; audience: AddOnAudience };

function superAdminOnly(actor: Viewer) {
  if (!actor.isSuperAdmin) throw new NotAllowedError();
}

export async function loadAdminAddOns(): Promise<AdminAddOn[]> {
  const rows = await listAddOnRows();
  const cards = await addOnCards(rows);
  return rows.map((row, index) => ({ ...cards[index], seedKey: row.seedKey, promoted: row.promoted, audience: row.audience }));
}

async function findAddOn(id: string) {
  const rows = await platformDb().select().from(schema.addOns).where(eq(schema.addOns.id, id)).limit(1);
  if (!rows[0]) throw new OutreachError("That add-on no longer exists.");
  return rows[0];
}

export async function setAddOnPromoted(actor: Viewer, id: string, promoted: boolean) {
  superAdminOnly(actor);
  const addOn = await findAddOn(id);
  await platformDb().update(schema.addOns).set({ promoted, updatedByUserId: actor.userId, updatedAt: new Date() }).where(eq(schema.addOns.id, id));
  await recordAudit({
    actorUserId: actor.userId,
    action: "addon.switched",
    targetType: "add_on",
    targetId: id,
    metadata: { name: addOn.name, before: addOn.promoted, after: promoted },
  });
}

export async function setAddOnAudience(actor: Viewer, id: string, audience: AddOnAudience) {
  superAdminOnly(actor);
  const addOn = await findAddOn(id);
  await platformDb().update(schema.addOns).set({ audience, updatedByUserId: actor.userId, updatedAt: new Date() }).where(eq(schema.addOns.id, id));
  await recordAudit({
    actorUserId: actor.userId,
    action: "addon.audience_set",
    targetType: "add_on",
    targetId: id,
    metadata: { name: addOn.name, before: addOn.audience, after: audience },
  });
}

export type AddOnImages = {
  logo?: File | null;
  picture?: File | null;
  removeLogo?: boolean;
  removePicture?: boolean;
};

/** Adds an add-on (no id) or edits one. A new one goes at the end of the list, switched on for every chair who has joined. */
export async function saveAddOn(actor: Viewer, id: string | null, input: AddOnInput, images: AddOnImages = {}): Promise<string> {
  superAdminOnly(actor);
  const clean = addOnSchema.parse(input);
  const existing = id ? await findAddOn(id) : null;
  const upload = async (file: File | null | undefined, purpose: "addon_logo" | "addon_picture") =>
    file && file.size > 0 ? (await saveUpload({ siteId: null, purpose, file, uploadedByUserId: actor.userId })).id : null;
  const logoFileId = await upload(images.logo, "addon_logo");
  const pictureFileId = await upload(images.picture, "addon_picture");

  const images_ = {
    ...(logoFileId ? { logoFileId } : images.removeLogo ? { logoFileId: null } : {}),
    // A new picture, or none, replaces the one shipped with the app too.
    ...(pictureFileId ? { pictureFileId, picturePath: null } : images.removePicture ? { pictureFileId: null, picturePath: null } : {}),
  };
  const db = platformDb();
  let savedId: string;
  if (existing) {
    await db
      .update(schema.addOns)
      .set({ ...clean, ...images_, updatedByUserId: actor.userId, updatedAt: new Date() })
      .where(eq(schema.addOns.id, existing.id));
    savedId = existing.id;
  } else {
    const [{ last }] = await db.select({ last: max(schema.addOns.sort) }).from(schema.addOns);
    const created = await db
      .insert(schema.addOns)
      .values({ ...clean, ...images_, promoted: true, audience: "joined", sort: (last ?? 0) + 10, updatedByUserId: actor.userId })
      .returning({ id: schema.addOns.id });
    savedId = created[0].id;
  }
  await recordAudit({
    actorUserId: actor.userId,
    action: existing ? "addon.updated" : "addon.created",
    targetType: "add_on",
    targetId: savedId,
    metadata: {
      name: clean.name,
      link: clean.link,
      logo: logoFileId ? "replaced" : images.removeLogo ? "removed" : "kept",
      picture: pictureFileId ? "replaced" : images.removePicture ? "removed" : "kept",
    },
  });
  return savedId;
}
