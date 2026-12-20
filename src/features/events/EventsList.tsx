"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { NewRecipientsNotice } from "@/features/recipients/NewRecipientsNotice";
import type { RecipientOffer } from "@/features/recipients/rules";
import { Cross, Pencil, Plus } from "@/features/speakers/parts";
import type { CoHostItem } from "@/server/event-hosts";
import { removeEventAction, unpublishEventAction, type EventState } from "./actions";
import type { EventListItem } from "./store";
import "./event-setup.css";

const STATUS: Record<EventListItem["status"], { label: string; className: string }> = {
  draft: { label: "Draft", className: "pill pill-warn" },
  published: { label: "Published", className: "pill pill-ok" },
  ended: { label: "Ended", className: "pill pill-ended" },
};

/** "12 of 40 seats", "12 signed up", and who is waiting. */
function signupLine(event: EventListItem): { main: string; extra: string } {
  const { confirmed, requested, waitlist } = event.counts;
  const main = event.seats !== null ? `${confirmed} of ${event.seats} seats` : `${confirmed} confirmed`;
  const extra = [requested > 0 ? `${requested} waiting for approval` : "", waitlist > 0 ? `${waitlist} on the waitlist` : ""].filter(Boolean).join(", ");
  return { main, extra };
}

/**
 * Dashboard, Events: every event on the site, and the events this person
 * co-hosts for other groups. The list is not drawn in the design; it uses
 * the same parts as the screens that are, as Group meeting pages does.
 */
export function EventsList(props: {
  slug: string;
  address: string;
  siteOrigin: string;
  events: EventListItem[];
  /** Chairs who joined after some upcoming events were published, and those events. */
  offers: RecipientOffer[];
  coHosting: CoHostItem[];
}) {
  const router = useRouter();
  const [state, setState] = useState<EventState>({ ok: true });
  const [pending, start] = useTransition();
  const base = `/dashboard/${props.slug}/events`;

  const run = (work: () => Promise<EventState>) =>
    start(async () => {
      const result = await work();
      setState(result);
      if (result.ok) router.refresh();
    });

  return (
    <div className="es">
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Events</h1>
        </div>
        <Link href={`${base}/new`} className="btn btn-primary">
          <Plus /> New event
        </Link>
      </header>
      <p className="page-lead">An event page with sign-up, seats and a waitlist, for one day or several. Every sign-up lands on your Guests &amp; leads board.</p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <NewRecipientsNotice slug={props.slug} kind="event" offers={props.offers} />

      <section className="card" aria-labelledby="el-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="el-h">
          Your events
        </h2>
        {props.events.length === 0 ? (
          <div className="note">No events yet. Choose New event to make your first one.</div>
        ) : (
          <div className="t-scroll">
            <table className="t el-table" aria-labelledby="el-h" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "30%" }}>
                    Event
                  </th>
                  <th scope="col" style={{ width: "16%" }}>
                    Dates
                  </th>
                  <th scope="col" style={{ width: "18%" }}>
                    Sign-ups
                  </th>
                  <th scope="col" style={{ width: "13%" }}>
                    Status
                  </th>
                  <th scope="col" style={{ width: "23%", textAlign: "right" }}>
                    Edit
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.events.map((event) => {
                  const line = signupLine(event);
                  const live = event.status !== "draft";
                  return (
                    <tr key={event.id}>
                      <th scope="row">
                        <div className="row-title">{event.name}</div>
                        <div className="el-address">
                          {live ? (
                            <a href={`${props.siteOrigin}/events/${event.slug}`} target="_blank" rel="noopener">
                              {props.address}/events/{event.slug}
                              <span className="sr-only"> (opens in a new tab)</span>
                            </a>
                          ) : (
                            `${props.address}/events/${event.slug}`
                          )}
                        </div>
                      </th>
                      <td>
                        <div className="cell-text">{event.dates || "No date yet"}</div>
                      </td>
                      <td>
                        <Link href={`${base}/${event.id}/sign-ups`} className="cell-text" aria-label={`Sign-ups for ${event.name}: ${line.main}${line.extra ? `, ${line.extra}` : ""}`}>
                          {line.main}
                        </Link>
                        {line.extra ? <div className="row-note">{line.extra}</div> : null}
                      </td>
                      <td>
                        <span className={STATUS[event.status].className}>{STATUS[event.status].label}</span>
                        {event.hasChanges ? <div className="row-note">Changes not published</div> : null}
                      </td>
                      <td>
                        <div className="el-actions">
                          {live ? (
                            <button
                              type="button"
                              className="btn btn-small"
                              disabled={pending}
                              aria-label={`Take down ${event.name}`}
                              onClick={() => run(() => unpublishEventAction(props.slug, event.id))}
                            >
                              Take down
                            </button>
                          ) : null}
                          <Link href={`${base}/${event.id}`} className="iconbtn" aria-label={`Edit ${event.name}`}>
                            <Pencil />
                          </Link>
                          <button
                            type="button"
                            className="iconbtn"
                            disabled={pending}
                            aria-label={`Remove ${event.name}`}
                            onClick={() => {
                              const warning = live
                                ? `Remove "${event.name}"? Visitors will no longer be able to open it. The people who signed up stay on your board.`
                                : `Remove "${event.name}"? The people who signed up stay on your board.`;
                              if (window.confirm(warning)) run(() => removeEventAction(props.slug, event.id));
                            }}
                          >
                            <Cross />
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
          An event that has ended stays up, with its recap in place of the sign-up form.
        </p>
      </section>

      {props.coHosting.length > 0 ? <CoHostedCard items={props.coHosting} /> : null}
    </div>
  );
}

/** "Events you co-host": events other chairs invited this person to co-host. */
export function CoHostedCard({ items }: { items: CoHostItem[] }) {
  return (
    <section className="card" aria-labelledby="ec-h">
      <h2 className="h2" id="ec-h">
        Events you co-host
      </h2>
      <p className="help">Events other chairs invited you to co-host. You see each one, its page and its sign-ups, and nothing else of their site.</p>
      <ul className="el-cohosted">
        {items.map((item) => (
          <li key={item.hostId}>
            <div className="es-min">
              <div className="row-title">{item.eventName}</div>
              <div className="row-note">
                {item.siteName}
                {item.dates ? ` · ${item.dates}` : ""}
              </div>
            </div>
            <Link href={`/co-host/${item.siteSlug}/${item.eventId}`} className="btn btn-small" aria-label={`Open ${item.eventName}`}>
              Open
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
