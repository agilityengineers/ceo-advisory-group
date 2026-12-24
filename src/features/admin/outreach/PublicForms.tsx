"use client";

import { useActionState } from "react";
import { Arrow } from "@/features/auth/AuthFrame";
import { feedbackAction, joinAction, unsubscribeAction, type UnsubscribeState } from "./public-actions";
import type { FeedbackState, JoinState } from "./requests";
import { ANSWER_LIMIT } from "./rules";

/** A field people never see, which only a robot fills in. */
function Trap({ id }: { id: string }) {
  return (
    <div className="op-trap" aria-hidden="true">
      <label htmlFor={id}>Leave this field empty</label>
      <input id={id} name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
    </div>
  );
}

const idleJoin: JoinState = { status: "idle" };

/** The join link's form: the chair's name, the site's name and its address. */
export function JoinForm(props: { token: string; rootDomain: string }) {
  const [state, action, pending] = useActionState(joinAction.bind(null, props.token), idleJoin);
  const values = state.values ?? {};
  const errors = state.errors ?? {};
  const problem = (field: string) =>
    errors[field] ? (
      <p className="op-error" id={`oj-${field}-error`}>
        {errors[field]}
      </p>
    ) : null;
  const describe = (field: string, extra?: string) => [extra, errors[field] ? `oj-${field}-error` : null].filter(Boolean).join(" ") || undefined;

  if (state.status === "done") {
    return (
      <p role="status" className="auth-sub">
        Thank you. Your site is being set up. Check your email for the link to set your password.
      </p>
    );
  }
  return (
    <form action={action} className="auth-fields" noValidate>
      {state.status === "error" && state.message ? (
        <p role="alert" className="auth-error">
          {state.message}
        </p>
      ) : null}
      <div className="op-pair">
        <div>
          <label htmlFor="oj-first">First name</label>
          <input id="oj-first" name="firstName" type="text" autoComplete="given-name" required maxLength={60} defaultValue={values.firstName ?? ""} aria-invalid={errors.firstName ? true : undefined} aria-describedby={describe("firstName")} />
          {problem("firstName")}
        </div>
        <div>
          <label htmlFor="oj-last">Last name</label>
          <input id="oj-last" name="lastName" type="text" autoComplete="family-name" required maxLength={60} defaultValue={values.lastName ?? ""} aria-invalid={errors.lastName ? true : undefined} aria-describedby={describe("lastName")} />
          {problem("lastName")}
        </div>
      </div>
      <div>
        <label htmlFor="oj-site">Site name</label>
        <input id="oj-site" name="siteName" type="text" required maxLength={80} placeholder="Your group or business name" defaultValue={values.siteName ?? ""} aria-invalid={errors.siteName ? true : undefined} aria-describedby={describe("siteName")} />
        {problem("siteName")}
      </div>
      <div>
        <label htmlFor="oj-slug">Site address</label>
        <div className="op-address">
          <input
            id="oj-slug"
            name="slug"
            type="text"
            required
            maxLength={40}
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={values.slug ?? ""}
            aria-invalid={errors.slug ? true : undefined}
            aria-describedby={describe("slug", "oj-slug-help")}
          />
          <span>.{props.rootDomain}</span>
        </div>
        <p className="op-help" id="oj-slug-help">
          Lowercase letters, numbers and hyphens. This name is kept for you. A free account starts with one page on {props.rootDomain}, and this address becomes your own with a full account.
        </p>
        {problem("slug")}
      </div>
      <Trap id="oj-website" />
      <button type="submit" className="auth-submit" disabled={pending}>
        {pending ? "Making your site" : "Create my site"} <Arrow />
      </button>
    </form>
  );
}

const idleFeedback: FeedbackState = { status: "idle" };

/** The feedback link's form: one answer for each question. */
export function FeedbackForm(props: { token: string; questions: string[]; answers: string[] }) {
  const [state, action, pending] = useActionState(feedbackAction.bind(null, props.token), idleFeedback);
  const values = state.values ?? props.answers;
  if (state.status === "done") {
    return (
      <p role="status" className="auth-sub">
        Thank you. Your answers were sent. You can use the same link to change them.
      </p>
    );
  }
  return (
    <form action={action} className="auth-fields" noValidate>
      {state.status === "error" && state.message ? (
        <p role="alert" className="auth-error">
          {state.message}
        </p>
      ) : null}
      {props.questions.map((question, index) => (
        <div key={`${index}-${question}`}>
          <input type="hidden" name="question" value={question} />
          <label htmlFor={`of-${index}`}>{question}</label>
          <textarea id={`of-${index}`} name="answer" className="op-answer" rows={3} maxLength={ANSWER_LIMIT} defaultValue={values[index] ?? ""} />
        </div>
      ))}
      <Trap id="of-website" />
      <button type="submit" className="auth-submit" disabled={pending}>
        {pending ? "Sending" : "Send"} <Arrow />
      </button>
    </form>
  );
}

const idleUnsubscribe: UnsubscribeState = { status: "idle" };

/** One button, so a mail scanner that opens the link unsubscribes nobody. */
export function UnsubscribeForm(props: { token: string }) {
  const [state, action, pending] = useActionState(unsubscribeAction, idleUnsubscribe);
  if (state.status === "done") {
    return (
      <p role="status" className="auth-sub">
        You are unsubscribed. You will get no more emails about this platform.
      </p>
    );
  }
  return (
    <form action={action} className="auth-fields">
      <input type="hidden" name="token" value={props.token} />
      {state.status === "error" && state.message ? (
        <p role="alert" className="auth-error">
          {state.message}
        </p>
      ) : null}
      <button type="submit" className="auth-submit" disabled={pending}>
        Unsubscribe
      </button>
    </form>
  );
}
