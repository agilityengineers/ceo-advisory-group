"use client";

import { useActionState } from "react";
import { EMPLOYEE_RANGES, REVENUE_RANGES, US_STATES } from "@/features/leads/rules";
import { requestInterviewAction } from "./actions";
import type { InterviewFormState } from "./requests";
import { INTERVIEW } from "./rules";

const idle: InterviewFormState = { status: "idle" };

/**
 * The form on the CEO interview page, and its "Request received" state
 * for a site with no booking link. It posts to the server and the page
 * comes back with the answer, so it works with scripts switched off.
 */
export function InterviewForm(props: {
  /** Where the visitor came from, as the link that brought them said. */
  from: string;
  /** "Clarence Williams" or "Clarence Williams or Dana Lee". */
  inTouch: string;
  /** Who the request goes to besides the chair, in a sentence. */
  alsoGoesTo?: string;
  /** What the button says: the visitor goes on to pick a time, or just sends the request. */
  button: string;
  /** What the visitor is told once the form is sent. Left out, that the chair will set up the call. */
  sent?: string;
  /** Also ask which city and state the visitor is in: the platform's own site does, where nobody is their chair yet. */
  askPlace?: boolean;
  /** In the private preview the form is shown but does not send. */
  preview?: boolean;
}) {
  const [state, action, pending] = useActionState(requestInterviewAction, idle);
  const errors = state.errors ?? {};
  const values = state.values ?? {};

  if (state.status === "sent") {
    return (
      <div className="iv-card iv-thanks" role="status">
        <div className="iv-tick">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </div>
        <h2>Request received</h2>
        <p>{props.sent ?? `${props.inTouch} will be in touch to set up a 15-minute call.`}</p>
      </div>
    );
  }

  const describe = (name: string) => (errors[name] ? `iv-${name}-error` : undefined);
  const problem = (name: string) =>
    errors[name] ? (
      <p className="iv-field-error" id={`iv-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const input = (name: string, label: string, type: string, autoComplete: string) => (
    <div>
      <label className="iv-label" htmlFor={`iv-${name}`}>
        {label}
      </label>
      <input
        id={`iv-${name}`}
        name={name}
        type={type}
        className="iv-input"
        autoComplete={autoComplete}
        required
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );
  const range = (name: string, label: string, options: readonly string[]) => (
    <div>
      <label className="iv-label" htmlFor={`iv-${name}`}>
        {label}
      </label>
      <select
        // Made afresh when the server sends an answer back, so what was chosen is still chosen: a list keeps no other memory of it.
        key={values[name] ?? ""}
        id={`iv-${name}`}
        name={name}
        className="iv-input"
        required
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      >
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
    // The server checks everything again; the browser's own bubbles are left off so every message reads the same.
    <form className="iv-card iv-form" action={props.preview ? undefined : action} noValidate onSubmit={props.preview ? (event) => event.preventDefault() : undefined}>
      <input type="hidden" name="from" value={props.from} />
      {state.status === "error" && state.message ? (
        <p className="iv-alert" role="alert">
          {state.message}
        </p>
      ) : null}
      {input("name", "Full name", "text", "name")}
      <div className="iv-pair">
        {input("email", "Email", "email", "email")}
        {input("phone", "Mobile phone", "tel", "tel")}
      </div>
      <div className="iv-pair">
        {input("company", "Company", "text", "organization")}
        {input("title", "Title", "text", "organization-title")}
      </div>
      {props.askPlace ? (
        <div className="iv-pair">
          {input("city", "City", "text", "address-level2")}
          <div>
            <label className="iv-label" htmlFor="iv-state">
              State
            </label>
            <select
              key={values.state ?? ""}
              id="iv-state"
              name="state"
              className="iv-input"
              autoComplete="address-level1"
              required
              defaultValue={values.state ?? ""}
              aria-invalid={errors.state ? true : undefined}
              aria-describedby={describe("state")}
            >
              <option value="">Select a state</option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
            {problem("state")}
          </div>
        </div>
      ) : null}
      <div className="iv-pair">
        {range("employees", "Number of employees", EMPLOYEE_RANGES)}
        {range("revenue", "Annual revenue", REVENUE_RANGES)}
      </div>
      <div>
        <label className="iv-label" htmlFor="iv-message">
          What would you like to get from the call? <span className="iv-optional">(optional)</span>
        </label>
        <textarea
          id="iv-message"
          name="message"
          rows={3}
          className="iv-input"
          maxLength={2000}
          defaultValue={values.message ?? ""}
          aria-invalid={errors.message ? true : undefined}
          aria-describedby={describe("message")}
        />
        {problem("message")}
      </div>
      <div className="iv-trap" aria-hidden="true">
        <label htmlFor="iv-website">Leave this field empty</label>
        <input id="iv-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <div>
        <label className="iv-consent">
          <input
            type="checkbox"
            name="consent"
            value="yes"
            required
            defaultChecked={values.consent === "yes"}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={describe("consent")}
          />{" "}
          {INTERVIEW.consent}
        </label>
        {props.alsoGoesTo ? <p className="iv-note">{props.alsoGoesTo}</p> : null}
        {problem("consent")}
      </div>
      <button type="submit" className="iv-button" disabled={pending}>
        {props.button}{" "}
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
      {props.preview ? <p className="iv-note">This is a preview. Visitors can send the form on your site.</p> : null}
    </form>
  );
}
