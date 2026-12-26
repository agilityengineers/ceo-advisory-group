"use client";

import { useState } from "react";
import { isInvitation, needsAttention, OUTCOME_LABEL, OUTCOME_MEANING, type EmailRow, type Outcome } from "./rules";
import "./email-log.css";

const SHOW = [
  { value: "all", label: "Every message" },
  { value: "attention", label: "Needs a look" },
  { value: "invitations", label: "Invitations" },
] as const;
type Show = (typeof SHOW)[number]["value"];

function pillClass(outcome: Outcome): string {
  if (outcome === "delivered") return "pill pill-ok";
  return needsAttention(outcome) ? "pill pill-warn" : "pill";
}

const countOf = (n: number) => (n === 1 ? "1 message" : `${n} messages`);

/** The latest messages, with Find and Show. Nothing here changes anything. */
export function EmailLogTable({ rows }: { rows: EmailRow[] }) {
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("all");
  const wanted = query.trim().toLowerCase();
  const shown = rows.filter((row) => {
    if (show === "attention" && !needsAttention(row.outcome)) return false;
    if (show === "invitations" && !isInvitation(row.kind)) return false;
    return !wanted || [row.to, row.what, row.subject, row.site, row.fromName].some((text) => text.toLowerCase().includes(wanted));
  });
  const outcomes = [...new Set(shown.map((row) => row.outcome))];

  if (rows.length === 0) return <p className="prose">Nothing has been sent yet.</p>;
  return (
    <>
      <div className="el-find">
        <div>
          <label className="lbl" htmlFor="el-find">
            Find a message
          </label>
          <input
            id="el-find"
            type="search"
            className="field"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Email address, site or subject"
            autoComplete="off"
          />
        </div>
        <div>
          <label className="lbl" htmlFor="el-show">
            Show
          </label>
          <select id="el-show" className="field" value={show} onChange={(event) => setShow(event.target.value as Show)}>
            {SHOW.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="help" role="status">
        {shown.length === rows.length ? countOf(rows.length) : `${shown.length} of ${countOf(rows.length)}`}
      </p>
      {shown.length === 0 ? (
        <p className="prose">No message matches that.</p>
      ) : (
        <>
          <div className="t-scroll" style={{ marginTop: 12 }} role="region" aria-label="Messages" tabIndex={0}>
            <table className="t" style={{ minWidth: 820 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "17%" }}>
                    Sent
                  </th>
                  <th scope="col" style={{ width: "27%" }}>
                    To
                  </th>
                  <th scope="col" style={{ width: "30%" }}>
                    Message
                  </th>
                  <th scope="col" style={{ width: "26%" }}>
                    What became of it
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <span className="cell-text">{row.when}</span>
                    </td>
                    <th scope="row">
                      <div className="row-title break-all">{row.to}</div>
                      {row.site ? <div className="row-note">{row.site}</div> : null}
                    </th>
                    <td>
                      <div className="cell-strong">{row.what}</div>
                      <div className="row-note">{row.subject}</div>
                    </td>
                    <td>
                      <span className={pillClass(row.outcome)}>{OUTCOME_LABEL[row.outcome]}</span>
                      {row.detail ? <div className="row-note">{row.detail}</div> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="el-key" aria-label="What each word means">
            {outcomes.map((outcome) => (
              <li key={outcome}>
                <span className="cell-strong">{OUTCOME_LABEL[outcome]}.</span> {OUTCOME_MEANING[outcome]}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
