"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { DomainRecordView, SiteDomainView } from "@/server/domains";
import type { DomainStage } from "@/server/services/domains";
import { Choices } from "@/ui/Choices";
import {
  addDomainRecordsAction,
  checkDomainAction,
  refreshDomainStatusAction,
  removeDomainAction,
  type DomainResult,
} from "./actions";

const STAGE_LABEL: Record<DomainStage, string> = {
  pending_dns: "Pending DNS",
  verifying: "Verifying",
  ssl_issuing: "SSL issuing",
  live: "Live",
  failed: "Needs attention",
};

const STAGE_ORDER: DomainStage[] = ["pending_dns", "verifying", "ssl_issuing", "live"];

function StagePill({ stage }: { stage: DomainStage }) {
  if (stage === "live") return <span className="pill pill-ok">{STAGE_LABEL[stage]}</span>;
  return <span className="pill pill-warn">{STAGE_LABEL[stage]}</span>;
}

function overallStage(records: DomainRecordView[]): DomainStage {
  if (records.length === 0) return "pending_dns";
  if (records.every((r) => r.stage === "live")) return "live";
  if (records.some((r) => r.stage === "failed")) return "failed";
  // Show the furthest active step reached across the records, or earliest pending step.
  if (records.some((r) => r.stage === "ssl_issuing")) return "ssl_issuing";
  if (records.some((r) => r.stage === "verifying")) return "verifying";
  return "pending_dns";
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts; leave selectable text.
    }
  }

  return (
    <button
      type="button"
      className="btn btn-small"
      style={{ padding: "3px 8px", fontSize: 12, marginLeft: 8, flexShrink: 0 }}
      onClick={handleCopy}
      aria-label={`Copy ${label}`}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

/** Part 2 of Profile & integrations: Connect your domain. */
export function DomainCard(props: {
  slug: string;
  rootDomain: string;
  domain: SiteDomainView;
  /** The value of the records a chair adds, known before they check a domain. */
  cnameTarget: string;
  /** The site's Cloudflare integration: switched off, on but not connected, or connected. */
  cloudflare: "off" | "not_connected" | "connected";
  error?: string;
}) {
  const router = useRouter();
  const [polledView, setPolledView] = useState<SiteDomainView | null>(null);
  const view =
    polledView &&
    polledView.domain === props.domain.domain &&
    (polledView.lastCheckedAt ?? "") >= (props.domain.lastCheckedAt ?? "")
      ? polledView
      : props.domain;
  const [mode, setMode] = useState<"ours" | "own">(props.domain.domain ? "own" : "ours");
  const [typed, setTyped] = useState(props.domain.domain ?? "");
  const [result, setResult] = useState<DomainResult | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = view.managedByPlatform;

  const hasPendingRecords =
    Boolean(view.domain) &&
    !locked &&
    view.records.some((r) => r.stage === "pending_dns" || r.stage === "verifying" || r.stage === "ssl_issuing");

  // Background check every 30 seconds while DNS verification or SSL issuance is underway.
  useEffect(() => {
    if (!hasPendingRecords) return;
    let active = true;
    const timer = window.setInterval(async () => {
      try {
        const outcome = await refreshDomainStatusAction(props.slug);
        if (!active) return;
        if (outcome.ok && outcome.view) {
          setPolledView(outcome.view);
          if (outcome.view.switched) router.refresh();
        }
      } catch {
        // Quiet on background poll failure; manual "Check now" stays available.
      }
    }, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [hasPendingRecords, props.slug, router]);

  function run(action: () => Promise<DomainResult>) {
    setResult(null);
    startTransition(async () => {
      const outcome = await action();
      setResult(outcome);
      if (outcome.view) {
        setPolledView(outcome.view);
        if (outcome.view.domain) {
          setTyped(outcome.view.domain);
        } else {
          setTyped("");
          setMode("ours");
        }
      }
      router.refresh();
    });
  }

  // Before a domain has been checked, show the CNAME records the chair will add.
  const records: DomainRecordView[] =
    view.records.length > 0
      ? view.records
      : ["www", "@"].map((name) => ({
          hostname: name,
          type: "CNAME",
          name,
          value: props.cnameTarget,
          status: "waiting" as const,
          stage: "pending_dns" as const,
          detail: null,
          ownership: null,
        }));

  const txtRecords = view.records
    .filter((r) => r.ownership && r.stage !== "live")
    .map((r) => ({ hostname: r.hostname, ...r.ownership! }));
  const problems = records.filter((r) => r.status === "problem" && r.detail);
  const currentStage = overallStage(view.records);
  const activeStepIndex = currentStage === "failed" ? -1 : STAGE_ORDER.indexOf(currentStage);
  const bare = records.find((r) => r.name === "@");
  const www = records.find((r) => r.name === "www");
  const bareIsBehind = bare && www && www.status === "connected" && bare.status !== "connected";
  const message =
    props.error && !result
      ? { ok: false, text: props.error }
      : result
        ? { ok: result.ok, text: result.message }
        : null;

  return (
    <section className="card" id="domain" aria-labelledby="dm-h">
      <h2 className="h2" id="dm-h">
        2. Domain
      </h2>
      <p className="help">Connect your own web address or use the starter address on {props.rootDomain}.</p>

      <Choices
        labelledBy="dm-h"
        name="domainMode"
        value={mode}
        onChange={setMode}
        options={[
          {
            value: "ours",
            title: "Use the address we give you",
            note: `An address on ${props.rootDomain}. It works as soon as your site is created.`,
            disabled: locked,
          },
          {
            value: "own",
            title: "Use my own domain",
            note: "Your site lives at an address you own, such as www.yourdomain.com or yourdomain.com.",
          },
        ]}
      />

      {mode === "ours" ? (
        <div className="note">
          {view.domain
            ? `When you save, your site goes back to ${view.starterAddress} and ${view.domain} is disconnected.`
            : `Your site lives at ${view.starterAddress}.`}
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <div className="fields" style={{ alignItems: "flex-end" }}>
            <div style={{ flex: "1 1 280px" }}>
              <label className="lbl" htmlFor="dm-name">
                Your domain
              </label>
              <input
                id="dm-name"
                name="domain"
                className="field"
                type="text"
                placeholder="yourdomain.com"
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                value={typed}
                readOnly={locked}
                onChange={(event) => setTyped(event.target.value)}
                aria-invalid={message && !message.ok ? true : undefined}
                aria-describedby="dm-status"
              />
            </div>
            {locked ? null : (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", flex: "0 0 auto" }}>
                <button
                  type="button"
                  className="btn"
                  disabled={pending}
                  onClick={() => run(() => checkDomainAction(props.slug, typed))}
                >
                  {pending ? "Checking..." : "Check my domain"}
                </button>
                {view.domain ? (
                  <>
                    <button
                      type="button"
                      className="btn"
                      disabled={pending}
                      onClick={() => run(() => checkDomainAction(props.slug, view.domain!))}
                    >
                      Check now
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={pending}
                      onClick={() => run(() => removeDomainAction(props.slug))}
                    >
                      Remove domain
                    </button>
                  </>
                ) : null}
              </div>
            )}
          </div>
          <p role="status" id="dm-status" className={message ? (message.ok ? "help" : "form-error") : "sr-only"}>
            {message?.text ?? ""}
          </p>

          {view.domain && !locked ? (
            <div
              aria-label="Domain connection progress"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                alignItems: "center",
                marginTop: 12,
                padding: "10px 12px",
                borderRadius: 6,
                background: "var(--surface-2, #f7f8fa)",
                border: "1px solid var(--line, #e2e6ec)",
              }}
            >
              {STAGE_ORDER.map((step, index) => {
                const reached = activeStepIndex >= index;
                const isCurrent = activeStepIndex === index;
                return (
                  <span
                    key={step}
                    style={{
                      fontSize: 13,
                      fontWeight: isCurrent ? 700 : 500,
                      color: reached ? "var(--ink)" : "var(--muted)",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span
                      className={`pill ${step === "live" && reached ? "pill-ok" : isCurrent ? "pill-warn" : ""}`}
                      style={
                        !reached
                          ? { background: "transparent", border: "1px solid var(--line, #d5dbe3)", color: "var(--muted)" }
                          : undefined
                      }
                    >
                      {index + 1}. {STAGE_LABEL[step]}
                    </span>
                  </span>
                );
              })}
              {currentStage === "failed" ? <span className="pill pill-warn">Needs attention</span> : null}
              {hasPendingRecords ? (
                <span className="help" style={{ margin: 0, marginLeft: "auto", fontSize: 12 }}>
                  Auto-checking every 30s
                </span>
              ) : null}
            </div>
          ) : null}

          {result?.conflicts?.length ? (
            <p style={{ margin: "8px 0 0" }}>
              <button
                type="button"
                className="btn btn-small"
                disabled={pending}
                onClick={() => run(() => addDomainRecordsAction(props.slug, typed, true))}
              >
                Replace them with the new records
              </button>
            </p>
          ) : null}

          {locked ? (
            <div className="note">
              This is the platform&apos;s main domain. It was set up for this site and cannot be changed here.
            </div>
          ) : props.cloudflare === "connected" ? (
            <div className="note note-ok note-action">
              <span>Cloudflare is connected, so we can add these records for you.</span>
              <button
                type="button"
                className="btn"
                disabled={pending}
                onClick={() => run(() => addDomainRecordsAction(props.slug, typed, false))}
              >
                Add the records for me
              </button>
            </div>
          ) : props.cloudflare === "not_connected" ? (
            <div className="note">
              Connect Cloudflare under <a href="#integrations">Integrations</a> and we can add these records for
              you. Or add them yourself wherever your domain is managed.
            </div>
          ) : null}

          <div className="t-scroll" style={{ marginTop: 12 }}>
            <table className="t" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "12%" }}>
                    Type
                  </th>
                  <th scope="col" style={{ width: "22%" }}>
                    Name / Host
                  </th>
                  <th scope="col" style={{ width: "46%" }}>
                    Target / Value
                  </th>
                  <th scope="col" style={{ width: "20%" }}>
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {records.map((record) => (
                  <tr key={record.hostname}>
                    <th scope="row">
                      <div className="row-title">{record.type}</div>
                    </th>
                    <td>
                      <div className="cell-text" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                        <span>{record.name}</span>
                        {!locked ? <CopyButton value={record.name} label={`${record.type} name ${record.name}`} /> : null}
                      </div>
                    </td>
                    <td>
                      <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                        <span>{record.value}</span>
                        {!locked ? <CopyButton value={record.value} label={`${record.type} value for ${record.name}`} /> : null}
                      </div>
                    </td>
                    <td>
                      <div>
                        <StagePill stage={record.stage} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {txtRecords.length > 0 ? (
            <div style={{ marginTop: 14 }}>
              <p className="help" style={{ marginBottom: 6, fontWeight: 600, color: "var(--ink)" }}>
                Optional TXT verification record (speeds up domain validation)
              </p>
              <div className="t-scroll">
                <table className="t" style={{ minWidth: 560 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "12%" }}>
                        Type
                      </th>
                      <th scope="col" style={{ width: "38%" }}>
                        Name / Host
                      </th>
                      <th scope="col" style={{ width: "50%" }}>
                        Value
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {txtRecords.map((txt) => (
                      <tr key={txt.hostname}>
                        <th scope="row">
                          <div className="row-title">TXT</div>
                        </th>
                        <td>
                          <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                            <span>{txt.name}</span>
                            <CopyButton value={txt.name} label={`TXT name ${txt.name}`} />
                          </div>
                        </td>
                        <td>
                          <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                            <span>{txt.value}</span>
                            <CopyButton value={txt.value} label={`TXT value for ${txt.name}`} />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          <p className="help" style={{ marginTop: 12 }}>
            <strong>Recommended:</strong> start with the <strong>www</strong> CNAME record pointing to{" "}
            <strong>{props.cnameTarget}</strong>. Connecting the bare (apex) domain (<strong>@</strong>) requires a
            DNS provider that supports CNAME flattening or ALIAS/ANAME records (such as Cloudflare). If your DNS
            provider does not allow a CNAME on <strong>@</strong>, connect <strong>www</strong> and forward the bare
            domain to <strong>www.{view.domain ?? "yourdomain.com"}</strong> at your registrar.
          </p>

          {problems.map((record) => (
            <p className="form-error" role="alert" key={record.hostname}>
              {record.name}: {record.detail}
            </p>
          ))}

          {bareIsBehind ? (
            <p className="help">
              www.{view.domain} is live and showing your site. If your registrar does not support a CNAME on @,
              set up a domain redirect from {view.domain} to https://www.{view.domain}.
            </p>
          ) : null}

          {!locked ? (
            <details style={{ marginTop: 12 }}>
              <summary style={{ cursor: "pointer", fontSize: 14, fontWeight: 600, color: "var(--ink)" }}>
                Step-by-step instructions for common registrars
              </summary>
              <div style={{ marginTop: 8, fontSize: 14, lineHeight: 1.55, color: "var(--body)" }}>
                <ol style={{ margin: "0 0 10px", paddingLeft: 20 }}>
                  <li>Sign in to the DNS settings where your domain is managed.</li>
                  <li>
                    Add a <strong>CNAME</strong> record with Name <strong>www</strong> and Target{" "}
                    <strong>{props.cnameTarget}</strong> (remove any existing A or CNAME record for <strong>www</strong>{" "}
                    first).
                  </li>
                  <li>
                    If your provider supports CNAME flattening or ALIAS records, add the <strong>@</strong> record too;
                    otherwise set up forwarding from your bare domain to <strong>www</strong>.
                  </li>
                  <li>Return here and click <strong>Check now</strong>. We will also email you as soon as your domain is live.</li>
                </ol>
                <ul style={{ margin: 0, paddingLeft: 20 }}>
                  <li>
                    <strong>GoDaddy:</strong> Domain Portfolio → select domain → DNS → Add New Record (Type: CNAME,
                    Name: www, Value: {props.cnameTarget}). Under Forwarding, forward the root domain to https://www.yourdomain.com.
                  </li>
                  <li>
                    <strong>Namecheap:</strong> Domain List → Manage → Advanced DNS → Add New Record (CNAME Record,
                    Host: www, Value: {props.cnameTarget}). For the bare domain, add an ALIAS record for @ or a URL Redirect to https://www.yourdomain.com.
                  </li>
                  <li>
                    <strong>Google / Squarespace Domains:</strong> Domains → select domain → DNS → DNS Settings → Custom
                    Records → Add CNAME (Host: www, Data: {props.cnameTarget}), then add Domain Forwarding for the root domain to www.
                  </li>
                  <li>
                    <strong>Cloudflare:</strong> Select your domain → DNS → Records → Add record for both{" "}
                    <strong>www</strong> and <strong>@</strong> (Type: CNAME, Target: {props.cnameTarget}, Proxy status: DNS only / grey cloud).
                  </li>
                </ul>
              </div>
            </details>
          ) : null}
        </div>
      )}
    </section>
  );
}
