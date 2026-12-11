"use client";

import { useActionState, useState } from "react";
import { signUpAction } from "./public-actions";
import type { SignupFormState } from "./requests";
import { FORM_WORDING, thanksFor, type FormChoices, type FormKind } from "./rules";

const idle: SignupFormState = { status: "idle" };

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

type Props = {
  /** The event's page name, so the server knows which event this is. */
  event: string;
  /** Which of the drawn forms: register, request a seat, or join the waitlist. */
  kind: FormKind;
  choices: FormChoices;
  /** This page's own path, for "Sign up someone else" without scripts. */
  again: string;
  /** In the private preview the form is shown but does not send. */
  preview?: boolean;
};

/**
 * The sign-up form on an event page and its thanks, in the three drawn
 * states. It posts to the server and the page comes back with the
 * answer, so it works the same with scripts switched off.
 */
export function SignupForm(props: Props) {
  // "Sign up someone else" starts the form again from nothing.
  const [round, setRound] = useState(0);
  return <Round key={round} {...props} startAgain={() => setRound((current) => current + 1)} />;
}

function Round(props: Props & { startAgain: () => void }) {
  const [state, action, pending] = useActionState(signUpAction, idle);
  const errors = state.errors ?? {};
  const values = state.values ?? {};
  const wording = FORM_WORDING[props.kind];

  if (state.status === "sent") {
    const thanks = FORM_WORDING[state.place ? thanksFor(state.place) : props.kind];
    return (
      <div className="evt-thanks" role="status">
        <div className="evt-tick">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </div>
        <h2>{thanks.thanksTitle}</h2>
        <p>{thanks.thanksNote}</p>
        {/* A link, so it also works with scripts off: the address is new each time, which loads the page afresh. */}
        <a
          className="evt-btn evt-btn-plain"
          href={`${props.again}?again=${state.sentAt ?? 1}#signup`}
          onClick={(event) => {
            event.preventDefault();
            props.startAgain();
          }}
        >
          Sign up someone else
        </a>
      </div>
    );
  }

  const describe = (name: string) => (errors[name] ? `e-${name}-error` : undefined);
  const problem = (name: string) =>
    errors[name] ? (
      <p className="evt-field-error" id={`e-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const input = (name: string, id: string, label: string, type: string, autoComplete: string) => (
    <div className="evt-min">
      <label className="evt-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className="evt-input"
        autoComplete={autoComplete}
        required
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );
  const select = (name: string, id: string, label: string, options: string[]) => (
    <div className="evt-min">
      <label className="evt-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        className="evt-input"
        required
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      >
        <option value="">Select one</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      {problem(name)}
    </div>
  );

  return (
    <>
      <h2>{wording.title}</h2>
      <p className="evt-form-note">{wording.note}</p>
      {/* The server checks everything again; the browser's own bubbles are left off so every message reads the same. */}
      <form className="evt-form" action={props.preview ? undefined : action} noValidate onSubmit={props.preview ? (event) => event.preventDefault() : undefined}>
        <input type="hidden" name="event" value={props.event} />
        {state.status === "error" && state.message ? (
          <p className="evt-form-alert" role="alert">
            {state.message}
          </p>
        ) : null}
        {input("name", "e-name", "Full name", "text", "name")}
        <div className="evt-g2 evt-pair">
          {input("email", "e-email", "Email", "email", "email")}
          {input("phone", "e-phone", "Mobile phone", "tel", "tel")}
        </div>
        <div className="evt-g2 evt-pair">
          {input("company", "e-co", "Company", "text", "organization")}
          {input("title", "e-title", "Title", "text", "organization-title")}
        </div>
        <div className="evt-g2 evt-pair">
          {select("attendeeType", "e-role", "I am a", props.choices.types)}
          {select("groupName", "e-group", "My group or chair", props.choices.groups)}
        </div>
        <div className="evt-trap" aria-hidden="true">
          <label htmlFor="e-website">Leave this field empty</label>
          <input id="e-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        <div>
          <label className="evt-consent">
            <input type="checkbox" name="consent" value="yes" required defaultChecked={values.consent === "yes"} aria-invalid={errors.consent ? true : undefined} aria-describedby={describe("consent")} /> I
            agree to be contacted about this event.
          </label>
          {problem("consent")}
        </div>
        <button type="submit" className="evt-btn evt-btn-accent evt-submit" disabled={pending}>
          {wording.button} <Arrow />
        </button>
        {props.preview ? <p className="evt-preview-note">This is a preview. People can sign up once the event is published.</p> : null}
      </form>
    </>
  );
}
