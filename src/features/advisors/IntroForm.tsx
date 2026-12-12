"use client";

import { useActionState, useState } from "react";
import { introAction } from "./public-actions";
import type { IntroFormState } from "./requests";
import { VISTAGE_GROUPS } from "./rules";

const idle: IntroFormState = { status: "idle" };

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

type Props = {
  /** "Your request goes to the advisor and to Clarence Williams." */
  note: string;
  /** The advisors to choose from, on the Trusted Advisors page. Left out on a profile. */
  choices?: { slug: string; label: string }[];
  /** The advisor this profile belongs to. */
  advisor?: string;
  /** The private link's key, when the visitor came with it. */
  memberKey?: string | null;
  /** This page's own path, for "Back to the form". */
  again: string;
  preview?: boolean;
};

/**
 * "Request an introduction" and its "Request received" state. It posts
 * to the server and the page comes back with the answer, so it works
 * with scripts switched off.
 */
export function IntroForm(props: Props) {
  const [round, setRound] = useState(0);
  return <Round key={round} {...props} startAgain={() => setRound((current) => current + 1)} />;
}

function Round(props: Props & { startAgain: () => void }) {
  const [state, action, pending] = useActionState(introAction, idle);
  const errors = state.errors ?? {};
  const values = state.values ?? {};

  if (state.status === "sent") {
    return (
      <div className="ta-thanks" role="status">
        <div className="ta-tick-big">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </div>
        <h3>Request received</h3>
        <p>Thank you. You will hear back by email.</p>
        <a
          className="ta-btn ta-btn-plain ta-btn-small"
          href={`${props.again}${props.again.includes("?") ? "&" : "?"}again=${state.sentAt ?? 1}#intro`}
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

  const describe = (name: string) => (errors[name] ? `i-${name}-error` : undefined);
  const problem = (name: string) =>
    errors[name] ? (
      <p className="ta-field-error" id={`i-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const input = (name: string, id: string, label: string, type: string, autoComplete: string, required: boolean) => (
    <div>
      <label className="ta-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className="ta-input"
        autoComplete={autoComplete}
        required={required}
        defaultValue={values[name] ?? ""}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );

  return (
    <>
      <h3 className="ta-form-title">Request an introduction</h3>
      <p className="ta-form-intro">{props.note}</p>
      <form className="ta-form" action={props.preview ? undefined : action} noValidate onSubmit={props.preview ? (event) => event.preventDefault() : undefined}>
        {props.memberKey ? <input type="hidden" name="key" value={props.memberKey} /> : null}
        {props.advisor ? <input type="hidden" name="advisor" value={props.advisor} /> : null}
        {state.status === "error" && state.message ? (
          <p className="ta-form-alert" role="alert">
            {state.message}
          </p>
        ) : null}
        <div className="ta-g2 ta-pair">
          {input("name", "i-name", "Full name", "text", "name", true)}
          {input("email", "i-email", "Email", "email", "email", true)}
        </div>
        <div className="ta-g2 ta-pair">
          {input("company", "i-co", "Company", "text", "organization", false)}
          <div>
            <label className="ta-label" htmlFor="i-group">
              Your Vistage group
            </label>
            <select
              id="i-group"
              name="group"
              className="ta-input"
              defaultValue={values.group ?? ""}
              aria-invalid={errors.group ? true : undefined}
              aria-describedby={describe("group")}
            >
              <option value="">Select one</option>
              {VISTAGE_GROUPS.map((group) => (
                <option key={group} value={group}>
                  {group}
                </option>
              ))}
            </select>
            {problem("group")}
          </div>
        </div>
        {props.choices ? (
          <div>
            <label className="ta-label" htmlFor="i-adv">
              Advisor
            </label>
            <select
              id="i-adv"
              name="advisor"
              className="ta-input"
              defaultValue={values.advisor ?? ""}
              aria-invalid={errors.advisor ? true : undefined}
              aria-describedby={describe("advisor")}
            >
              <option value="">Not sure, please suggest one</option>
              {props.choices.map((choice) => (
                <option key={choice.slug} value={choice.slug}>
                  {choice.label}
                </option>
              ))}
            </select>
            {problem("advisor")}
          </div>
        ) : null}
        <div>
          <label className="ta-label" htmlFor="i-need">
            What do you need help with?
          </label>
          <textarea
            id="i-need"
            name="need"
            rows={3}
            className="ta-input"
            required
            defaultValue={values.need ?? ""}
            aria-invalid={errors.need ? true : undefined}
            aria-describedby={describe("need")}
          />
          {problem("need")}
        </div>
        <div className="ta-trap" aria-hidden="true">
          <label htmlFor="i-website">Leave this field empty</label>
          <input id="i-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        <button type="submit" className="ta-btn ta-btn-accent ta-submit" disabled={pending}>
          Request an introduction <Arrow />
        </button>
        {props.preview ? <p className="ta-preview-note">This is a preview. Visitors can send the form once the page is published.</p> : null}
      </form>
    </>
  );
}
