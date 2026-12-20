"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { NewRecipientsNotice } from "@/features/recipients/NewRecipientsNotice";
import type { RecipientOffer } from "@/features/recipients/rules";
import { formatShortDay } from "@/features/time/zones";
import { removeMeetingAction, setTimeZoneAction, unpublishMeetingAction, type MeetingState } from "./actions";
import type { MeetingListItem } from "./store";
import "./meeting-setup.css";

const Plus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/**
 * Dashboard, Group meeting pages: every meeting page on the site, and the
 * time zone their times are written in. The list is not drawn in the
 * design; it uses the same parts as the screens that are.
 */
export function MeetingsList(props: {
  slug: string;
  address: string;
  siteOrigin: string;
  meetings: MeetingListItem[];
  /** Chairs who joined after some upcoming pages were published, and those pages. */
  offers: RecipientOffer[];
  timeZone: string;
  timeZones: { value: string; label: string }[];
}) {
  const router = useRouter();
  const [state, setState] = useState<MeetingState>({ ok: true });
  const [pending, start] = useTransition();
  const [zone, setZone] = useState(props.timeZone);
  const base = `/dashboard/${props.slug}/meetings`;

  const run = (work: () => Promise<MeetingState>) =>
    start(async () => {
      const result = await work();
      setState(result);
      if (result.ok) router.refresh();
    });

  return (
    <div className="ms">
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Group meeting pages</h1>
        </div>
        <Link href={`${base}/new`} className="btn btn-primary">
          <Plus /> New group meeting page
        </Link>
      </header>
      <p className="page-lead">
        A page for each upcoming meeting, with the form guests use to ask for a seat. Every request lands on your Guests &amp; leads board.
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <NewRecipientsNotice slug={props.slug} kind="meeting" offers={props.offers} />

      <section className="card" aria-labelledby="ml-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="ml-h">
          Your meeting pages
        </h2>
        {props.meetings.length === 0 ? (
          <div className="note">No meeting pages yet. Choose New group meeting page to make your first one.</div>
        ) : (
          <div className="t-scroll">
            <table className="t ml-table" aria-labelledby="ml-h" style={{ minWidth: 720 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "38%" }}>
                    Page
                  </th>
                  <th scope="col" style={{ width: "16%" }}>
                    Type
                  </th>
                  <th scope="col" style={{ width: "14%" }}>
                    Date
                  </th>
                  <th scope="col" style={{ width: "14%" }}>
                    Status
                  </th>
                  <th scope="col" style={{ width: "18%", textAlign: "right" }}>
                    Edit
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.meetings.map((meeting) => {
                  const name = meeting.headline || "Untitled page";
                  return (
                    <tr key={meeting.id}>
                      <th scope="row">
                        <div className="row-title">{name}</div>
                        <div className="ml-address">
                          {meeting.status === "published" ? (
                            <a href={`${props.siteOrigin}/meetings/${meeting.slug}`} target="_blank" rel="noopener">
                              {props.address}/meetings/{meeting.slug}
                              <span className="sr-only"> (opens in a new tab)</span>
                            </a>
                          ) : (
                            `${props.address}/meetings/${meeting.slug}`
                          )}
                        </div>
                      </th>
                      <td>
                        <div className="cell-text">{meeting.type}</div>
                      </td>
                      <td>
                        <div className="cell-text">{formatShortDay(meeting.date) || "No date yet"}</div>
                      </td>
                      <td>
                        <span className={meeting.status === "published" ? "pill pill-ok" : "pill pill-warn"}>
                          {meeting.status === "published" ? "Published" : "Draft"}
                        </span>
                        {meeting.hasChanges ? <div className="row-note">Changes not published</div> : null}
                      </td>
                      <td>
                        <div className="ml-actions">
                          {meeting.status === "published" ? (
                            <button
                              type="button"
                              className="btn btn-small"
                              disabled={pending}
                              aria-label={`Take down ${name}`}
                              onClick={() => run(() => unpublishMeetingAction(props.slug, meeting.id))}
                            >
                              Take down
                            </button>
                          ) : null}
                          <Link href={`${base}/${meeting.id}`} className="iconbtn" aria-label={`Edit ${name}`}>
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4 20h4l10-10-4-4L4 16zM13 7l4 4" />
                            </svg>
                          </Link>
                          <button
                            type="button"
                            className="iconbtn"
                            disabled={pending}
                            aria-label={`Remove ${name}`}
                            onClick={() => {
                              const warning =
                                meeting.status === "published"
                                  ? `Remove "${name}"? Visitors will no longer be able to open it. The people who asked about it stay on your board.`
                                  : `Remove "${name}"? The people who asked about it stay on your board.`;
                              if (window.confirm(warning)) run(() => removeMeetingAction(props.slug, meeting.id));
                            }}
                          >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="help" style={{ marginTop: 12 }}>
          A page whose date has passed stays up, without its form.
        </p>
      </section>

      <section className="card" id="time-zone" aria-labelledby="tz-h">
        <h2 className="h2" id="tz-h">
          Time zone
        </h2>
        <p className="help">Meeting times are written in this time zone, and the dates on your dashboard are shown in it.</p>
        <div className="ml-zone">
          <div>
            <label className="lbl" htmlFor="tz-zone">
              Your time zone
            </label>
            <select id="tz-zone" className="field" value={zone} onChange={(event) => setZone(event.target.value)}>
              {props.timeZones.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn" disabled={pending || zone === props.timeZone} onClick={() => run(() => setTimeZoneAction(props.slug, zone))}>
            Save time zone
          </button>
        </div>
      </section>
    </div>
  );
}
