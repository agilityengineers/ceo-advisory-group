"use server";

import { z } from "zod";
import { assertSiteAccess, NotAllowedError } from "@/server/auth/guards";
import { askAboutUpgrading, UPGRADE_FAILED, type UpgradeAsk } from "@/server/account-levels";
import { billingPage, BillingError, startCheckout } from "@/server/billing";
import { PaymentsError } from "@/server/services/payments";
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

export type PayResult = { ok: true; url: string } | { ok: false; message: string };

const PAY_FAILED = "That could not be started. Nothing was charged. Try again in a few minutes.";
function payFailed(error: unknown): PayResult {
  if (error instanceof NotAllowedError || error instanceof BillingError || error instanceof PaymentsError) return { ok: false, message: error.message };
  if (!(error instanceof z.ZodError)) logError("Starting a payment failed", error);
  return { ok: false, message: PAY_FAILED };
}

/** "Choose <plan>": the address of the page on Stripe where the chair pays. Nothing is charged here. */
export async function choosePlanAction(site: string, planId: string): Promise<PayResult> {
  try {
    const context = await assertSiteAccess(z.string().min(1).max(80).parse(site), "addons.view");
    return { ok: true, url: await startCheckout(context, { planId: z.uuid().parse(planId) }) };
  } catch (error) {
    return payFailed(error);
  }
}

/** "Add to my account" on an add-on that has a price. */
export async function buyAddOnAction(site: string, addOnId: string): Promise<PayResult> {
  try {
    const context = await assertSiteAccess(z.string().min(1).max(80).parse(site), "addons.view");
    return { ok: true, url: await startCheckout(context, { addOnId: z.uuid().parse(addOnId) }) };
  } catch (error) {
    return payFailed(error);
  }
}

/** "Manage billing": Stripe's own page for the card, the invoices and cancelling. */
export async function manageBillingAction(site: string): Promise<PayResult> {
  try {
    const context = await assertSiteAccess(z.string().min(1).max(80).parse(site), "addons.view");
    return { ok: true, url: await billingPage(context) };
  } catch (error) {
    return payFailed(error);
  }
}
