"use client";

import { useState, useTransition } from "react";
import { changeRoleAction, removePersonAction, type TeamState } from "./actions";

export type PersonRow = {
  kind: "member" | "invitation";
  id: string;
  name: string;
  email: string;
  roleLabel: string;
  role: string;
  /** Roles this row may be changed to, as value and label. Empty shows the role as text. */
  roleChoices: { value: string; label: string }[];
  canManage: string;
  status: "active" | "invited";
  isViewer: boolean;
  canRemove: boolean;
};

function Row({ slug, person, onResult }: { slug: string; person: PersonRow; onResult: (state: TeamState) => void }) {
  const [pending, startTransition] = useTransition();
  const shownName = person.isViewer ? `${person.name} (you)` : person.name;

  return (
    <tr>
      <th scope="row">
        <div>
          <div className="row-title break-all">{shownName}</div>
          {person.email !== person.name ? <div className="cell-text break-all" style={{ lineHeight: "normal" }}>{person.email}</div> : null}
        </div>
      </th>
      <td>
        {person.roleChoices.length > 0 ? (
          <select
            aria-label={`Role for ${person.name}`}
            className="role-select"
            value={person.role}
            disabled={pending}
            onChange={(event) => {
              const next = event.target.value;
              startTransition(async () => onResult(await changeRoleAction(slug, person.kind, person.id, next)));
            }}
          >
            {person.roleChoices.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        ) : (
          <div className="cell-strong">{person.roleLabel}</div>
        )}
      </td>
      <td>
        <div className="cell-text">{person.canManage}</div>
      </td>
      <td>
        <span className={person.status === "active" ? "pill pill-ok" : "pill pill-warn"}>
          {person.status === "active" ? "Active" : "Invite sent"}
        </span>
      </td>
      <td>
        {person.canRemove ? (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              type="button"
              className="iconbtn"
              aria-label={`Remove ${person.name}`}
              disabled={pending}
              onClick={() => {
                const question =
                  person.status === "invited"
                    ? `Remove the invitation for ${person.name}?`
                    : `Remove ${person.name}? They will no longer be able to sign in to this site.`;
                if (!window.confirm(question)) return;
                startTransition(async () => onResult(await removePersonAction(slug, person.kind, person.id)));
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        ) : null}
      </td>
    </tr>
  );
}

/** "People who can sign in": everyone with access to the site, and everyone invited. */
export function PeopleTable({ slug, people }: { slug: string; people: PersonRow[] }) {
  const [result, setResult] = useState<TeamState | null>(null);
  return (
    <>
      <div className="t-scroll">
        <table className="t" style={{ minWidth: 680 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "30%" }}>
                Person
              </th>
              <th scope="col" style={{ width: "19%" }}>
                Role
              </th>
              <th scope="col" style={{ width: "28%" }}>
                Can manage
              </th>
              <th scope="col" style={{ width: "15%" }}>
                Status
              </th>
              <th scope="col" style={{ width: "8%", textAlign: "right" }}>
                Remove
              </th>
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <Row key={`${person.kind}:${person.id}`} slug={slug} person={person} onResult={setResult} />
            ))}
          </tbody>
        </table>
      </div>
      <p
        role={result && !result.ok ? "alert" : "status"}
        className={result?.message ? (result.ok ? "help" : "form-error") : "sr-only"}
      >
        {result?.message ?? ""}
      </p>
    </>
  );
}
