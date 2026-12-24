"use client";

import { useRef, useState, useTransition, type ReactNode } from "react";
import { REQUEST_STAGES, STAGE_LABEL, STAGE_NOTE, THANK_YOU_MAX, type RequestChange, type RequestStage } from "@/features/dashboard-landing/request-rules";
import { Sheet } from "@/features/admin/outreach/Sheet";
import { Switch } from "@/ui/Switch";
import { changeRequestsAction, type DashboardResult } from "./actions";
import type { RequestsEdit, RequestView, SlackChannelView } from "./requests";
import type { DashboardView } from "./rules";

/** The Requests tab. Design file: SuperAdminRequests.dc.html. */
const NO_ANSWER: DashboardResult = { ok: false, message: "That could not be saved. Check your connection and try again." };
type Send = (change: RequestChange) => Promise<DashboardResult>;

export function RequestsTab({ dashboard, edit }: { dashboard: DashboardView; edit: RequestsEdit }) {
  const send: Send = (change) => changeRequestsAction(dashboard.id, change).catch(() => NO_ANSWER);
  return (
    <>
      <section className="card db-card" aria-labelledby="db-stages">
        <h2 className="h2" id="db-stages">
          Where each request stands
        </h2>
        <p className="help db-help">
          A request moves on by itself once you invite the person, and again when they sign in. Invited and Joined are the same stages Chair outreach already uses.
        </p>
        <ul className="db-stages">
          {REQUEST_STAGES.map((stage, index) => (
            <li key={stage} data-stage={stage}>
              <div className="db-stage-head">
                {stage === "not_now" ? null : (
                  <span className="db-stage-number" aria-hidden="true">
                    {index + 1}
                  </span>
                )}
                <span className="row-title">{STAGE_LABEL[stage]}</span>
                <span className="db-stage-count">{edit.counts[stage].toLocaleString("en-US")}</span>
              </div>
              <p className="help">{STAGE_NOTE[stage]}</p>
            </li>
          ))}
        </ul>
      </section>
      <Requests dashboard={dashboard} requests={edit.requests} send={send} />
      <Arrivals edit={edit} send={send} />
    </>
  );
}

/* ------------------------------------------------------------------ the list */

const FILTERS = [...REQUEST_STAGES, "all"] as const;
type Filter = (typeof FILTERS)[number];
const NONE: Record<Filter, string> = {
  new: "Nobody is waiting for an answer.",
  invited: "Nobody is at Invited.",
  joined: "Nobody has joined from a request yet.",
  not_now: "Nobody is under Not now.",
  all: "Nobody has asked for an invitation yet.",
};
/** How many rows are drawn before "Show more". */
const PAGE = 50;

function StagePill({ stage }: { stage: RequestStage }) {
  return <span className={stage === "new" ? "pill pill-warn" : stage === "joined" ? "pill pill-ok" : "pill"}>{STAGE_LABEL[stage]}</span>;
}

