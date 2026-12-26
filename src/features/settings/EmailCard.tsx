"use client";

import { useState, useTransition } from "react";
import type { EmailSettingsView } from "@/server/email-settings";
import { Choices } from "@/ui/Choices";
import { checkSendingDomainAction, type EmailResult } from "./actions";

const Lock = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/** Part 3 of Profile & integrations: how the site's email goes out. */
export function EmailCard(props: {
  slug: string;
  email: EmailSettingsView;
  errors: Record<string, string> | undefined;
}) {
  // Read straight from the server's answer, so connecting SendGrid in the
  // card beside this one shows here at once.
  const { errors, email: view } = props;
  const [picked, setPicked] = useState<"platform" | "own_domain">(props.email.mode);
  const [fromName, setFromName] = useState(props.email.fromName);
  const [fromAddress, setFromAddress] = useState(props.email.fromAddress);
  const [replyTo, setReplyTo] = useState(props.email.replyTo);
  const [result, setResult] = useState<EmailResult | null>(null);
  const [pending, startTransition] = useTransition();

  // With SendGrid switched off for the site, the only choice is our address.
  const mode = view.sendgridOn ? picked : "platform";
  const verified = view.sendingDomainStatus === "verified";
  const typedDomain = fromAddress.includes("@") ? fromAddress.slice(fromAddress.indexOf("@") + 1).trim().toLowerCase() : "";
  const sendingDomain = view.sendingDomain ?? typedDomain;
  const waitingRecords = view.sendingDomainStatus === "waiting" ? view.records : [];

  function checkAgain() {
    setResult(null);
    startTransition(async () => {
      const outcome = await checkSendingDomainAction(props.slug);
      setResult(outcome);
    });
  }

  return (
    <section className="card" id="email" aria-labelledby="em-h">
      <h2 className="h2" id="em-h">
        3. Email
      </h2>
      <p className="help">Invitations, confirmations and notices to your guests go out in your name.</p>

      <Choices
        labelledBy="em-h"
        name="emailMode"
        value={mode}
        onChange={setPicked}
        options={[
          { value: "platform", title: "Send from our address", note: "Nothing to set up. Your name shows as the sender." },
          {
            value: "own_domain",
            title: "Send from my own domain",
            note: "Email comes from an address at your domain, through your SendGrid account.",
            disabled: !view.sendgridOn,
          },
        ]}
      />
      {errors?.emailMode ? (
        <p className="form-error" role="alert">
          {errors.emailMode}
        </p>
      ) : null}

      {!view.sendgridOn ? (
        <div className="note note-lock">
          <Lock />
          <span>
            Sending from your own domain is not switched on for your site. Your super admin decides which
            integrations a site can use.
          </span>
        </div>
      ) : null}

      {mode === "platform" ? (
        <div className="note" style={{ marginTop: 16 }}>
          Your guests see: <strong>{view.chairName}</strong> &lt;{view.platformAddress}&gt;
        </div>
      ) : !view.sendgridConnected ? (
        <div className="note note-warn" style={{ marginTop: 16 }}>
          Connect SendGrid under <a href="#integrations">Integrations</a> first. Until then your email keeps going
          out from our address.
        </div>
      ) : (
        <div style={{ marginTop: 16 }}>
          <div className="fields">
            <div>
              <label className="lbl" htmlFor="em-name">
                From name
              </label>
              <input
                id="em-name"
                name="fromName"
                className="field"
                type="text"
                placeholder={view.chairName}
                autoComplete="off"
                value={fromName}
                onChange={(event) => setFromName(event.target.value)}
              />
            </div>
            <div>
              <label className="lbl" htmlFor="em-addr">
                From address
              </label>
              <input
                id="em-addr"
                name="fromAddress"
                className="field"
                type="email"
                placeholder="hello@yourdomain.com"
                autoComplete="off"
                value={fromAddress}
                onChange={(event) => setFromAddress(event.target.value)}
                aria-invalid={errors?.fromAddress ? true : undefined}
                aria-describedby={errors?.fromAddress ? "em-addr-error" : undefined}
              />
              {errors?.fromAddress ? (
                <p className="form-error" id="em-addr-error">
                  {errors.fromAddress}
                </p>
              ) : null}
            </div>
          </div>
          <div className="sending-line">
            <span>Sending domain {sendingDomain}</span>
            {view.sendingDomain ? (
              <span className={verified ? "pill pill-ok" : "pill pill-warn"}>{verified ? "Verified" : "Waiting"}</span>
            ) : (
              <span className="pill">Not set up yet</span>
            )}
            <button type="button" className="btn" disabled={pending || !view.sendingDomain} onClick={checkAgain}>
              {pending ? "Checking" : "Check again"}
            </button>
          </div>
          <p role="status" className={result ? (result.ok ? "help" : "form-error") : "sr-only"}>
            {result?.message ?? ""}
          </p>
          <p className="help">
            SendGrid asks for a few records on your domain to prove it is yours. With Cloudflare connected we add
            them for you.
          </p>
          {!view.sendingDomain ? (
            <p className="help">Enter a From address and save. We then set up its domain in your SendGrid account.</p>
          ) : verified ? (
            <p className="help">
              Your guests see: <strong>{view.sender.name}</strong> &lt;{view.sender.address}&gt;
            </p>
          ) : (
            <p className="help">
              Until SendGrid has verified {view.sendingDomain}, your guests see: <strong>{view.chairName}</strong>{" "}
              &lt;{view.platformAddress}&gt;
            </p>
          )}
          {waitingRecords.length > 0 ? (
            <div className="t-scroll">
              <table className="t" style={{ minWidth: 520 }}>
                <caption className="sr-only">Records SendGrid asks for on {view.sendingDomain}</caption>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "14%" }}>
                      Type
                    </th>
                    <th scope="col" style={{ width: "34%" }}>
                      Name
                    </th>
                    <th scope="col" style={{ width: "34%" }}>
                      Value
                    </th>
                    <th scope="col" style={{ width: "18%" }}>
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {waitingRecords.map((record) => (
                    <tr key={record.name}>
                      <th scope="row">
                        <div className="row-title">{record.type}</div>
                      </th>
                      <td>
                        <div className="cell-text break-all">{record.name}</div>
                      </td>
                      <td>
                        <div className="cell-text break-all">{record.value}</div>
                      </td>
                      <td>
                        <span className={record.status === "connected" ? "pill pill-ok" : "pill pill-warn"}>
                          {record.status === "connected" ? "Connected" : "Waiting"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      )}

      <div className="fields" style={{ marginTop: 16 }}>
        <div className="wide">
          <label className="lbl" htmlFor="em-reply">
            Send replies to
          </label>
          <input
            id="em-reply"
            name="replyTo"
            className="field"
            type="email"
            placeholder="you@youremail.com"
            autoComplete="off"
            value={replyTo}
            onChange={(event) => setReplyTo(event.target.value)}
            aria-invalid={errors?.replyTo ? true : undefined}
            aria-describedby={errors?.replyTo ? "em-reply-error em-reply-help" : "em-reply-help"}
          />
          {errors?.replyTo ? (
            <p className="form-error" id="em-reply-error">
              {errors.replyTo}
            </p>
          ) : null}
        </div>
      </div>
      <p className="help" id="em-reply-help">
        When someone replies to one of your emails, the reply comes here.
      </p>
      {replyTo.trim() ? null : (
        <p className="help" data-testid="reply-fallback">
          {props.email.replyFallback
            ? `While this is empty, replies go to ${props.email.replyFallback}.`
            : "While this is empty, a reply reaches nobody. Add an address here, or a public email address on your profile."}
        </p>
      )}
    </section>
  );
}
