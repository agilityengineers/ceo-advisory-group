"use client";

import { useState, useTransition } from "react";
import { PAID_ADDS } from "@/features/access/levels";
import type { AccountView } from "@/server/billing";
import { askAboutUpgradingAction, buyAddOnAction, choosePlanAction, manageBillingAction, type PayResult } from "./actions";

/** Goes to Stripe's page, or says in plain words why not. */
function usePay() {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState<string | null>(null);
  const pay = (work: () => Promise<PayResult>) => {
    setProblem(null);
    startTransition(async () => {
      const result = await work();
      if (result.ok) window.location.assign(result.url);
      else setProblem(result.message);
    });
  };
  return { pending, problem, pay };
}

/**
 * "Your account" at the top of Add-ons: the plan a site is on and where
 * its payment stands, or, for a free account, what a full account adds and
 * the plans on offer. Paying happens on Stripe's own page. Not drawn:
 * built from the shared parts.
 */
export function AccountCard({ site, account, said }: { site: string; account: AccountView; said?: { ok: boolean; text: string } | null }) {
  const { pending, problem, pay } = usePay();
  const [asking, startAsking] = useTransition();
  const [asked, setAsked] = useState<{ ok: boolean; message: string } | null>(null);
  const free = account.level === "free";
  // A full account given by hand, with nothing paid for here, has nothing to say.
  if (!free && !account.plan && !account.hasBilling) return said ? <p role="status" className={said.ok ? "notice" : "notice notice-error"}>{said.text}</p> : null;

  return (
    <section className="card ao-upgrade" aria-labelledby="up-h">
      <h2 className="h2" id="up-h">
        Your account
      </h2>
      {said ? (
        <p role="status" className={said.ok ? "notice" : "notice notice-error"}>
          {said.text}
        </p>
      ) : null}

      {account.plan ? (
        <>
          <p className="ao-plan-line">
            <strong>{account.plan.name}</strong>, {account.plan.price}
          </p>
          <p className="help" id="up-note">
            {account.plan.endsOn
              ? `Your plan ends on ${account.plan.endsOn}. Your account then becomes a free one, and everything you made is kept for the day you come back.`
              : account.plan.renewsOn
                ? `Your next payment is on ${account.plan.renewsOn}.`
                : "Your plan is active."}{" "}
            {account.plan.note}
          </p>
        </>
      ) : free ? (
        <>
          <p className="help" id="up-note">
            You have a free account: one page about you and your group, with its request form, and your Guests &amp; leads board. A full account adds:
          </p>
          <ul className="ao-adds">
            {PAID_ADDS.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="help" id="up-note">
          Your account has everything. You pay for the add-ons marked below.
        </p>
      )}

      {free && account.ready && account.plans.length > 0 ? (
        <ul className="ao-plans">
          {account.plans.map((plan) => (
            <li key={plan.id} className="ao-plan" data-plan={plan.name}>
              <h3 className="ao-plan-name">{plan.name}</h3>
              <p className="ao-plan-price">{plan.price}</p>
              {plan.note ? <p className="ao-plan-note">{plan.note}</p> : null}
              <p className="ao-plan-note">
                A full account{plan.includes.length > 0 ? `, with ${plan.includes.join(", ").replace(/, ([^,]*)$/, " and $1")} included` : ""}.
              </p>
              {account.mayBuy ? (
                <button type="button" className="btn btn-primary" disabled={pending} aria-label={`Choose ${plan.name}, ${plan.price}`} onClick={() => pay(() => choosePlanAction(site, plan.id))}>
                  Choose {plan.name}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {free && account.ready && account.plans.length > 0 ? (
        <p className="help">{account.mayBuy ? "You pay on Stripe's own secure page, and can cancel there at any time. No card is ever typed into this dashboard." : "A chair of this site can choose a plan, signed in as themselves."}</p>
      ) : null}

      <div className="ao-account-actions">
        {account.hasBilling && account.mayBuy ? (
          <button type="button" className="btn" disabled={pending} onClick={() => pay(() => manageBillingAction(site))}>
            Manage billing
          </button>
        ) : null}
        {free ? (
          <button type="button" className={account.ready && account.plans.length > 0 ? "btn" : "btn btn-primary"} aria-describedby="up-note" disabled={asking} onClick={() => startAsking(async () => setAsked(await askAboutUpgradingAction(site)))}>
            Ask about upgrading
          </button>
        ) : null}
      </div>
      <p role={problem ? "alert" : "status"} className={problem ? "form-error" : asked ? (asked.ok ? "ao-said ao-said-ok" : "ao-said form-error") : "sr-only"}>
        {problem ?? (asking ? "Sending" : (asked?.message ?? ""))}
      </p>
    </section>
  );
}

/** Under an add-on's own buttons: that the site has it, or what it costs and a way to add it. */
export function AddOnOfferLine({ site, addOnId, name, offer }: { site: string; addOnId: string; name: string; offer: AccountView["addOns"][string] | undefined }) {
  const { pending, problem, pay } = usePay();
  if (!offer || (!offer.label && !offer.price)) return null;
  return (
    <div className="ao-offer">
      {offer.label ? (
        <span className="pill pill-ok">{offer.label}</span>
      ) : (
        <>
          <span className="ao-offer-price">{offer.price}</span>
          {offer.canBuy ? (
            <button type="button" className="btn" disabled={pending} aria-label={`Add to my account: ${name}, ${offer.price}`} onClick={() => pay(() => buyAddOnAction(site, addOnId))}>
              Add to my account
            </button>
          ) : null}
        </>
      )}
      {problem ? (
        <p role="alert" className="form-error">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
