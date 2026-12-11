"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { invitePersonAction, type TeamState } from "./actions";

const idle: TeamState = { ok: true };

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary" disabled={pending}>
      {pending ? "Sending" : "Send invite"}
    </button>
  );
}

/** "Invite a person": an email address and a role. */
export function InviteForm(props: { slug: string; roles: { value: string; label: string }[] }) {
  const [state, setState] = useState<TeamState>(idle);
  // Held here so a refused invitation keeps what was typed.
  const [email, setEmail] = useState("");
  const [role, setRole] = useState(props.roles[0]?.value ?? "assistant");
  const failed = Boolean(state.message) && !state.ok;

  return (
    <form
      action={async (formData) => {
        const result = await invitePersonAction(props.slug, idle, formData);
        setState(result);
        if (result.ok) setEmail("");
      }}
      noValidate
    >
      <div className="invite-row">
        <div style={{ flex: "2 1 260px", minWidth: 0 }}>
          <label className="lbl" htmlFor="in-email">
            Email address
          </label>
          <input
            id="in-email"
            name="email"
            className="field"
            type="email"
            placeholder="name@company.com"
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            aria-invalid={failed ? true : undefined}
            aria-describedby="in-status"
          />
        </div>
        <div style={{ flex: "1 1 160px", minWidth: 0 }}>
          <label className="lbl" htmlFor="in-role">
            Role
          </label>
          <select id="in-role" name="role" className="field" value={role} onChange={(event) => setRole(event.target.value)}>
            {props.roles.map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </div>
        <SendButton />
      </div>
      <p role={failed ? "alert" : "status"} id="in-status" className={state.message ? (failed ? "form-error" : "help") : "sr-only"}>
        {state.message ?? ""}
      </p>
    </form>
  );
}
