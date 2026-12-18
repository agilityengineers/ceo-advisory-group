"use client";

import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import type { StepState } from "./actions";

/**
 * The pieces every Get started step is made of: a labelled field, the
 * message a save answers with, and the row of buttons under a step.
 */

export const IDLE: StepState = { ok: true };

export function TextField(props: {
  id: string;
  name?: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  maxLength?: number;
  wide?: boolean;
  help?: string;
  error?: string;
}) {
  const errorId = `${props.id}-error`;
  const helpId = `${props.id}-help`;
  const described = [props.help ? helpId : null, props.error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className={props.wide ? "wide" : undefined}>
      <label className="lbl" htmlFor={props.id}>
        {props.label}
      </label>
      <input
        id={props.id}
        name={props.name}
        className="field"
        type={props.type ?? "text"}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder={props.placeholder}
        autoComplete={props.autoComplete ?? "off"}
        maxLength={props.maxLength}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={described}
      />
      {props.help ? (
        <p className="help" id={helpId}>
          {props.help}
        </p>
      ) : null}
      {props.error ? (
        <p className="form-error" id={errorId}>
          {props.error}
        </p>
      ) : null}
    </div>
  );
}

export function SelectField(props: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  /** The first choice, for "not said yet". */
  empty?: string;
  wide?: boolean;
  help?: string;
  error?: string;
}) {
  const errorId = `${props.id}-error`;
  const helpId = `${props.id}-help`;
  const described = [props.help ? helpId : null, props.error ? errorId : null].filter(Boolean).join(" ") || undefined;
  const select = useRef<HTMLSelectElement>(null);
  // Once a save has been answered the browser puts every select of the form
  // back to the choice it was first drawn with, though the step still holds
  // the one the person made. After a refused save this shows their choice again.
  useEffect(() => {
    if (select.current && select.current.value !== props.value) select.current.value = props.value;
  });
  return (
    <div className={props.wide ? "wide" : undefined}>
      <label className="lbl" htmlFor={props.id}>
        {props.label}
      </label>
      <select
        ref={select}
        id={props.id}
        className="field"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={described}
      >
        {props.empty !== undefined ? <option value="">{props.empty}</option> : null}
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {props.help ? (
        <p className="help" id={helpId}>
          {props.help}
        </p>
      ) : null}
      {props.error ? (
        <p className="form-error" id={errorId}>
          {props.error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * What the last save answered. Always on the page, so a screen reader
 * hears it arrive. The step's button is at the foot of the step and this
 * is at its head, so a refused save is put in front of the person: focus
 * goes to the first field marked, which brings it and its message into
 * view; when no field is marked, this message is scrolled into view.
 */
export function StepMessage(props: { state: StepState }) {
  const { state } = props;
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.ok || !state.message) return;
    const marked = box.current?.closest("form")?.querySelector<HTMLElement>('[aria-invalid="true"]');
    if (marked) marked.focus();
    else box.current?.scrollIntoView({ block: "nearest" });
  }, [state]);
  // A refusal is a new element each time, so the same words said twice are announced twice.
  return (
    <div
      key={state.at ?? 0}
      ref={box}
      role={state.message && !state.ok ? "alert" : "status"}
      className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}
    >
      {state.message ?? ""}
    </div>
  );
}

/**
 * A button that sends the step. While the save is on its way it takes no
 * second press, but it is not switched off: a button switched off while it
 * has focus drops the keyboard's place on the page, and a refused save
 * would leave the person at the top of the page again.
 */
export function StepButton(props: { pending: boolean; primary?: boolean; name?: string; value?: string; children: ReactNode }) {
  return (
    <button
      type="submit"
      name={props.name}
      value={props.value}
      className={props.primary ? "btn btn-primary" : "btn"}
      aria-disabled={props.pending ? true : undefined}
      onClick={(event) => {
        if (props.pending) event.preventDefault();
      }}
    >
      {props.children}
    </button>
  );
}

/** Back, the step's own button, and Skip this step. */
export function StepActions(props: {
  /** The step before this one, or null on the first. */
  back: string | null;
  /** The step after this one. Null on the last, which cannot be skipped. */
  skip: string | null;
  pending: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="gs-actions">
      {props.back ? (
        <Link href={props.back} className="btn">
          Back
        </Link>
      ) : null}
      {props.children ?? (
        <StepButton pending={props.pending} primary>
          {props.pending ? "Saving" : "Save and continue"}
        </StepButton>
      )}
      {props.skip ? (
        <Link href={props.skip} className="gs-skip">
          Skip this step
        </Link>
      ) : null}
    </div>
  );
}
