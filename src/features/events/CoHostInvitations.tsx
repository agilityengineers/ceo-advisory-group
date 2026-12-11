"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { CoHostItem } from "@/server/event-hosts";
import { acceptCoHostAction, declineCoHostAction, type EventState } from "./actions";
import "./event-setup.css";

/** Invitations to co-host an event, waiting for this person's answer. */
export function CoHostInvitations({ items }: { items: CoHostItem[] }) {
  const router = useRouter();
  const [state, setState] = useState<EventState>({ ok: true });
  const [pending, start] = useTransition();
  return (
    <section className="card" aria-labelledby="ci-h">
      <h2 className="h2" id="ci-h">
        Invitations to co-host
      </h2>
      <p className="help">Accept to work on the event with its hosts: its page, its sign-ups and the sign-up emails. You see that one event and nothing else of their site.</p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>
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
            <div className="el-actions">
              <button
                type="button"
                className="btn btn-small"
                disabled={pending}
                aria-label={`Decline ${item.eventName}`}
                onClick={() =>
                  start(async () => {
                    const result = await declineCoHostAction(item.hostId);
                    setState(result);
                    if (result.ok) router.refresh();
                  })
                }
              >
                Decline
              </button>
              <button
                type="button"
                className="btn btn-small btn-primary"
                disabled={pending}
                aria-label={`Accept ${item.eventName}`}
                onClick={() =>
                  start(async () => {
                    const result = await acceptCoHostAction(item.hostId);
                    setState(result);
                    if (result.ok && result.href) router.push(result.href);
                  })
                }
              >
                Accept
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
