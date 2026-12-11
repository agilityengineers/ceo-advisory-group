"use client";

import { useActionState, useState } from "react";
import { EMPLOYEE_RANGES, REVENUE_RANGES } from "@/features/leads/rules";
import { speakerRequestAction } from "./public-actions";
import type { SpeakerFormState } from "./requests";

const idle: SpeakerFormState = { status: "idle" };

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

type Props = {
  /** The page name, so the server knows which speaker this is. */
  speaker: string;
  /** "seat" before the meeting, "interview" after it. */
  mode: "seat" | "interview";
  /** "Clarence Williams" or "Clarence Williams or Dana Lee". */
  hostNames: string;
  /** This page's own path, for "Back to the form". */
  again: string;
  preview?: boolean;
};

/**
 * The form at the bottom of a speaker page, and its "Request received"
 * state. It posts to the server and the page comes back with the
 * answer, so it works with scripts switched off.
 */
export function SpeakerForm(props: Props) {
  const [round, setRound] = useState(0);
  return <Round key={round} {...props} startAgain={() => setRound((current) => current + 1)} />;
}

function Round(props: Props & { startAgain: () => void }) {
  const [state, action, pending] = useActionState(speakerRequestAction, idle);
  const errors = state.errors ?? {};
  const values = state.values ?? {};
  const title = props.mode === "seat" ? "Request a guest seat" : "Book a CEO interview";

  if (state.status === "sent") {
    return (
      <div className="spk-thanks" role="status">
        <div className="spk-tick-big">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </div>
        <h3>Request received</h3>
        <p>Thank you. {props.hostNames} will be in touch to set up a short conversation.</p>
        <a
          className="spk-btn spk-btn-plain spk-btn-small"
          href={`${props.again}?again=${state.sentAt ?? 1}#next`}
          onClick={(event) => {
            event.preventDefault();
            props.startAgain();
          }}
        >
          Back to the form
        </a>
      </div>
    );
  }

  const describe = (name: string) => (errors[name] ? `s-${name}-error` : undefined);
  const problem = (name: string) =>
    errors[name] ? (
      <p className="spk-field-error" id={`s-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const input = (name: string, id: string, label: string, type: string, autoComplete: string) => (
    <div>
      <label className="spk-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className="spk-input"
        autoComplete={autoComplete}
        required
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );
  const range = (name: string, id: string, label: string, options: readonly string[]) => (
    <div>
      <label className="spk-label" htmlFor={id}>
        {label}
      </label>
      <select id={id} name={name} className="spk-input" required defaultValue={values[name] ?? ""} aria-invalid={errors[name] ? true : undefined} aria-describedby={describe(name)}>
        <option value="">Select a range</option>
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
      <h3 className="spk-form-title">{title}</h3>
      <p className="spk-form-intro">Your request goes to {props.hostNames}.</p>
      <form className="spk-form" action={props.preview ? undefined : action} noValidate onSubmit={props.preview ? (event) => event.preventDefault() : undefined}>
        <input type="hidden" name="speaker" value={props.speaker} />
        {state.status === "error" && state.message ? (
          <p className="spk-form-alert" role="alert">
            {state.message}
          </p>
        ) : null}
        <div className="spk-g2 spk-pair">
          {input("name", "s-name", "Full name", "text", "name")}
          {input("email", "s-email", "Email", "email", "email")}
        </div>
        <div className="spk-g2 spk-pair">
          {input("company", "s-co", "Company", "text", "organization")}
          {input("title", "s-title", "Title", "text", "organization-title")}
        </div>
        <div className="spk-g2 spk-pair">
          {range("employees", "s-emp", "Number of employees", EMPLOYEE_RANGES)}
          {range("revenue", "s-rev", "Annual revenue", REVENUE_RANGES)}
        </div>
        <div className="spk-trap" aria-hidden="true">
          <label htmlFor="s-website">Leave this field empty</label>
          <input id="s-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        <div>
          <label className="spk-consent">
            <input type="checkbox" name="consent" value="yes" required defaultChecked={values.consent === "yes"} aria-invalid={errors.consent ? true : undefined} aria-describedby={describe("consent")} /> I
            agree to be contacted about this meeting.
          </label>
          {problem("consent")}
        </div>
        <button type="submit" className="spk-btn spk-btn-accent spk-submit" disabled={pending}>
          {title} <Arrow />
        </button>
        {props.preview ? <p className="spk-preview-note">This is a preview. Visitors can send the form once the page is published.</p> : null}
      </form>
    </>
  );
}
