"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { BoardResult } from "@/features/leads/actions";
import { LeadsError, loadBoard, loadPerson } from "@/features/leads/store";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { logError } from "@/server/log";
import { findMainSite } from "@/server/tenancy/sites";
import { sendToChair, SendToChairError } from "./store";

/**
 * "Send to a chair" on the main site's Guests & leads board. Only the
 * super admin may move a person from one site to another, so this proves
 * the caller is the super admin before anything else, and the store
 * checks again. The store also refuses while the main site's switch for
 * it is off, as it starts. The answer carries the main board as it now
 * stands.
 */
export async function sendToChairAction(leadId: string, siteId: string): Promise<BoardResult> {
  try {
    const viewer = await assertSuperAdmin();
    const input = z.object({ leadId: z.uuid(), siteId: z.uuid() }).parse({ leadId, siteId });
    const sent = await sendToChair(viewer, input);
    const main = await findMainSite();
    if (!main) return { ok: true, message: `Sent to ${sent.chairs}.` };
    revalidatePath(`/dashboard/${main.slug}/leads`);
    return {
      ok: true,
      message: `Sent to ${sent.chairs}. They are on that chair's Guests & leads board now, and the chair's team has been told.`,
      board: await loadBoard(main.id),
      person: await loadPerson(main.id, input.leadId),
    };
  } catch (error) {
    if (error instanceof SendToChairError || error instanceof LeadsError || error instanceof NotAllowedError) return { ok: false, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, message: "Choose a chair first." };
    logError("Sending a person to a chair failed", error);
    return { ok: false, message: "Something went wrong and nobody was sent. Try again." };
  }
}
