"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { DomainRecordView, SiteDomainView } from "@/server/domains";
import { Choices } from "@/ui/Choices";
import { addDomainRecordsAction, checkDomainAction, type DomainResult } from "./actions";

function StatusPill({ status }: { status: DomainRecordView["status"] }) {
  if (status === "connected") return <span className="pill pill-ok">Connected</span>;
  return <span className="pill pill-warn">{status === "problem" ? "Needs attention" : "Waiting"}</span>;
}

/** Part 2 of Profile & integrations: the address of the site. */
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
  // Read straight from the server's answer: every action here refreshes it.
  const view = props.domain;
  const [mode, setMode] = useState<"ours" | "own">(props.domain.domain ? "own" : "ours");
  const [typed, setTyped] = useState(props.domain.domain ?? "");
  const [result, setResult] = useState<DomainResult | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = view.managedByPlatform;

  function run(action: () => Promise<DomainResult>) {
    setResult(null);
    startTransition(async () => {
      const outcome = await action();
      setResult(outcome);
      // Show the domain as it was understood, without "www" or "https://".
      if (outcome.view?.domain) setTyped(outcome.view.domain);
      // The page heading shows the site's address, which may just have changed.
      router.refresh();
    });
  }

  // Before a domain has been checked, the two records are still known.
  const records: DomainRecordView[] =
    view.records.length > 0
      ? view.records
      : ["www", "@"].map((name) => ({
          hostname: name,
          type: "CNAME",
          name,
          value: props.cnameTarget,
          status: "waiting" as const,
          detail: null,
        }));
  const problems = records.filter((r) => r.status === "problem" && r.detail);
  const bare = records.find((r) => r.name === "@");
  const www = records.find((r) => r.name === "www");
  const bareIsBehind = bare && www && www.status === "connected" && bare.status !== "connected";
  const message = props.error && !result ? { ok: false, text: props.error } : result ? { ok: result.ok, text: result.message } : null;

  return (
    <section className="card" id="domain" aria-labelledby="dm-h">
      <h2 className="h2" id="dm-h">
        2. Domain
      </h2>
      <p className="help">The web address people type to reach your site.</p>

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
            note: "Your site lives at an address you own, such as yourdomain.com.",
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
              <button
                type="button"
                className="btn"
                style={{ flex: "0 0 auto" }}
                disabled={pending}
                onClick={() => run(() => checkDomainAction(props.slug, typed))}
              >
                {pending ? "Checking" : "Check my domain"}
              </button>
            )}
          </div>
          <p role="status" id="dm-status" className={message ? (message.ok ? "help" : "form-error") : "sr-only"}>
            {message?.text ?? ""}
          </p>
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

          <div className="t-scroll">
            <table className="t" style={{ minWidth: 520 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "18%" }}>
                    Type
                  </th>
                  <th scope="col" style={{ width: "20%" }}>
                    Name
                  </th>
                  <th scope="col" style={{ width: "42%" }}>
                    Value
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
                      <div className="cell-text" style={{ lineHeight: "normal" }}>
                        {record.name}
                      </div>
                    </td>
                    <td>
                      <div className="cell-text break-all" style={{ lineHeight: "normal" }}>
                        {record.value}
                      </div>
                    </td>
                    <td>
                      <div>
                        <StatusPill status={record.status} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="help">
            Your site switches to your domain once every record shows Connected. That can take up to a day.
          </p>
          {problems.map((record) => (
            <p className="form-error" key={record.hostname}>
              {record.name}: {record.detail}
            </p>
          ))}
          {bareIsBehind ? (
            <p className="help">
              The www record is connected, so www.{view.domain} already shows your site. The @ record needs a
              domain host that allows a CNAME at the top of the domain. If yours does not, forward {view.domain}{" "}
              to www.{view.domain} where your domain is managed.
            </p>
          ) : null}
        </div>
      )}
    </section>
  );
}