function Requests({ dashboard, requests, send }: { dashboard: DashboardView; requests: RequestView[]; send: Send }) {
  const [filter, setFilter] = useState<Filter>("new");
  const [many, setMany] = useState(PAGE);
  const [more, setMore] = useState<string | null>(null);
  const [said, setSaid] = useState<DashboardResult | null>(null);
  /** The request being answered, so its button says so. */
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const listed = requests.filter((one) => filter === "all" || one.stage === filter);
  const invite = (request: RequestView) => {
    if (busy) return;
    setBusy(request.id);
    setSaid(null);
    startTransition(async () => {
      setSaid(await send({ kind: "invite", id: request.id }));
      setBusy(null);
    });
  };

  return (
    <section className="card db-card" aria-labelledby="db-requests">
      <h2 className="h2" id="db-requests">
        Requests for {dashboard.name}
      </h2>
      <p className="help db-help">
        Send invitation adds the person to Chair outreach at Invited and emails them the usual join link, so they make their site the way every chair does. Nothing is sent
        until you press it. More holds Not now, and Remove.
      </p>
      <div className="db-filters" role="group" aria-label="Show">
        {FILTERS.map((one) => (
          <button
            key={one}
            type="button"
            className="db-tab"
            aria-pressed={one === filter}
            onClick={() => {
              setFilter(one);
              setMany(PAGE);
            }}
          >
            {one === "all" ? "All" : STAGE_LABEL[one]}
          </button>
        ))}
      </div>
      <div role={said && !said.ok ? "alert" : "status"}>{said ? <div className={said.ok ? "notice" : "notice notice-error"}>{said.message}</div> : null}</div>
      <div className="t-scroll">
        <table className="t db-table" style={{ minWidth: 900 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "22%" }}>
                Who
              </th>
              <th scope="col" style={{ width: "19%" }}>
                Company and domain
              </th>
              <th scope="col" style={{ width: "24%" }}>
                Their answers
              </th>
              <th scope="col" style={{ width: "13%" }}>
                Stage
              </th>
              <th scope="col" style={{ width: "22%" }}>
                Next step
              </th>
            </tr>
          </thead>
          <tbody>
            {listed.length === 0 ? (
              <tr>
                <td colSpan={5}>{NONE[filter]}</td>
              </tr>
            ) : null}
            {listed.slice(0, many).map((request) => (
              <tr key={request.id} data-request={request.name}>
                <th scope="row">
                  <div className="row-title">{request.name}</div>
                  <div className="row-note">
                    {request.email} · <span className="db-phone">{request.phone}</span>
                  </div>
                </th>
                <td>
                  <div className="row-title">{request.company}</div>
                  <div className="row-note">{request.domain || "No domain yet"}</div>
                </td>
                <td>
                  <div className="row-note">
                    {request.lines.length === 0 ? "They left the rest empty." : request.lines.map((line, index) => <div key={index}>{line}</div>)}
                  </div>
                </td>
                <td>
                  <StagePill stage={request.stage} />
                  <div className="row-note" style={{ marginTop: 4 }}>
                    {request.since}
                  </div>
                </td>
                <td>
                  <span className="db-next">
                    {request.stage === "joined" ? (
                      request.site ? (
                        <a className="btn" href={request.site}>
                          Open their site<span className="sr-only">: {request.name}</span>
                        </a>
                      ) : null
                    ) : (
                      <button
                        type="button"
                        className={request.stage === "invited" ? "btn" : "btn btn-primary"}
                        disabled={busy !== null}
                        aria-label={`${request.stage === "invited" ? "Resend invite" : "Send invitation"} to ${request.name}`}
                        onClick={() => invite(request)}
                      >
                        {busy === request.id ? "Sending" : request.stage === "invited" ? "Resend invite" : "Send invitation"}
                      </button>
                    )}
                    <button type="button" className="btn" aria-label={`More for ${request.name}`} onClick={() => setMore(request.id)}>
                      More
                    </button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {listed.length > many ? (
        <div className="db-actions">
          <button type="button" className="btn" onClick={() => setMany(many + PAGE)}>
            Show more
          </button>
          <span className="help" style={{ margin: 0 }}>
            {many} of {listed.length.toLocaleString("en-US")} shown
          </span>
        </div>
      ) : null}
      <MoreSheet request={requests.find((one) => one.id === more) ?? null} send={send} onClose={() => setMore(null)} onDone={setSaid} />
    </section>
  );
}

/** Everything they wrote, as they were asked it, with Not now and Remove. */
function MoreSheet({ request, send, onClose, onDone }: { request: RequestView | null; send: Send; onClose: () => void; onDone: (result: DashboardResult) => void }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState("");
  const close = () => {
    setProblem("");
    onClose();
  };
  const run = (change: RequestChange) =>
    startTransition(async () => {
      const result = await send(change);
      if (!result.ok) return setProblem(result.message);
      close();
      onDone(result);
    });
  return (
    <Sheet open={request !== null} title={request ? request.name : "More"} onClose={close}>
      {request ? (
        <>
          <dl className="db-answers">
            {[
              { question: "Company", answer: request.company },
              { question: "Email", answer: request.email },
              { question: "Phone", answer: request.phone },
              ...request.answers,
              { question: "Asked", answer: `${request.asked}, on ${request.arrivedOn}` },
            ].map(({ question, answer }, index) => (
              <div key={index}>
                <dt>{question}</dt>
                <dd>{answer}</dd>
              </div>
            ))}
          </dl>
          <div className="db-more-row">
            {request.stage === "joined" ? null : request.stage === "not_now" ? (
              <button type="button" className="btn" disabled={pending} onClick={() => run({ kind: "notNow", id: request.id, on: false })}>
                Take out of Not now
              </button>
            ) : (
              <button type="button" className="btn" disabled={pending} onClick={() => run({ kind: "notNow", id: request.id, on: true })}>
                Not now
              </button>
            )}
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`Remove the request from ${request.name}? What they wrote is deleted. If you invited them, they stay on your Chair outreach list.`)) return;
                run({ kind: "remove", id: request.id });
              }}
            >
              Remove
            </button>
          </div>
          {request.stage === "joined" ? null : <p className="help">Not now sends them nothing. You can still invite them later.</p>}
          {problem ? (
            <div role="alert" className="notice notice-error">
              {problem}
            </div>
          ) : null}
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={close}>
              Close
            </button>
          </div>
        </>
      ) : null}
    </Sheet>
  );
}

/* ------------------------------------------------------------------ When a request arrives */

