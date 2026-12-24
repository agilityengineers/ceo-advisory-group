"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { LEVEL_LABEL } from "@/features/access/levels";
import {
  addPlanAction,
  attachStripeAction,
  checkWithStripeAction,
  detachSubscriptionAction,
  removePlanAction,
  savePlanAction,
  setAddOnChoiceAction,
  setAddOnPriceAction,
  type BillingResult,
} from "./actions";
import type { AddOnPriceView, BillingView, PlanView, SiteAccountView } from "./store";
import "./billing.css";

/** Runs one change, says what came of it, and reads the screen again. */
function useChange() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<BillingResult | null>(null);
  const run = (work: () => Promise<BillingResult>, then?: () => void) => {
    setSaid(null);
    startTransition(async () => {
      const result = await work();
      setSaid(result);
      if (result.ok) {
        then?.();
        router.refresh();
      }
    });
  };
  return { pending, said, run };
}

function Said({ said }: { said: BillingResult | null }) {
  const lines = said ? [said.message, ...Object.values(said.errors ?? {})].filter((line, index, all) => all.indexOf(line) === index) : [];
  return (
    <p role={said && !said.ok ? "alert" : "status"} className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
      {lines.join(" ")}
    </p>
  );
}

const HELD: Record<string, string> = { plan: "Their plan includes it", bought: "They pay for it", given: "Included by you", held_back: "Held back by you", none: "They do not have it" };

/**
 * Super admin, Plans & billing: the plans on offer, what each includes,
 * what an add-on costs by itself, and each chair's account. There is no
 * drawing for this screen: it is built from the parts All chair sites is
 * drawn with.
 */
export function BillingScreen({ view }: { view: BillingView }) {
  return (
    <>
      <section className="card" aria-labelledby="bl-stripe-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="bl-stripe-h">
          Stripe
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          Prices are made in Stripe, and chairs pay on Stripe&apos;s own page. This screen only says which prices are on offer here. A price in Stripe never changes: to
          charge a different amount, make a new price in Stripe and add it here.
        </p>
        <p className="bl-status">
          <span className={view.ready ? "pill pill-ok" : "pill pill-warn"}>{view.ready ? "Connected" : "Not connected"}</span>
        </p>
        {view.ready ? (
          <p className="help">
            Stripe sends its messages to <span className="break-all bl-code">{view.webhookAddress}</span>
          </p>
        ) : (
          <p className="help" style={{ maxWidth: 860 }}>
            Nothing can be bought yet. Add <span className="bl-code">STRIPE_SECRET_KEY</span> and <span className="bl-code">STRIPE_WEBHOOK_SECRET</span> to the app&apos;s
            Secrets, with a Stripe webhook that sends to <span className="break-all bl-code">{view.webhookAddress}</span>. Until then you set each chair&apos;s level by
            hand on All chair sites.
          </p>
        )}
      </section>

      <Plans plans={view.plans} addOns={view.addOns} />
      <AddOnPrices addOns={view.addOns} />

      <section className="card card-gap" aria-labelledby="bl-sites-h">
        <h2 className="h2" id="bl-sites-h">
          Chair accounts
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          What each chair site pays for, and your own word on each add-on. A chair who paid another way can be tied to their Stripe subscription here, and the account
          then follows it. Levels themselves are on All chair sites: a level you set by hand is never changed by a payment that ends.
        </p>
        {view.sites.length === 0 ? <p className="prose">There are no chair sites yet.</p> : view.sites.map((site) => <SiteAccount key={site.siteId} site={site} addOns={view.addOns} />)}
      </section>
    </>
  );
}

function Plans({ plans, addOns }: { plans: PlanView[]; addOns: AddOnPriceView[] }) {
  const { pending, said, run } = useChange();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [priceId, setPriceId] = useState("");
  return (
    <section className="card card-gap" aria-labelledby="bl-plans-h">
      <h2 className="h2" id="bl-plans-h">
        Plans
      </h2>
      <p className="help" style={{ maxWidth: 860 }}>
        A plan is what a chair enrols in. Tick the add-ons a plan includes: a chair on that plan has them at no further cost. An add-on that is not ticked is paid for
        by itself, if it has a price below.
      </p>
      {plans.length === 0 ? <p className="prose">No plans yet. Add the first one below.</p> : plans.map((plan) => <PlanCard key={`${plan.id}:${plan.addOnIds.join(",")}:${plan.offered}`} plan={plan} addOns={addOns} />)}

      <h3 className="lbl" style={{ marginTop: 18 }}>
        Add a plan
      </h3>
      <div className="bl-add">
        <div>
          <label className="lbl" htmlFor="bl-new-name">
            Plan name
          </label>
          <input id="bl-new-name" className="field" type="text" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} aria-invalid={said?.errors?.name ? true : undefined} />
        </div>
        <div>
          <label className="lbl" htmlFor="bl-new-price">
            Stripe price id
          </label>
          <input
            id="bl-new-price"
            className="field"
            type="text"
            placeholder="price_..."
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={priceId}
            onChange={(event) => setPriceId(event.target.value)}
            aria-invalid={said?.errors?.priceId ? true : undefined}
          />
        </div>
        <div className="bl-wide">
          <label className="lbl" htmlFor="bl-new-note">
            A sentence about it
          </label>
          <input id="bl-new-note" className="field" type="text" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          onClick={() =>
            run(
              () => addPlanAction({ name, note, priceId, givesFullAccount: true }),
              () => {
                setName("");
                setNote("");
                setPriceId("");
              },
            )
          }
        >
          Add plan
        </button>
      </div>
      <Said said={said} />
    </section>
  );
}

