"use client";

import { useActionState, useState } from "react";
import { EMPLOYEE_RANGES, REVENUE_RANGES } from "@/features/leads/rules";
import { requestSeatAction } from "./public-actions";
import type { GuestFormState } from "./requests";
import { OTHER, type FormFields, type GuestChoices } from "./rules";

const idle: GuestFormState = { status: "idle" };

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

/**
 * "Request a guest seat" and its "Request received" state.
 *
 * The form posts to the server and the page comes back with the answer,
 * so it works the same with scripts switched off. It asks only for what
 * the chair ticked.
 */
type Props = {
  /** The page name, so the server knows which meeting this is. */
  meeting: string;
  fields: FormFields;
  /** The site's professions and the platform's industries, for the fields that offer them. */
  choices: GuestChoices;
  /** "Clarence Williams" or "Clarence Williams and Dana Lee". */
  goesTo: string;
  /** "Clarence Williams" or "Clarence Williams or Dana Lee". */
  inTouch: string;
  /** This page's own path, for "Send another request". */
  again: string;
  /** In the private preview the form is shown but does not send. */
  preview?: boolean;
};

export function GuestForm(props: Props) {
  // "Send another request" starts the form again from nothing.
  const [round, setRound] = useState(0);
  return <Round key={round} {...props} startAgain={() => setRound((current) => current + 1)} />;
}

