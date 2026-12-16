"use client";

import { useActionState } from "react";
import { resendChairInviteAction, type FormState } from "./actions";
import type { WaitingChairRow } from "./queries";

const idle: FormState = { ok: true };
const dateFormat = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });

function WaitingRow({ row }: { row: WaitingChairRow }) {
  const [state, action, pending] = useActionState(resendChairInviteAction, idle);
  return (
    <tr>
      <th scope="row">
        <div className="row-title">{row.siteName}</div>
        <div style={{ fontSize: 13, color: "var(--body)" }}>{row.address}</div>
      </th>
      <td>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{row.who}</div>
        <div style={{ fontSize: 13, color: "var(--body)" }}>
          {row.role === "co_chair" ? "Co-chair" : "Chair"}
          {row.who !== row.email ? `, ${row.email}` : ""}
        </div>
      </td>
      <td>
        <span className={row.expired ? "pill pill-warn" : "pill"}>{row.expired ? "Link expired" : "Invited"}</span>
        <div style={{ marginTop: 4, fontSize: 13, color: "var(--body)" }}>First sent {dateFormat.format(new Date(row.sentAt))}</div>
      </td>
      <td>
        <form action={action}>
          <input type="hidden" name="invitationId" value={row.invitationId} />
          <button type="submit" className="btn btn-small" disabled={pending} aria-label={`Resend invite to ${row.who}`}>
            {pending ? "Sending" : "Resend invite"}
          </button>
          <div role={state.ok ? "status" : "alert"} className={state.message ? (state.ok ? "help" : "form-error") : "sr-only"} style={{ marginTop: 4 }}>
            {state.message ?? ""}
          </div>
        </form>
      </td>
    </tr>
  );
}

/** Chairs and co-chairs who have not signed in yet, each with Resend invite. */
export function WaitingChairsTable({ rows }: { rows: WaitingChairRow[] }) {
  if (rows.length === 0) return <p className="prose">Every invited chair has signed in.</p>;
  return (
    <div className="t-scroll" style={{ marginTop: 12 }} role="region" aria-label="Chairs who have not signed in yet" tabIndex={0}>
      <table className="t" style={{ minWidth: 680 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: "28%" }}>
              Site
            </th>
            <th scope="col" style={{ width: "30%" }}>
              Chair
            </th>
            <th scope="col" style={{ width: "20%" }}>
              Invite
            </th>
            <th scope="col" style={{ width: "22%" }}>
              <span className="sr-only">Resend</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <WaitingRow key={row.invitationId} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