function PlanCard({ plan, addOns }: { plan: PlanView; addOns: AddOnPriceView[] }) {
  const { pending, said, run } = useChange();
  const [name, setName] = useState(plan.name);
  const [note, setNote] = useState(plan.note);
  const [offered, setOffered] = useState(plan.offered);
  const [full, setFull] = useState(plan.givesFullAccount);
  const [addOnIds, setAddOnIds] = useState(plan.addOnIds);
  const id = `bl-plan-${plan.id}`;
  return (
    <div className="bl-plan" role="group" aria-labelledby={`${id}-h`} data-plan={plan.name}>
      <div className="bl-head">
        <h3 className="bl-name" id={`${id}-h`}>
          {plan.name}
        </h3>
        <span className="bl-price">{plan.price}</span>
        <span className={plan.offered ? "pill pill-ok" : "pill"}>{plan.offered ? "On offer" : "Not on offer"}</span>
      </div>
      <p className="help break-all">{plan.priceId}</p>
      <div className="form-grid" style={{ marginTop: 10 }}>
        <div>
          <label className="lbl" htmlFor={`${id}-name`}>
            Plan name
          </label>
          <input id={`${id}-name`} className="field" type="text" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </div>
        <div>
          <label className="lbl" htmlFor={`${id}-note`}>
            A sentence about it
          </label>
          <input id={`${id}-note`} className="field" type="text" maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
        </div>
      </div>
      <fieldset className="bl-ticks">
        <legend className="lbl">Add-ons this plan includes</legend>
        {addOns.length === 0 ? <p className="help">There are no add-ons yet.</p> : null}
        {addOns.map((addOn) => (
          <label key={addOn.addOnId} className="bl-tick">
            <input
              type="checkbox"
              checked={addOnIds.includes(addOn.addOnId)}
              onChange={(event) => setAddOnIds((all) => (event.target.checked ? [...all, addOn.addOnId] : all.filter((one) => one !== addOn.addOnId)))}
            />{" "}
            {addOn.name}
          </label>
        ))}
      </fieldset>
      <label className="bl-tick">
        <input type="checkbox" checked={full} onChange={(event) => setFull(event.target.checked)} /> Gives a full account
      </label>
      <label className="bl-tick">
        <input type="checkbox" checked={offered} onChange={(event) => setOffered(event.target.checked)} /> On offer to chairs
      </label>
      <div className="bl-actions">
        <button type="button" className="btn btn-primary" disabled={pending} aria-label={`Save ${plan.name}`} onClick={() => run(() => savePlanAction(plan.id, { name, note, offered, givesFullAccount: full, addOnIds }))}>
          Save
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending}
          aria-label={`Remove plan: ${plan.name}`}
          onClick={() => {
            if (window.confirm(`Remove ${plan.name}? Chairs can no longer choose it.`)) run(() => removePlanAction(plan.id));
          }}
        >
          Remove plan
        </button>
      </div>
      <Said said={said} />
    </div>
  );
}

