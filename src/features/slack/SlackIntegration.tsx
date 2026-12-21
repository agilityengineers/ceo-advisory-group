"use client";

import { useState, useTransition } from "react";
import { connectSlackWebhookAction, disconnectSlackAction, sendSlackTestAction, type SlackResult } from "./actions";

/** Slack as Profile & integrations shows it. Never the webhook address: its last four characters at most, and only for a chair. */
export type SlackCardView = {
  connected: boolean;
  how: "oauth" | "webhook" | null;
  team: string;
  channel: string;
  lastFour: string | null;
  /** "March 3, 2026", worked out on the server. */
  connectedOn: string | null;
  /** The last post, a test included, with its time written out on the server. */
  lastPost: { ok: boolean; when: string; reason: string | null } | null;
  oauthReady: boolean;
  /** Where Connect Slack starts: Slack's own screen, where the chair chooses the channel. */
  connectHref: string;
  /** How Connect Slack ended, when Slack has just sent the chair back here. */
  outcome: { ok: boolean; message: string } | null;
};

/** The Slack row of "4. Integrations". Only shown while Slack is switched on for the site. */
export function SlackIntegration(props: { slug: string; view: SlackCardView; mayManageKeys: boolean }) {
  const { slug, view } = props;
  const [pasting, setPasting] = useState(false);
  const [address, setAddress] = useState("");
  const [result, setResult] = useState<SlackResult | null>(view.outcome);
  const [pending, startTransition] = useTransition();
  const fieldId = "in-slack";

  function run(work: () => Promise<SlackResult>, after?: (outcome: SlackResult) => void) {
    setResult(null);
    startTransition(async () => {
      const outcome = await work();
      setResult(outcome);
      after?.(outcome);
    });
  }

  const saveAddress = () =>
    run(
      () => connectSlackWebhookAction(slug, address),
      (outcome) => {
        if (outcome.ok) {
          setPasting(false);
          setAddress("");
        }
      },
    );

  const disconnect = () => {
    if (!window.confirm("Disconnect Slack? New people will no longer be posted to the channel. Email is not affected.")) return;
    run(() => disconnectSlackAction(slug), () => setPasting(false));
  };

  const pasteForm = (
    <div style={{ marginTop: 12 }}>
      <label className="lbl" htmlFor={fieldId}>
        Slack webhook address
      </label>
      <input
        id={fieldId}
        className="field"
        type="password"
        autoComplete="off"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        aria-describedby={`${fieldId}-help ${fieldId}-status`}
        aria-invalid={result && !result.ok ? true : undefined}
      />
      <p className="help" id={`${fieldId}-help`}>
        In Slack, add an incoming webhook for the channel you want, then paste its address here. It starts with
        https://hooks.slack.com/. A first message is posted to test it before it is saved.
      </p>
      <div className="btn-row">
        <button type="button" className="btn btn-primary" disabled={pending || !address.trim()} onClick={saveAddress}>
          {pending ? "Testing the address" : "Test and save"}
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() => {
            setPasting(false);
            setAddress("");
            setResult(null);
          }}
        >
          Cancel
        </button>
      </div>
    </div>
  );

  const where = view.channel
    ? `Posting to ${view.channel}${view.team ? ` in ${view.team}` : ""}.`
    : "Posting to the channel chosen when the webhook was made in Slack.";

  return (
    <div className="integration" data-integration="slack" data-state={view.connected ? "connected" : "not_connected"}>
      <div className="integration-head">
        <div className="integration-logo" aria-hidden="true">
          S
        </div>
        <div style={{ flex: "1 1 0", minWidth: 0 }}>
          <div className="integration-title">
            <h3>Slack</h3>
            <span className={view.connected ? "pill pill-ok" : "pill"}>{view.connected ? "Connected" : "Not connected"}</span>
          </div>
          <div className="integration-note">Posts new people on your Guests &amp; leads board to a Slack channel.</div>
        </div>
      </div>

      {!view.connected ? (
        !props.mayManageKeys ? (
          <div className="note note-plain">Only a chair can connect a service.</div>
        ) : pasting ? (
          pasteForm
        ) : (
          <div style={{ marginTop: 12 }}>
            <div className="btn-row">
              {view.oauthReady ? (
                <a className="btn" href={view.connectHref}>
                  Connect Slack
                </a>
              ) : (
                <button type="button" className="btn" onClick={() => setPasting(true)}>
                  Connect Slack
                </button>
              )}
              {view.oauthReady ? (
                <button type="button" className="btn" onClick={() => setPasting(true)}>
                  Paste a webhook address
                </button>
              ) : null}
            </div>
            {view.oauthReady ? <p className="help">Slack asks which channel to post in. Choose one.</p> : null}
          </div>
        )
      ) : (
        <div style={{ marginTop: 12 }}>
          <p className="help" style={{ marginTop: 0 }}>
            {where}
          </p>
          <div className="integration-key">
            {view.lastFour ? `Webhook ending in ${view.lastFour} · connected on ${view.connectedOn}` : `Connected on ${view.connectedOn}`}
          </div>
          {view.lastPost && !view.lastPost.ok ? (
            <div className="note note-warn" data-slack-last-post="failed">
              <span>
                <strong>Last post failed</strong> on {view.lastPost.when}. {view.lastPost.reason ?? "Slack did not take the message."} The email
                still went out.
              </span>
            </div>
          ) : view.lastPost ? (
            <p className="help" data-slack-last-post="sent">
              Last post sent on {view.lastPost.when}.
            </p>
          ) : null}
          {!props.mayManageKeys ? null : pasting ? (
            pasteForm
          ) : (
            <div className="btn-row">
              <button type="button" className="btn" disabled={pending} onClick={() => run(() => sendSlackTestAction(slug))}>
                {pending ? "Working" : "Send a test message"}
              </button>
              {view.how === "oauth" && view.oauthReady ? (
                <a className="btn" href={view.connectHref}>
                  Choose another channel
                </a>
              ) : (
                <button type="button" className="btn" disabled={pending} onClick={() => setPasting(true)}>
                  Replace webhook address
                </button>
              )}
              <button type="button" className="btn" disabled={pending} onClick={disconnect}>
                Disconnect
              </button>
            </div>
          )}
          <p className="help">
            Each post says who arrived, their company, the page they came from, the group and a link to their card. Never a phone number,
            an email address or their message.
          </p>
        </div>
      )}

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
