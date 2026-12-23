"use server";

import { z } from "zod";
import { assertSiteAccess, NotAllowedError } from "@/server/auth/guards";
import { askAboutUpgrading, UPGRADE_FAILED, type UpgradeAsk } from "@/server/account-levels";
import { askAboutAddOn, ASK_FAILED, type AskResult } from "./ask";
import { logError } from "@/server/log";

const input = z.object({ site: z.string().min(1).max(80), addOnId: z.uuid() });

/** "Ask about this" on a card. Whoever may open the Add-ons page may ask. */
export async function askAboutAddOnAction(site: string, addOnId: string): Promise<AskResult> {
  try {
    const parsed = input.parse({ site, addOnId });
    const context = await assertSiteAccess(parsed.site, "addons.view");
    return await askAboutAddOn(context, parsed.addOnId);
  } catch (error) {
    if (error instanceof NotAllowedError) return { ok: false, message: error.message };
    if (error instanceof z.ZodError) return { ok: false, message: ASK_FAILED };
    logError("Ask about this failed", error);
    return { ok: false, message: ASK_FAILED };
  }
}

/** "Ask about upgrading" on a free chair's Add-ons page. */
export async function askAboutUpgradingAction(site: string): Promise<UpgradeAsk> {
  try {
    const context = await assertSiteAccess(z.string().min(1).max(80).parse(site), "addons.view");
    return await askAboutUpgrading(context);
  } catch (error) {
    if (error instanceof NotAllowedError) return { ok: false, message: error.message };
    if (!(error instanceof z.ZodError)) logError("Ask about upgrading failed", error);
    return { ok: false, message: UPGRADE_FAILED };
  }
}