function AddOnPrices({ addOns }: { addOns: AddOnPriceView[] }) {
  return (
    <section className="card card-gap" aria-labelledby="bl-addons-h">
      <h2 className="h2" id="bl-addons-h">
        Add-on prices
      </h2>
      <p className="help" style={{ maxWidth: 860 }}>
        An add-on with a price can be added by a chair from their Add-ons screen, and paid for by itself. One with no price is listed only, with Ask about this, as
        before. Add-ons themselves are kept on Chair outreach.
      </p>
      {addOns.length === 0 ? (
        <p className="prose">There are no add-ons yet.</p>
      ) : (
        <div className="t-scroll">
          <table className="t" style={{ minWidth: 620 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "28%" }}>
                  Add-on
                </th>
                <th scope="col" style={{ width: "22%" }}>
                  Price
                </th>
                <th scope="col">Stripe price id</th>
              </tr>
            </thead>
            <tbody>
              {addOns.map((addOn) => (
                <AddOnPriceRow key={`${addOn.addOnId}:${addOn.priceId ?? ""}`} addOn={addOn} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function AddOnPriceRow({ addOn }: { addOn: AddOnPriceView }) {
  const { pending, said, run } = useChange();
  const [priceId, setPriceId] = useState(addOn.priceId ?? "");
  return (
    <tr data-add-on={addOn.name}>
      <th scope="row">
        <div className="row-title">{addOn.name}</div>
      </th>
      <td>
        <div className="cell-text">{addOn.price ?? "Listed only"}</div>
      </td>
      <td>
        <div className="bl-inline">
          <input
            className="field"
            type="text"
            placeholder="price_..."
            aria-label={`Stripe price id for ${addOn.name}`}
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            value={priceId}
            onChange={(event) => setPriceId(event.target.value)}
            aria-invalid={said?.errors?.priceId ? true : undefined}
          />
          <button type="button" className="btn" disabled={pending} aria-label={`Save price: ${addOn.name}`} onClick={() => run(() => setAddOnPriceAction(addOn.addOnId, priceId))}>
            Save price
          </button>
        </div>
        <Said said={said} />
      </td>
    </tr>
  );
}

function SiteAccount({ site, addOns }: { site: SiteAccountView; addOns: AddOnPriceView[] }) {
  const { pending, said, run } = useChange();
  const [stripeId, setStripeId] = useState("");
  const id = `bl-site-${site.siteId}`;
  return (
    <details className="bl-site" data-site={site.name}>
      <summary>
        <span className="bl-site-name">{site.name}</span>
        <span className="bl-site-facts">
          {LEVEL_LABEL[site.level]}
          {site.level === "paid" ? (site.levelBy === "payment" ? ", by payment" : ", set by hand") : ""}
          {site.plan ? ` · ${site.plan}` : ""}
        </span>
      </summary>
      <p className="help break-all">{site.address}</p>

      <h3 className="lbl">What they pay for</h3>
      {site.subscriptions.length === 0 ? (
        <p className="help">Nothing through Stripe.</p>
      ) : (
        <ul className="bl-subs">
          {site.subscriptions.map((one) => (
            <li key={one.id}>
              <div>
                <div className="row-title">{one.what}</div>
                <div className="row-note break-all">
                  {one.note}
                  {one.ends ? (one.cancelling ? `, ends ${one.ends}` : `, paid until ${one.ends}`) : ""}
                  {one.byHand ? " · attached by you" : ""} · {one.id}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-small"
                disabled={pending}
                aria-label={`Detach ${one.id}`}
                onClick={() => {
                  if (window.confirm("Detach this subscription from the chair site? Nothing changes in Stripe: they are still charged until it is cancelled there.")) run(() => detachSubscriptionAction(site.siteId, one.id));
                }}
              >
                Detach
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="bl-inline" style={{ marginTop: 10 }}>
        <div style={{ flex: "1 1 260px" }}>
          <label className="lbl" htmlFor={`${id}-attach`}>
            Attach a Stripe subscription or customer
          </label>
          <input id={`${id}-attach`} className="field" type="text" placeholder="sub_... or cus_..." autoCapitalize="none" autoComplete="off" spellCheck={false} value={stripeId} onChange={(event) => setStripeId(event.target.value)} />
        </div>
        <button type="button" className="btn" disabled={pending} aria-label={`Attach to ${site.name}`} onClick={() => run(() => attachStripeAction(site.siteId, stripeId), () => setStripeId(""))}>
          Attach
        </button>
        {site.subscriptions.length > 0 ? (
          <button type="button" className="btn" disabled={pending} aria-label={`Check with Stripe: ${site.name}`} onClick={() => run(() => checkWithStripeAction(site.siteId))}>
            Check with Stripe
          </button>
        ) : null}
      </div>

      {addOns.length > 0 ? (
        <>
          <h3 className="lbl" style={{ marginTop: 14 }}>
            Add-ons
          </h3>
          <div className="t-scroll">
            <table className="t" style={{ minWidth: 520 }}>
              <thead>
                <tr>
                  <th scope="col">Add-on</th>
                  <th scope="col">As things stand</th>
                  <th scope="col">Your word</th>
                </tr>
              </thead>
              <tbody>
                {addOns.map((addOn) => {
                  const mine = site.addOns.find((one) => one.addOnId === addOn.addOnId);
                  return (
                    <tr key={addOn.addOnId}>
                      <th scope="row">
                        <div className="row-title">{addOn.name}</div>
                      </th>
                      <td>
                        <div className="cell-text">{HELD[mine?.held ?? "none"]}</div>
                      </td>
                      <td>
                        <select className="field" aria-label={`${addOn.name} for ${site.name}`} value={mine?.choice ?? "plan"} disabled={pending} onChange={(event) => run(() => setAddOnChoiceAction(site.siteId, addOn.addOnId, event.target.value))}>
                          <option value="plan">As they pay for it</option>
                          <option value="include">Included, at no cost</option>
                          <option value="hold">Held back</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <Said said={said} />
    </details>
  );
}
