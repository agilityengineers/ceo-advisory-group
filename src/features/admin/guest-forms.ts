import "server-only";
import { asc, eq } from "drizzle-orm";
import { industriesFrom } from "@/features/industries/rules";
import { readGuestForm, type GuestFormDefaults } from "@/features/meetings/rules";
import { recordAudit } from "@/server/audit";
import { platformDb, schema } from "@/server/db/client";
import { loadIndustries } from "@/server/industries";

/**
 * The super admin's side of the guest form and the industry list: the
 * fields each meeting type's new pages start with, and the one industry
 * list the platform offers. The callers have proved the viewer is the
 * super admin.
 */

export type GuestFormRow = {
  programId: string;
  programName: string;
  /** False where the type never asks for annual revenue. */
  askRevenue: boolean;
  form: GuestFormDefaults;
};

export async function loadGuestForms(): Promise<GuestFormRow[]> {
  const rows = await platformDb().select().from(schema.programs).orderBy(asc(schema.programs.sort));
  return rows.map((row) => ({ programId: row.id, programName: row.name, askRevenue: row.askRevenue, form: readGuestForm(row.guestForm) }));
}

/** Changes the guest form new pages of one type start with. Pages already made keep their own. */
export async function saveGuestForm(input: { programId: string; form: GuestFormDefaults; actorUserId: string }): Promise<boolean> {
  return platformDb().transaction(async (tx) => {
    const updated = await tx
      .update(schema.programs)
      .set({ guestForm: input.form, updatedAt: new Date() })
      .where(eq(schema.programs.id, input.programId))
      .returning({ id: schema.programs.id });
    if (updated.length === 0) return false;
    await recordAudit({ actorUserId: input.actorUserId, action: "program.guest_form_set", targetType: "program", targetId: input.programId, metadata: input.form }, tx);
    return true;
  });
}

export { loadIndustries };

/**
 * Replaces the industry list with the one typed, one per line, in that
 * order. What people already chose is kept as they chose it.
 */
export async function saveIndustries(input: { typed: string; actorUserId: string }): Promise<string[]> {
  const names = industriesFrom(input.typed);
  await platformDb().transaction(async (tx) => {
    await tx.delete(schema.industries);
    if (names.length > 0) await tx.insert(schema.industries).values(names.map((name, sort) => ({ name, sort })));
    await recordAudit({ actorUserId: input.actorUserId, action: "industries.set", metadata: { count: names.length } }, tx);
  });
  return names;
}
