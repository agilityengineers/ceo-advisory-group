"use client";

import { useState } from "react";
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

/** The chair's review of what an advisor sent: what changed, a preview, and approve or discard. */
export function ReviewPanel(props: { siteSlug: string; advisorId: string; name: string; parts: string[]; sentOn: string; previewHref: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const decide = async (approve: boolean) => {
    if (!approve && !window.confirm(`Discard the changes ${props.name} sent? Their page stays as it is.`)) return;
    setBusy(true);
    const result = approve ? await approveChangesAction(props.siteSlug, props.advisorId) : await discardChangesAction(props.siteSlug, props.advisorId);
    setMessage({ ok: result.ok, text: result.message ?? (result.ok ? "Done." : "Not changed.") });
    setBusy(false);
  };
  return (
    <section className="card ap-review" aria-labelledby="rv-h">
      <h2 className="h2" id="rv-h">
        Changes to review
      </h2>
      <p className="help">
        {props.name} sent changes{props.sentOn ? ` on ${props.sentOn}` : ""}. They show on their page once you approve them.
      </p>
      {props.parts.length > 0 ? (
        <ul>
          {props.parts.map((part) => (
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
      <p role={message && !message.ok ? "alert" : "status"} className={message ? (message.ok ? "help" : "form-error") : "sr-only"}>
        {message?.text ?? ""}
      </p>
    </section>
  );
}
