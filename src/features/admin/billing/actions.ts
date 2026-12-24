"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { logError } from "@/server/log";
import { PaymentsError } from "@/server/services/payments";
import { addPlan, attachStripe, BillingAdminError, checkWithStripe, detachSubscription, removePlan, savePlan, setAddOnChoice, setAddOnPrice } from "./store";

/** Super admin, Plans & billing. Each action proves the caller is the super admin before it does anything. */

const PAGE = "/admin/billing";
export type BillingResult = { ok: boolean; message: string; errors?: Record<string, string> };

function failed(error: unknown): BillingResult {
  if (error instanceof BillingAdminError) return { ok: false, message: error.message, errors: error.errors };
  if (error instanceof NotAllowedError || error instanceof PaymentsError) return { ok: false, message: error.message };
  if (error instanceof z.ZodError) return { ok: false, message: "Something on the screen is out of date. Refresh the page and try again." };
  logError("A Plans & billing action failed", error);
  return { ok: false, message: "Something went wrong. Nothing was changed. Try again." };
}

async function done(work: () => Promise<string>): Promise<BillingResult> {
  try {
    const message = await work();
    revalidatePath(PAGE);
    return { ok: true, message };
  } catch (error) {
    return failed(error);
  }
}

/** "Add plan". */
export async function addPlanAction(input: { name: string; note: string; priceId: string; givesFullAccount: boolean }): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      const parsed = z.object({ name: z.string().max(200), note: z.string().max(1000), priceId: z.string().max(200), givesFullAccount: z.boolean() }).parse(input);
      await addPlan(viewer, parsed);
      return "Added. Stripe confirmed the price.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** "Save" on one plan. */
export async function savePlanAction(planId: string, input: { name: string; note: string; offered: boolean; givesFullAccount: boolean; addOnIds: string[] }): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      const parsed = z.object({ name: z.string().max(200), note: z.string().max(1000), offered: z.boolean(), givesFullAccount: z.boolean(), addOnIds: z.array(z.uuid()).max(100) }).parse(input);
      await savePlan(viewer, z.uuid().parse(planId), parsed);
      return "Saved.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** "Remove plan". */
export async function removePlanAction(planId: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      await removePlan(viewer, z.uuid().parse(planId));
      return "Removed.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** An add-on's own price: a Stripe price id, or "" to list it only. */
export async function setAddOnPriceAction(addOnId: string, priceId: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      await setAddOnPrice(viewer, z.uuid().parse(addOnId), z.string().max(200).parse(priceId));
      return priceId.trim() ? "Saved. Stripe confirmed the price." : "Saved. It is listed only, with no price.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** One add-on for one chair site: as their plan says, included, or held back. */
export async function setAddOnChoiceAction(siteId: string, addOnId: string, choice: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      await setAddOnChoice(viewer, { siteId: z.uuid().parse(siteId), addOnId: z.uuid().parse(addOnId), choice: z.enum(["plan", "include", "hold"]).parse(choice) });
      return "Saved.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** "Attach": ties a chair site to a Stripe subscription or customer. */
export async function attachStripeAction(siteId: string, stripeId: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      const { attached } = await attachStripe(viewer, { siteId: z.uuid().parse(siteId), stripeId: z.string().max(200).parse(stripeId) });
      return attached === 1 ? "Attached. The account now follows that subscription." : `Attached ${attached} subscriptions. The account now follows them.`;
    });
  } catch (error) {
    return failed(error);
  }
}

/** "Detach". */
export async function detachSubscriptionAction(siteId: string, subscriptionId: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      await detachSubscription(viewer, { siteId: z.uuid().parse(siteId), subscriptionId: z.string().max(200).parse(subscriptionId) });
      return "Detached. Nothing changed in Stripe.";
    });
  } catch (error) {
    return failed(error);
  }
}

/** "Check with Stripe". */
export async function checkWithStripeAction(siteId: string): Promise<BillingResult> {
  try {
    const viewer = await assertSuperAdmin();
    return await done(async () => {
      await checkWithStripe(viewer, z.uuid().parse(siteId));
      return "Checked. This is how Stripe has it now.";
    });
  } catch (error) {
    return failed(error);
  }
}
