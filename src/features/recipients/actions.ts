"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { uuid } from "@/features/leads/rules";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { logError } from "@/server/log";
import { joinNames } from "./rules";
import { answerRecipientOffer, OfferError, type OfferKind } from "./store";

/**
 * The answer to "send these pages' requests to the new co-chair too?" on
 * the Group meeting pages and Events screens. Each proves again, on the
 * server, that the caller may edit that screen's pages and that its
 * feature is on.
 */

export type OfferState = { ok: boolean; message?: string };

const input = z.object({
  memberId: uuid,
  pageIds: z.array(uuid).min(1).max(100),
  answer: z.enum(["added", "left"]),
});

async function answer(kind: OfferKind, slug: string, values: unknown): Promise<OfferState> {
  try {
    const context: SiteContext = await assertSiteAccess(z.string().min(1).max(63).parse(slug), kind === "meeting" ? "meetings.edit" : "events.edit");
    const parsed = input.safeParse(values);
    if (!parsed.success) return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
    const done = await answerRecipientOffer({ site: context.site, kind, ...parsed.data, actorUserId: context.viewer.userId });
    revalidatePath(`/dashboard/${context.site.slug}/${kind === "meeting" ? "meetings" : "events"}`, "layout");
    if (parsed.data.answer === "left") return { ok: true, message: "Done. Nothing was changed." };
    const pages = joinNames(done.pages, "and");
    return {
      ok: true,
      message:
        kind === "meeting"
          ? `Done. ${done.name} now gets the guest requests from ${pages}, and the form names them.`
          : `Done. ${done.name} now hosts ${pages} and gets their sign-ups.`,
    };
  } catch (error) {
    if (error instanceof OfferError || error instanceof NotAllowedError) return { ok: false, message: error.message };
    logError("A recipient answer failed", error);
    return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
  }
}

/** On Group meeting pages: add the person to the pages' "Send requests to", or leave the pages as they are. */
export async function answerMeetingOfferAction(slug: string, values: unknown): Promise<OfferState> {
  return answer("meeting", slug, values);
}

/** On Events: add the person to the events' hosts, or leave the events as they are. */
export async function answerEventOfferAction(slug: string, values: unknown): Promise<OfferState> {
  return answer("event", slug, values);
}
