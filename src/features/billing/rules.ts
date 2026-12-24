/**
 * Plans and add-ons, as plain rules with no server imports: how a price
 * reads, and what a chair site has given what it pays for, what its plan
 * includes, and what the super admin chose for it.
 */

export type Price = { amount: number; currency: string; every: "day" | "week" | "month" | "year"; everyCount: number };

/** "$795 a month", "$1,497 a month", "$9,540 a year", "$50 every 3 months". */
export function priceLine(price: Price): string {
  const money = new Intl.NumberFormat("en-US", { style: "currency", currency: price.currency.toUpperCase(), minimumFractionDigits: price.amount % 100 === 0 ? 0 : 2 }).format(price.amount / 100);
  return price.everyCount === 1 ? `${money} a ${price.every}` : `${money} every ${price.everyCount} ${price.every}s`;
}

/** Stripe's words for a subscription that is being paid for, or still within what was paid. */
export const LIVE_STATUSES: readonly string[] = ["active", "trialing", "past_due"];

export function isLive(status: string): boolean {
  return LIVE_STATUSES.includes(status);
}

/** What Stripe's word for a subscription means, in a few plain words. */
export function statusNote(status: string): string {
  switch (status) {
    case "active":
      return "Paid";
    case "trialing":
      return "In its trial";
    case "past_due":
      return "A payment failed. Stripe is trying again";
    case "unpaid":
      return "Not paid";
    case "canceled":
      return "Ended";
    case "paused":
      return "Paused";
    case "incomplete":
      return "First payment not finished";
    case "incomplete_expired":
      return "First payment never finished";
    default:
      return status;
  }
}

/** Why a chair site has an add-on, or does not. */
export type AddOnHeld =
  /** Their plan includes it. */
  | "plan"
  /** They pay for it by itself. */
  | "bought"
  /** The super admin included it. */
  | "given"
  /** The super admin holds it back, whatever their plan includes. */
  | "held_back"
  | "none";

export type Holdings = {
  /** The plan they are enrolled in, by id, or null. The first one that gives a full account wins. */
  planId: string | null;
  /** True when a live subscription is for a plan that gives a full account. */
  fullAccount: boolean;
  addOns: Record<string, AddOnHeld>;
};

/**
 * Works out what one chair site has. `subscriptions` are the site's own;
 * only live ones count. The super admin's choice for an add-on comes
 * first, then what is paid for, then what the plan includes.
 */
export function holdingsOf(input: {
  subscriptions: { status: string; priceIds: string[] }[];
  plans: { id: string; stripePriceId: string; givesFullAccount: boolean }[];
  planAddOns: { planId: string; addOnId: string }[];
  addOnPrices: { addOnId: string; stripePriceId: string }[];
  choices: { addOnId: string; included: boolean }[];
  addOnIds: string[];
}): Holdings {
  const paidFor = new Set(input.subscriptions.filter((one) => isLive(one.status)).flatMap((one) => one.priceIds));
  const enrolled = input.plans.filter((plan) => paidFor.has(plan.stripePriceId));
  const plan = enrolled.find((one) => one.givesFullAccount) ?? enrolled[0] ?? null;
  const included = new Set(input.planAddOns.filter((row) => enrolled.some((one) => one.id === row.planId)).map((row) => row.addOnId));
  const bought = new Set(input.addOnPrices.filter((row) => paidFor.has(row.stripePriceId)).map((row) => row.addOnId));
  const addOns: Record<string, AddOnHeld> = {};
  for (const addOnId of input.addOnIds) {
    const choice = input.choices.find((one) => one.addOnId === addOnId);
    addOns[addOnId] = choice ? (choice.included ? "given" : "held_back") : bought.has(addOnId) ? "bought" : included.has(addOnId) ? "plan" : "none";
  }
  return { planId: plan?.id ?? null, fullAccount: enrolled.some((one) => one.givesFullAccount), addOns };
}

/** True for the ways of holding an add-on that mean the chair has it. */
export function hasAddOn(held: AddOnHeld): boolean {
  return held === "plan" || held === "bought" || held === "given";
}

export const HELD_LABEL: Record<AddOnHeld, string> = {
  plan: "Included in your plan",
  bought: "Added to your account",
  given: "Included for you",
  held_back: "",
  none: "",
};
