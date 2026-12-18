"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { CopyIcon, Eye } from "@/features/speakers/parts";
import { approveChangesAction, discardChangesAction } from "./actions";

/** "Your page": whether it is live, its address, and Copy link. */
export function YourPageCard(props: { title: string; live: boolean; address: string; url: string; note?: string }) {
  const [copied, setCopied] = useState("");
  return (
    <section className="card" aria-labelledby="yp-h">
      <div className="ap-page-head">
        <h2 className="h2" id="yp-h">
          {props.title}
        </h2>
        <span className={props.live ? "pill pill-ok" : "pill"}>{props.live ? "Live" : "Not live yet"}</span>
      </div>
      <div className="ap-page-address">{props.address}</div>
      {props.note ? <p className="help">{props.note}</p> : null}
      <div className="ap-page-copy">
        <button
          type="button"
          className="btn"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(props.url);
              setCopied("Copied.");
            } catch {
              setCopied("Select the address and copy it.");
            }
          }}
        >
          <CopyIcon /> Copy link
        </button>
        <span role="status" className={copied ? "help" : "sr-only"}>
          {copied}
        </span>
      </div>
    </section>
  );
}

type Decision = { ok: boolean; text: string } | null;
const DecisionContext = createContext<{ decision: Decision; setDecision: (decision: Decision) => void } | null>(null);

/**
 * Remembers what the chair decided about an advisor's changes. It sits
 * outside the form on purpose: approving changes what is stored, so the
 * form starts again from it, and the confirmation has to outlast that.
 */
export function ReviewDecision(props: { children: ReactNode }) {
  const [decision, setDecision] = useState<Decision>(null);
  return <DecisionContext.Provider value={{ decision, setDecision }}>{props.children}</DecisionContext.Provider>;
}

/**
 * The chair's review of what an advisor sent: what changed, a preview, and
 * approve or discard. Once nothing is waiting it shows what was decided,
 * so the chair is told it worked after the card has gone.
 */
export function ReviewPanel(props: {
  siteSlug: string;
  advisorId: string;
  name: string;
  pending: { parts: string[]; sentOn: string } | null;
  previewHref: string;
}) {
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState<Decision>(null);
  const kept = useContext(DecisionContext);
  const message = kept ? kept.decision : own;
  const setMessage = kept ? kept.setDecision : setOwn;
  const decide = async (approve: boolean) => {
    if (!approve && !window.confirm(`Discard the changes ${props.name} sent? Their page stays as it is.`)) return;
    setBusy(true);
    const result = approve ? await approveChangesAction(props.siteSlug, props.advisorId) : await discardChangesAction(props.siteSlug, props.advisorId);
    setMessage({ ok: result.ok, text: result.message ?? (result.ok ? "Done." : "Not changed.") });
    setBusy(false);
  };
  if (!props.pending) {
    return message?.ok ? (
      <p role="status" className="notice">
        {message.text}
      </p>
    ) : null;
  }
  // What was decided last time belongs to the changes that have gone: only a refusal is about these.
  const refusal = message && !message.ok ? message.text : "";
  return (
    <section className="card ap-review" aria-labelledby="rv-h">
      <h2 className="h2" id="rv-h">
        Changes to review
      </h2>
      <p className="help">
        {props.name} sent changes{props.pending.sentOn ? ` on ${props.pending.sentOn}` : ""}. They show on their page once you approve them.
      </p>
      {props.pending.parts.length > 0 ? (
        <ul>
          {props.pending.parts.map((part) => (
            <li key={part}>{part}</li>
          ))}
        </ul>
      ) : null}
      <div className="ap-review-actions">
        <a className="btn" href={props.previewHref} target="_blank" rel="noopener">
          <Eye /> Preview the changes
        </a>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void decide(true)}>
          Approve changes
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => void decide(false)}>
          Discard changes
        </button>
      </div>
      <p role="alert" className={refusal ? "form-error" : "sr-only"}>
        {refusal}
      </p>
    </section>
  );
}
