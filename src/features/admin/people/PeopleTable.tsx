"use client";

import { useActionState, useState, useTransition } from "react";
import { Switch } from "@/ui/Switch";
import { changeMemberRoleAction, setMemberFullAccessAction, viewAsAction, type ViewAsState } from "./actions";
import type { PersonAccess, PersonRow } from "./store";
import "./people.css";

const idle: ViewAsState = { ok: true };

function Person({ person }: { person: PersonRow }) {
  const [state, action, pending] = useActionState(viewAsAction, idle);
  const called = person.name ?? person.email;
  return (
    <tr>
      <th scope="row">
        <div className="row-title break-all">{called}</div>
        {person.name ? <div className="row-note break-all">{person.email}</div> : null}
      </th>
      <td>
        {person.access.length === 0 ? (
          <span className="pill">Not linked to a site</span>
        ) : (
          <ul className="pp-access">
            {person.access.map((item) => (
              <li key={`${item.role}:${item.site}`}>
                <span className="cell-strong">{item.role}</span>
                <span className="cell-text">, {item.site}</span>
                {item.member ? <MemberControls called={called} item={item} member={item.member} /> : null}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td>
        <form action={action}>
          <input type="hidden" name="userId" value={person.userId} />
          <button type="submit" className="btn btn-small" disabled={pending} aria-label={`View as ${called}`}>
            {pending ? "Opening" : "View as"}
          </button>
          <div role="alert" className={state.message ? "form-error" : "sr-only"}>
            {state.message ?? ""}
          </div>
        </form>
      </td>
    </tr>
  );
}

/**
 * A co-chair's or an assistant's role on one site, and an assistant's Full
 * access. Only the super admin sees this screen, and the server checks again.
 */
function MemberControls(props: { called: string; item: PersonAccess; member: NonNullable<PersonAccess["member"]> }) {
  const { called, item, member } = props;
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <div className="pp-member">
      <label className="pp-member-item">
        <span className="sr-only">Role for {called} on {item.site}</span>
        <select
          className="pp-role"
          value={member.role}
          disabled={pending}
          onChange={(event) => {
            const next = event.target.value;
            setMessage(null);
            startTransition(async () => {
              const result = await changeMemberRoleAction(member.siteSlug, member.memberId, next);
              if (!result.ok) setMessage(result.message);
            });
          }}
        >
          <option value="co_chair">Co-chair</option>
          <option value="assistant">Assistant</option>
        </select>
      </label>
      {member.role === "assistant" ? (
        <span className="pp-member-item">
          <span aria-hidden="true">Full access</span>
          <Switch
            label={`Full access for ${called} on ${item.site}`}
            checked={member.fullAccess}
            onChange={(next) => setMemberFullAccessAction(member.siteSlug, member.memberId, next)}
          />
        </span>
      ) : null}
      <div role="alert" className={message ? "form-error" : "sr-only"}>
        {message ?? ""}
      </div>
    </div>
  );
}

const countOf = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** Everyone who has signed in, each with View as, and a field to find one of them. */
export function PeopleTable({ people }: { people: PersonRow[] }) {
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const shown = wanted
    ? people.filter((person) =>
        [person.name ?? "", person.email, ...person.access.flatMap((item) => [item.role, item.site])].some((text) => text.toLowerCase().includes(wanted)),
      )
    : people;

  if (people.length === 0) return <p className="prose">Nobody else has signed in yet. A person appears here once they have set their password.</p>;
  return (
    <>
      <div className="pp-find">
        <label className="lbl" htmlFor="pp-find">
          Find a person
        </label>
        <input
          id="pp-find"
          type="search"
          className="field"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, email address or site"
          autoComplete="off"
        />
        <p className="help" role="status">
          {shown.length === people.length ? countOf(people.length) : `${shown.length} of ${countOf(people.length)}`}
        </p>
      </div>
      {shown.length === 0 ? (
        <p className="prose">Nobody matches that.</p>
      ) : (
        <div className="t-scroll" style={{ marginTop: 12 }} role="region" aria-label="People" tabIndex={0}>
          <table className="t" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "38%" }}>
                  Person
                </th>
                <th scope="col" style={{ width: "42%" }}>
                  What they can open
                </th>
                <th scope="col" style={{ width: "20%" }}>
                  <span className="sr-only">View as</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((person) => (
                <Person key={person.userId} person={person} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
