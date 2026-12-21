"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { SlackIntegration, type SlackCardView } from "@/features/slack/SlackIntegration";
import { connectIntegrationAction, disconnectIntegrationAction, type ActionResult } from "./actions";

/** One integration as the card shows it. It never carries a key, only its last four characters. */
export type IntegrationCardItem = {
  key: string;
  name: string;
  description: string;
  credentialLabel: string | null;
  credentialHelp: string | null;
  isAddon: boolean;
  state: "not_available" | "coming_soon" | "not_connected" | "connected";
  lastFour: string | null;
  /** "March 3, 2026", worked out on the server. */
  connectedOn: string | null;
};

const Lock = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

const PILL: Record<IntegrationCardItem["state"], { label: string; className: string }> = {
  not_available: { label: "Not available", className: "pill pill-warn" },
  coming_soon: { label: "Coming soon", className: "pill" },
  not_connected: { label: "Not connected", className: "pill" },
  connected: { label: "Connected", className: "pill pill-ok" },
};

function Integration(props: {
  slug: string;
  item: IntegrationCardItem;
  mayManageKeys: boolean;
  addOnsHref: string | null;
}) {
  const { item, slug } = props;
  const [open, setOpen] = useState(false);
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldId = `in-${item.key}`;
  const pill = PILL[item.state];

  function testAndSave() {
    setResult(null);
    startTransition(async () => {
      const outcome = await connectIntegrationAction(slug, item.key, secret);
      setResult(outcome);
      if (outcome.ok) {
        setOpen(false);
        setSecret("");
      }
    });
  }

  function disconnect() {
    if (!window.confirm(`Disconnect ${item.name}? Its key will be removed from your site.`)) return;
    setResult(null);
    startTransition(async () => {
      setResult(await disconnectIntegrationAction(slug, item.key));
      setOpen(false);
    });
  }

  const form = (
    <div style={{ marginTop: 12 }}>
      <label className="lbl" htmlFor={fieldId}>
        {item.credentialLabel}
      </label>
      <input
        id={fieldId}
        className="field"
        type="password"
        autoComplete="off"
        value={secret}
        onChange={(event) => setSecret(event.target.value)}
        aria-describedby={`${fieldId}-help ${fieldId}-status`}
        aria-invalid={result && !result.ok ? true : undefined}
      />
      <p className="help" id={`${fieldId}-help`}>
        {item.credentialHelp}
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={pending || !secret.trim()} onClick={testAndSave}>
          {pending ? "Testing the key" : "Test and save"}
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() => {
            setOpen(false);
            setSecret("");
            setResult(null);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  return (
    <div className="integration" data-integration={item.key} data-state={item.state}>
      <div className="integration-head">
        <div className="integration-logo" aria-hidden="true">
          {item.name
            .split(/\s+/)
            .map((word) => word[0])
            .join("")
            .slice(0, 3)}
        </div>
        <div style={{ flex: "1 1 0", minWidth: 0 }}>
          <div className="integration-title">
            <h3>{item.name}</h3>
            <span className={pill.className}>{pill.label}</span>
          </div>
          <div className="integration-note">{item.description}</div>
        </div>
      </div>

      {item.state === "not_available" ? (
        <div className="note note-lock">
          <Lock />
          {item.isAddon ? (
            <span>
              {item.name} is an add-on and is not switched on for your site. See{" "}
              {props.addOnsHref ? <Link href={props.addOnsHref}>Add-ons</Link> : "Add-ons"} to ask about it.
            </span>
          ) : (
            <span>
              Not switched on for your site. Your super admin decides which integrations a site can use.
            </span>
          )}
        </div>
      ) : null}

      {item.state === "coming_soon" ? (
        <div className="note note-plain">Switched on for your site. Connecting your account is coming soon.</div>
      ) : null}

      {item.state === "not_connected" ? (
        !props.mayManageKeys ? (
          <div className="note note-plain">Only a chair can connect a service.</div>
        ) : open ? (
          form
        ) : (
          <div style={{ marginTop: 12 }}>
            <button type="button" className="btn" onClick={() => setOpen(true)}>
              Connect {item.name}
            </button>
          </div>
        )
      ) : null}

      {item.state === "connected" ? (
        <div style={{ marginTop: 12 }}>
          <div className="integration-key">
            {item.lastFour ? `Key ending in ${item.lastFour} · connected on ${item.connectedOn}` : `Connected on ${item.connectedOn}`}
          </div>
          {!props.mayManageKeys ? null : open ? (
            form
          ) : (
            <div className="btn-row">
              <button type="button" className="btn" disabled={pending} onClick={() => setOpen(true)}>
                Replace key
              </button>
              <button type="button" className="btn" disabled={pending} onClick={disconnect}>
                Disconnect
              </button>
            </div>
          )}
        </div>
      ) : null}

      <p
        role={result && !result.ok ? "alert" : "status"}
        id={`${fieldId}-status`}
        className={result ? (result.ok ? "help" : "form-error") : "sr-only"}
      >
        {result?.message ?? ""}
      </p>
    </div>
  );
}

/** Part 4 of Profile & integrations: one card row per service in the catalogue. */
export function IntegrationsCard(props: {
  slug: string;
  items: IntegrationCardItem[];
  /** A chair, a co-chair or the super admin. Assistants see the state and no controls. */
  mayManageKeys: boolean;
  addOnsHref: string | null;
  /** Slack, while it is switched on for the site. Null means the site has no Slack, and the card says nothing of it. */
  slack: SlackCardView | null;
}) {
  return (
    <section className="card" id="integrations" aria-labelledby="in-h">
      <h2 className="h2" id="in-h">
        4. Integrations
      </h2>
      <p className="help">
        Connect the services you use. You can only connect a service your super admin has switched on for your
        site.
      </p>
      <div style={{ marginTop: 4 }}>
        {props.items.map((item) =>
          item.key === "slack" ? (
            props.slack ? <SlackIntegration key="slack" slug={props.slug} view={props.slack} mayManageKeys={props.mayManageKeys} /> : null
          ) : (
            <Integration
              key={item.key}
              slug={props.slug}
              item={item}
              mayManageKeys={props.mayManageKeys}
              addOnsHref={props.addOnsHref}
            />
          ),
        )}
      </div>
      <p className="help" style={{ marginTop: 12 }}>
        Keys are stored encrypted. Once you save one, only its last four characters are shown.
      </p>
    </section>
  );
}
