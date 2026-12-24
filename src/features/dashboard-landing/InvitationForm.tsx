"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { requestInvitationAction } from "./actions";
import { answerName, OTHER, OTHER_MAX, otherName, type PublicForm, type PublicQuestion } from "./invitation";
import type { RequestFormState } from "./requests";

const idle: RequestFormState = { status: "idle" };

const FIXED = [
  { name: "name", label: "Your name", type: "text", autoComplete: "name", max: 160 },
  { name: "company", label: "Company name", type: "text", autoComplete: "organization", max: 160 },
  { name: "email", label: "Email", type: "email", autoComplete: "email", max: 254 },
  { name: "phone", label: "Phone", type: "tel", autoComplete: "tel", max: 40 },
] as const;

/**
 * The form under "Ask for your invitation". It posts to the server and the
 * page comes back with the answer, so it works with scripts switched off.
 */
export function InvitationForm({ form, signIn, preview }: { form: PublicForm; signIn: string; preview?: boolean }) {
  const [state, action, pending] = useActionState(requestInvitationAction, idle);
  const errors = state.errors ?? {};
  const values = state.values ?? {};
  const top = useRef<HTMLParagraphElement>(null);

  // The answer appears where the form was: whoever cannot see it is taken to it.
  useEffect(() => {
    if (state.status !== "idle") top.current?.focus();
  }, [state]);

  const already = (
    <p>
      Already invited? <a href={signIn}>Sign in</a>
    </p>
  );

  if (state.status === "sent") {
    return (
      <div className="dl-form">
        <p className="dl-thanks" role="status" tabIndex={-1} ref={top}>
          {form.thankYou}
        </p>
        <div className="dl-form-foot">{already}</div>
      </div>
    );
  }

  const problem = (name: string) =>
    errors[name] ? (
      <p className="dl-problem" id={`dl-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const marked = (name: string) => ({ "aria-invalid": errors[name] ? (true as const) : undefined, "aria-describedby": errors[name] ? `dl-${name}-error` : undefined });

  const text = (question: PublicQuestion) => {
    const name = answerName(question.id);
    const shared = { id: `dl-${name}`, name, className: "dl-field", placeholder: question.placeholder || undefined, defaultValue: values[name]?.[0] ?? "", required: question.required, ...marked(name) };
    return (
      <div key={question.id} className={question.kind === "long" ? "dl-ask dl-wide" : "dl-ask"}>
        <label htmlFor={`dl-${name}`}>{question.label}</label>
        {question.kind === "long" ? <textarea rows={3} maxLength={2000} {...shared} /> : <input type="text" maxLength={200} {...shared} />}
        {problem(name)}
      </div>
    );
  };

  const choice = (question: PublicQuestion) => {
    const name = answerName(question.id);
    const many = question.kind === "many";
    const options = question.hasOther ? [...question.choices, OTHER] : question.choices;
    return (
      <fieldset key={question.id} className={many || options.length > 3 ? "dl-ask dl-wide" : "dl-ask"} aria-describedby={errors[name] ? `dl-${name}-error` : undefined}>
        <legend>
          {question.label} {many ? <span>Choose all that apply</span> : null}
        </legend>
        <div className="dl-options">
          {options.map((option) => (
            <label className="dl-option" key={option}>
              <input
                type={many ? "checkbox" : "radio"}
                name={name}
                value={option}
                data-other={question.hasOther && option === OTHER ? "true" : undefined}
                defaultChecked={values[name]?.includes(option)}
                required={!many && question.required}
                aria-invalid={errors[name] ? true : undefined}
              />
              {option}
            </label>
          ))}
          {/* Shown by the stylesheet once "Other" is ticked, so it works with scripts switched off too. */}
          {question.hasOther ? (
            <input className="dl-field dl-own" type="text" name={otherName(question.id)} aria-label={`${question.label} Your own answer`} placeholder="In your own words" maxLength={OTHER_MAX} defaultValue={values[otherName(question.id)]?.[0] ?? ""} />
          ) : null}
        </div>
        {problem(name)}
      </fieldset>
    );
  };

  const ask = (question: PublicQuestion): ReactNode => (question.kind === "short" || question.kind === "long" ? text(question) : choice(question));

  return (
    // The server checks everything again; the browser's own bubbles are left off so every message reads the same.
    <form className="dl-form" aria-labelledby="dl-invite-h" noValidate action={preview ? undefined : action} onSubmit={preview ? (event) => event.preventDefault() : undefined}>
      {state.status === "error" ? (
        <p className="dl-alert" role="alert" tabIndex={-1} ref={top}>
          {state.message}
        </p>
      ) : null}
      <div className="dl-form-four">
        {FIXED.map(({ name, label, type, autoComplete, max }) => (
          <div className="dl-ask" key={name}>
            <label htmlFor={`dl-${name}`}>{label}</label>
            <input id={`dl-${name}`} className="dl-field" type={type} name={name} autoComplete={autoComplete} maxLength={max} required defaultValue={values[name]?.[0] ?? ""} {...marked(name)} />
            {problem(name)}
          </div>
        ))}
      </div>
      {form.questions.length > 0 ? <div className="dl-form-more">{form.questions.map(ask)}</div> : null}
      {form.questions.map((question) => (
        <input key={question.id} type="hidden" name="shown" value={question.id} />
      ))}
      <div className="dl-trap" aria-hidden="true">
        <label htmlFor="dl-website">Leave this field empty</label>
        <input id="dl-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <div className="dl-form-foot">
        {already}
        <button type="submit" className="dl-btn dl-gold" disabled={pending}>
          {pending ? "Sending" : "Request an invitation"}
        </button>
      </div>
      {preview ? <p className="dl-form-note">This is a preview. Visitors can send the form on the page itself.</p> : null}
    </form>
  );
}