function Arrivals({ edit, send }: { edit: RequestsEdit; send: Send }) {
  const { notices, channel } = edit;
  const flip = (what: "email" | "slack") => async (on: boolean) => {
    const result = await send({ kind: "notice", what, on });
    return result.ok ? { ok: true as const } : { ok: false as const, message: result.message };
  };
  return (
    <section className="card db-card" aria-labelledby="db-arrivals">
      <h2 className="h2" id="db-arrivals">
        When a request arrives
      </h2>
      <p className="help db-help">How you hear about it, and what the person reads after they press Request an invitation.</p>
      <ul className="db-rows">
        <Notice title="Email me" note="A notice to the super admin addresses, from the no-reply address.">
          <Switch label="Email me" checked={notices.email} onChange={flip("email")} />
        </Notice>
        <Notice title="Slack alert" note={"The same alert Guests & leads can send, to the channel you connected."}>
          <Switch label="Slack alert" checked={notices.slack} onChange={flip("slack")} />
        </Notice>
      </ul>
      <SlackChannel channel={channel} send={send} />
      <ThankYou key={notices.thankYou} text={notices.thankYou} send={send} />
    </section>
  );
}

function Notice({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <li className="db-row">
      <div className="db-row-text">
        <div className="row-title">{title}</div>
        <div className="row-note">{note}</div>
      </div>
      {children}
    </li>
  );
}

/** The channel the alert goes to. Not in the drawing, which takes it as connected. */
function SlackChannel({ channel, send }: { channel: SlackChannelView | null; send: Send }) {
  const [pasting, setPasting] = useState(false);
  const [result, setResult] = useState<DashboardResult | null>(null);
  const [pending, startTransition] = useTransition();
  const address = useRef<HTMLInputElement>(null);
  const run = (change: RequestChange) => {
    setResult(null);
    startTransition(async () => {
      const outcome = await send(change);
      setResult(outcome);
      if (outcome.ok) setPasting(false);
    });
  };
  return (
    <div className="db-slack" role="group" aria-label="Slack channel">
      {pasting ? (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            run({ kind: "connectSlack", address: address.current?.value ?? "" });
          }}
        >
          <label className="lbl" htmlFor="db-slack-address">
            Slack webhook address
          </label>
          <input
            ref={address}
            id="db-slack-address"
            className="field"
            type="password"
            autoComplete="off"
            autoFocus
            aria-describedby="db-slack-help db-slack-said"
            aria-invalid={result && !result.ok ? true : undefined}
          />
          <p className="help" id="db-slack-help">
            In Slack, add an incoming webhook for the channel you want, then paste its address here. It starts with https://hooks.slack.com/. A first message is posted to test
            it before it is saved.
          </p>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Testing the address" : "Test and save"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() => {
                setPasting(false);
                setResult(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <span className="row-note">
            {channel ? `Slack channel connected on ${channel.connectedOn}. Webhook ending in ${channel.lastFour}.` : "No Slack channel is connected."}
            {channel?.problem ? <strong> The last post failed. {channel.problem}</strong> : null}
          </span>
          <span className="btn-row db-slack-buttons">
            {channel ? (
              <button type="button" className="btn" disabled={pending} onClick={() => run({ kind: "testSlack" })}>
                Send a test message
              </button>
            ) : null}
            <button
              type="button"
              className="btn"
              disabled={pending}
              onClick={() => {
                setPasting(true);
                setResult(null);
              }}
            >
              {channel ? "Replace webhook address" : "Connect a channel"}
            </button>
            {channel ? (
              <button
                type="button"
                className="btn"
                disabled={pending}
                onClick={() => {
                  if (window.confirm("Disconnect Slack? New requests will no longer be posted to the channel. Email is not affected.")) run({ kind: "disconnectSlack" });
                }}
              >
                Disconnect
              </button>
            ) : null}
          </span>
        </>
      )}
      <p id="db-slack-said" role={result && !result.ok ? "alert" : "status"} className={result ? (result.ok ? "help" : "form-error") : "sr-only"}>
        {result?.message ?? ""}
      </p>
    </div>
  );
}

function ThankYou({ text, send }: { text: string; send: Send }) {
  const [typed, setTyped] = useState(text);
  const [result, setResult] = useState<DashboardResult | null>(null);
  const [pending, startTransition] = useTransition();
  const bad = result !== null && !result.ok;
  return (
    <form
      noValidate
      style={{ marginTop: 16 }}
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(async () => setResult(await send({ kind: "thankYou", text: typed })));
      }}
    >
      <label className="lbl" htmlFor="db-thanks">
        Thank-you message
      </label>
      <textarea
        id="db-thanks"
        className="field"
        rows={2}
        maxLength={THANK_YOU_MAX}
        style={{ resize: "vertical", lineHeight: 1.5 }}
        value={typed}
        aria-invalid={bad || undefined}
        aria-describedby="db-thanks-said"
        onChange={(event) => {
          setTyped(event.target.value);
          setResult(null);
        }}
      />
      <p id="db-thanks-said" role={bad ? "alert" : "status"} className={result ? (bad ? "form-error" : "help") : "sr-only"}>
        {result?.message ?? ""}
      </p>
      {typed === text ? null : (
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Saving" : "Save message"}
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setTyped(text);
              setResult(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}
    </form>
  );
}