function Round(props: Props & { startAgain: () => void }) {
  const [state, action, pending] = useActionState(requestSeatAction, idle);
  const { fields } = props;
  const errors = state.errors ?? {};
  const values = state.values ?? {};
  const typed = (name: string): string => {
    const value = values[name];
    return typeof value === "string" ? value : "";
  };
  const ticked = new Set(Array.isArray(values.industries) ? values.industries : []);

  if (state.status === "sent") {
    return (
      <div className="mtg-thanks" role="status">
        <div className="mtg-tick">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5 9-10" />
          </svg>
        </div>
        <h2>Request received</h2>
        <p>Thank you. {props.inTouch} will be in touch to set up a short conversation before the meeting.</p>
        {/* A link, so it also works with scripts off: the address is new each time, which loads the page afresh. */}
        <a
          className="mtg-btn mtg-btn-plain"
          href={`${props.again}?again=${state.sentAt ?? 1}#rsvp`}
          onClick={(event) => {
            event.preventDefault();
            props.startAgain();
          }}
        >
          Send another request
        </a>
      </div>
    );
  }

  const describe = (name: string) => (errors[name] ? `g-${name}-error` : undefined);
  const problem = (name: string) =>
    errors[name] ? (
      <p className="mtg-field-error" id={`g-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const input = (name: string, id: string, label: string, type: string, autoComplete: string) => (
    <div>
      <label className="mtg-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        className="mtg-input"
        autoComplete={autoComplete}
        required
        defaultValue={typed(name)}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );
  const optional = (name: string, id: string, label: string, max: number) => (
    <div>
      <label className="mtg-label" htmlFor={id}>
        {label} <span className="mtg-optional">(optional)</span>
      </label>
      <input
        id={id}
        name={name}
        type="text"
        className="mtg-input"
        maxLength={max}
        defaultValue={typed(name)}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={describe(name)}
      />
      {problem(name)}
    </div>
  );
  const range = (name: string, id: string, label: string, options: readonly string[]) => (
    <div>
      <label className="mtg-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        name={name}
        className="mtg-input"
        required
        defaultValue={typed(name)}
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

  const phone = fields.phone ? input("phone", "g-phone", "Mobile phone", "tel", "tel") : null;
  const company = fields.company ? input("company", "g-co", fields.firm ? "Firm" : "Company", "text", "organization") : null;
  const title = fields.title ? input("title", "g-title", fields.firm ? "Title or role" : "Title", "text", "organization-title") : null;

  // "Other" opens its own box. It is shown by the style sheet, so it works with scripts off too.
  const profession = fields.profession ? (
    <div className="mtg-pick">
      <label className="mtg-label" htmlFor="g-prof">
        Profession
      </label>
      <select
        id="g-prof"
        name="profession"
        className="mtg-input"
        required
        defaultValue={typed("profession")}
        aria-invalid={errors.profession ? true : undefined}
        aria-describedby={describe("profession")}
      >
        <option value="">Choose your profession</option>
        {props.choices.professions.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
        <option value={OTHER}>Other</option>
      </select>
      {problem("profession")}
      <div className="mtg-other">
        <label className="mtg-label" htmlFor="g-prof-other">
          Your profession
        </label>
        <input
          id="g-prof-other"
          name="professionOther"
          type="text"
          className="mtg-input"
          maxLength={60}
          defaultValue={typed("professionOther")}
          aria-invalid={errors.professionOther ? true : undefined}
          aria-describedby={describe("professionOther")}
        />
        {problem("professionOther")}
      </div>
    </div>
  ) : null;

  const industries = fields.industries ? (
    <fieldset className="mtg-pick mtg-fieldset" aria-describedby={describe("industries")}>
      <legend className="mtg-label">Industries you serve</legend>
      <div className="mtg-boxes">
        {props.choices.industries.map((option, index) => (
          <label className="mtg-box" key={option}>
            <input type="checkbox" name="industries" value={option} id={`g-ind-${index}`} defaultChecked={ticked.has(option)} /> {option}
          </label>
        ))}
        <label className="mtg-box">
          <input type="checkbox" name="industryOther" value="yes" defaultChecked={typed("industryOther") === "yes"} /> Other
        </label>
      </div>
      {problem("industries")}
      <div className="mtg-other">
        <label className="mtg-label" htmlFor="g-ind-other">
          Other industries you serve
        </label>
        <input
          id="g-ind-other"
          name="industryOtherText"
          type="text"
          className="mtg-input"
          maxLength={200}
          defaultValue={typed("industryOtherText")}
          aria-invalid={errors.industryOtherText ? true : undefined}
          aria-describedby={describe("industryOtherText")}
        />
        {problem("industryOtherText")}
      </div>
    </fieldset>
  ) : null;

  return (
    <>
      <h2>Request a guest seat</h2>
      <p className="mtg-form-intro">Tell us a little about you. Your request goes to {props.goesTo}, who will confirm your seat.</p>
      {/* The server checks everything again; the browser's own bubbles are left off so every message reads the same. */}
      <form className="mtg-form" action={props.preview ? undefined : action} noValidate onSubmit={props.preview ? (event) => event.preventDefault() : undefined}>
        <input type="hidden" name="meeting" value={props.meeting} />
        {state.status === "error" && state.message ? (
          <p className="mtg-form-alert" role="alert">
            {state.message}
          </p>
        ) : null}
        {input("name", "g-name", "Full name", "text", "name")}
        <div className={phone ? "mtg-g2 mtg-pair" : undefined}>
          {input("email", "g-email", "Email", "email", "email")}
          {phone}
        </div>
        {company || title ? (
          <div className={company && title ? "mtg-g2 mtg-pair" : undefined}>
            {company}
            {title}
          </div>
        ) : null}
        {fields.employees || fields.revenue ? (
          <div className="mtg-ranges">
            {fields.employees ? range("employees", "g-emp", "Number of employees", EMPLOYEE_RANGES) : null}
            {fields.revenue ? range("revenue", "g-rev", "Annual revenue", REVENUE_RANGES) : null}
          </div>
        ) : null}
        {profession}
        {industries}
        {fields.idealClient ? optional("idealClient", "g-ideal", "Your ideal client", 300) : null}
        {fields.referredBy ? optional("referredBy", "g-ref", "Who referred you", 160) : null}
        {fields.message ? (
          <div>
            <label className="mtg-label" htmlFor="g-msg">
              Anything we should know? <span className="mtg-optional">(optional)</span>
            </label>
            <textarea
              id="g-msg"
              name="message"
              rows={2}
              className="mtg-input"
              maxLength={2000}
              defaultValue={typed("message")}
              aria-invalid={errors.message ? true : undefined}
              aria-describedby={describe("message")}
            />
            {problem("message")}
          </div>
        ) : null}
        <div className="mtg-trap" aria-hidden="true">
          <label htmlFor="g-website">Leave this field empty</label>
          <input id="g-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
        </div>
        <div>
          <label className="mtg-consent">
            <input type="checkbox" name="consent" value="yes" required defaultChecked={typed("consent") === "yes"} aria-invalid={errors.consent ? true : undefined} aria-describedby={describe("consent")} /> I
            agree to be contacted about this meeting.
          </label>
          {problem("consent")}
        </div>
        <button type="submit" className="mtg-btn mtg-btn-accent mtg-submit" disabled={pending}>
          Request my seat <Arrow />
        </button>
        {props.preview ? <p className="mtg-preview-note">This is a preview. Guests can send the form once the page is published.</p> : null}
      </form>
    </>
  );
}
