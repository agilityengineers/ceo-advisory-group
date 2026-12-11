"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatStamp } from "@/features/time/zones";
import { decideSignupAction, type EventState } from "./actions";
import { SIGNUP_STATUS_LABEL, type SignupDecision, type SignupStatus } from "./rules";
import type { SignupList } from "./store";
import "./event-setup.css";

const PILL: Record<SignupStatus, string> = {
  confirmed: "pill pill-ok",
  requested: "pill pill-warn",
  waitlist: "pill pill-wait",
  declined: "pill pill-off",
  cancelled: "pill pill-ended",
};

/** What a host can do from each state, in the order the buttons show. */
const ACTIONS: Record<SignupStatus, { decision: SignupDecision; label: string; primary?: boolean }[]> = {
  requested: [
    { decision: "approve", label: "Approve", primary: true },
    { decision: "decline", label: "Decline" },
  ],
  waitlist: [
    { decision: "seat", label: "Move to a seat", primary: true },
    { decision: "decline", label: "Decline" },
  ],
  confirmed: [{ decision: "cancel", label: "Cancel seat" }],
  declined: [],
  cancelled: [],
};

/**
 * An event's sign-ups: everyone who signed up, where each stands, and the
 * count against the seats. Not drawn in the design; it uses the same
 * parts as the Events screen. Each person also sits on Guests & leads.
 */
export function SignupsScreen(props: {
  slug: string;
  eventId: string;
  /** Where the event's editor is. */
  editHref: string;
  /** The Events list, for the site's own people. Empty for a co-host. */
  listHref: string | null;
  list: SignupList;
  timeZone: string;
}) {
  const router = useRouter();
  const [state, setState] = useState<EventState>({ ok: true });
  const [pending, start] = useTransition();
  const { list } = props;
  const full = list.seats !== null && list.counts.confirmed >= list.seats;

  const decide = (signupId: string, decision: SignupDecision) =>
    start(async () => {
      const result = await decideSignupAction(props.slug, props.eventId, signupId, decision);
      setState(result);
      if (result.ok) router.refresh();
    });

  return (
    <div className="es">
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.listHref ? <Link href={props.listHref}>Events</Link> : "Co-hosting"}</div>
          <h1 className="page-title">Sign-ups for {list.eventName}</h1>
        </div>
        <Link href={props.editHref} className="btn">
          Edit the event
        </Link>
      </header>
      <p className="page-lead">
        {list.mode === "request" ? "Each request waits for a host to approve it. " : "People who register get a seat straight away. "}
        Everyone who signs up is emailed when their place changes.
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <section className="card" aria-labelledby="sl-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="sl-h">
          Who signed up
        </h2>
        <p className="el-counts" data-testid="seat-count">
          <span>
            <strong>{list.counts.confirmed}</strong> {list.seats !== null ? `of ${list.seats} seats taken` : "confirmed"}
            {full ? " · Full" : ""}
          </span>
          <span>
            <strong>{list.counts.requested}</strong> waiting for approval
          </span>
          <span>
            <strong>{list.counts.waitlist}</strong> on the waitlist
          </span>
        </p>
        {list.rows.length === 0 ? (
          <div className="note">Nobody has signed up yet.</div>
        ) : (
          <div className="t-scroll">
            <table className="t el-table" aria-labelledby="sl-h" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "28%" }}>
                    Person
                  </th>
                  <th scope="col" style={{ width: "26%" }}>
                    About them
                  </th>
                  <th scope="col" style={{ width: "18%" }}>
                    Status
                  </th>
                  <th scope="col" style={{ width: "28%", textAlign: "right" }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.rows.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <div className="row-title">{row.name}</div>
                      <div className="el-person">
                        <a href={`mailto:${row.email}`}>{row.email}</a>
                        {row.phone ? ` · ${row.phone}` : ""}
                      </div>
                    </th>
                    <td>
                      <div className="el-person">{[row.title, row.company].filter(Boolean).join(", ")}</div>
                      <div className="el-person">{[row.attendeeType, row.groupName].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td>
                      <span className={PILL[row.status]}>{SIGNUP_STATUS_LABEL[row.status]}</span>
                      <div className="row-note">
                        {row.decidedAt && row.decidedBy ? `${row.decidedBy}, ${formatStamp(row.decidedAt, props.timeZone)}` : `Signed up ${formatStamp(row.createdAt, props.timeZone)}`}
                      </div>
                    </td>
                    <td>
                      <div className="el-actions">
                        {ACTIONS[row.status].map((action) => (
                          <button
                            key={action.decision}
                            type="button"
                            className={action.primary ? "btn btn-small btn-primary" : "btn btn-small"}
                            disabled={pending || (action.decision === "approve" || action.decision === "seat" ? full : false)}
                            aria-label={`${action.label}: ${row.name}`}
                            onClick={() => {
                              if (action.decision === "cancel" && !window.confirm(`Cancel ${row.name}'s seat? They get an email to say so.`)) return;
                              decide(row.id, action.decision);
                            }}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {full && list.counts.requested + list.counts.waitlist > 0 ? (
          <p className="help" style={{ marginTop: 12 }}>
            Every seat is taken. Cancel a seat or raise the number of seats to give someone else a place.
          </p>
        ) : null}
      </section>
    </div>
  );
}
