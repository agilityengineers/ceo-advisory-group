"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { addPersonSchema, daysSchema, fieldErrors, stageNameSchema, uuid } from "./rules";
import {
  addNote,
  addPerson,
  addStage,
  bringBack,
  LeadsError,
  loadBoard,
  loadPerson,
  moveLead,
  removeStage,
  renameStage,
  reorderStages,
  setNotAFitDays,
  setNotify,
  setSeatConfirmed,
  type Actor,
  type Board,
  type Person,
} from "./store";
import { logError } from "@/server/log";

/**
 * Guests & leads actions. Each one proves again, on the server, that the
 * caller may work this site's board and that the feature is on. Every
 * answer carries the board as it now stands, so the screen shows exactly
 * what was stored.
 */

export type BoardResult = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  board?: Board;
  person?: Person | null;
};

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function refused(error: unknown): BoardResult {
  if (error instanceof LeadsError || error instanceof NotAllowedError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: error.issues[0]?.message ?? SOMETHING_WRONG };
  logError("A Guests & leads action failed", error);
  return { ok: false, message: SOMETHING_WRONG };
}

async function worker(slug: string): Promise<{ context: SiteContext; siteId: string; actor: Actor }> {
  const context = await assertSiteAccess(z.string().min(1).max(63).parse(slug), "leads.work");
  return { context, siteId: context.site.id, actor: { userId: context.viewer.userId, name: context.viewer.name } };
}

/** Runs one change and answers with the board afterwards. A refusal still carries the board, so the screen can put things back. */
async function change(
  slug: string,
  work: (who: { siteId: string; actor: Actor }) => Promise<{ message?: string; personId?: string } | void>,
): Promise<BoardResult> {
  let siteId: string | null = null;
  try {
    const who = await worker(slug);
    siteId = who.siteId;
    const done = (await work(who)) ?? {};
    revalidatePath(`/dashboard/${who.context.site.slug}/leads`);
    return {
      ok: true,
      message: done.message,
      board: await loadBoard(siteId),
      person: done.personId ? await loadPerson(siteId, done.personId) : undefined,
    };
  } catch (error) {
    const result = refused(error);
    if (siteId) {
      try {
        result.board = await loadBoard(siteId);
      } catch {
        // The message is what matters; the screen keeps what it has.
      }
    }
    return result;
  }
}

export async function loadPersonAction(slug: string, leadId: string): Promise<BoardResult> {
  try {
    const { siteId } = await worker(slug);
    const person = await loadPerson(siteId, uuid.parse(leadId));
    if (!person) return { ok: false, message: "That person is no longer on your board." };
    return { ok: true, person };
  } catch (error) {
    return refused(error);
  }
}

export async function moveLeadAction(slug: string, leadId: string, stageId: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    const id = uuid.parse(leadId);
    const moved = await moveLead(siteId, id, uuid.parse(stageId), actor);
    return { message: moved.moved ? `Moved to ${moved.stage.name}.` : undefined, personId: id };
  });
}

export async function bringBackAction(slug: string, leadId: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    const id = uuid.parse(leadId);
    const stage = await bringBack(siteId, id, actor);
    return { message: `Back on the board, in ${stage.name}.`, personId: id };
  });
}

export async function addNoteAction(slug: string, leadId: string, note: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    const id = uuid.parse(leadId);
    await addNote(siteId, id, z.string().max(4000).parse(note), actor);
    return { message: "Note added.", personId: id };
  });
}

export async function setSeatAction(slug: string, leadId: string, confirmed: boolean): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    const id = uuid.parse(leadId);
    await setSeatConfirmed(siteId, id, z.boolean().parse(confirmed), actor);
    return { message: confirmed ? "Seat confirmed. One guest seat fewer shows on the meeting page." : "Seat no longer confirmed.", personId: id };
  });
}

export async function addPersonAction(slug: string, values: unknown): Promise<BoardResult> {
  const parsed = addPersonSchema.safeParse(values);
  if (!parsed.success) return { ok: false, message: "Nobody was added yet. Check the fields marked below.", errors: fieldErrors(parsed.error) };
  return change(slug, async ({ siteId, actor }) => {
    const made = await addPerson(siteId, parsed.data, actor);
    return { message: `${parsed.data.name} was added to ${made.stage.name}.` };
  });
}

export async function renameStageAction(slug: string, stageId: string, name: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    await renameStage(siteId, uuid.parse(stageId), stageNameSchema.parse(name), actor);
    return { message: "Stage renamed." };
  });
}

export async function addStageAction(slug: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    await addStage(siteId, "New stage", actor);
    return { message: "Stage added. Give it a name." };
  });
}

export async function reorderStagesAction(slug: string, order: string[]): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    await reorderStages(siteId, z.array(uuid).max(40).parse(order), actor);
    return { message: "Stages reordered." };
  });
}

export async function removeStageAction(slug: string, stageId: string): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    await removeStage(siteId, uuid.parse(stageId), actor);
    return { message: "Stage removed." };
  });
}

export async function setDaysAction(slug: string, days: unknown): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    const value = daysSchema.parse(days);
    await setNotAFitDays(siteId, value, actor);
    return { message: `Saved. People leave the board after ${value} ${value === 1 ? "day" : "days"}.` };
  });
}

export async function setNotifyAction(slug: string, memberId: string, on: boolean): Promise<BoardResult> {
  return change(slug, async ({ siteId, actor }) => {
    await setNotify(siteId, uuid.parse(memberId), z.boolean().parse(on), actor);
    return { message: on ? "They will get an email when someone new arrives." : "They will no longer get an email when someone new arrives." };
  });
}
