"use client";

import { useRef } from "react";

export type Choice<T extends string> = { value: T; title: string; note: string; disabled?: boolean };

/**
 * The two-card choice drawn on the dashboard ("Use the address we give
 * you" / "Use my own domain"). It behaves as a radio group: one stop for
 * the Tab key, arrow keys move the choice, and the value travels with the
 * form in a hidden field.
 */
export function Choices<T extends string>(props: {
  /** The id of the heading that names the group. */
  labelledBy: string;
  name: string;
  value: T;
  onChange: (value: T) => void;
  options: Choice<T>[];
  /** Added to the group's class, for a screen that draws the cards larger. */
  className?: string;
}) {
  const group = useRef<HTMLDivElement>(null);
  const usable = props.options.filter((o) => !o.disabled);

  function move(step: number) {
    const index = usable.findIndex((o) => o.value === props.value);
    const next = usable[(index + step + usable.length) % usable.length];
    if (!next) return;
    props.onChange(next.value);
    group.current?.querySelector<HTMLButtonElement>(`[data-value="${next.value}"]`)?.focus();
  }

  return (
    <div
      ref={group}
      role="radiogroup"
      aria-labelledby={props.labelledBy}
      className={props.className ? `choices ${props.className}` : "choices"}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      <input type="hidden" name={props.name} value={props.value} />
      {props.options.map((option) => {
        const checked = option.value === props.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            className="choice"
            data-value={option.value}
            aria-checked={checked}
            disabled={option.disabled}
            tabIndex={checked ? 0 : -1}
            onClick={() => props.onChange(option.value)}
          >
            <span className="choice-dot" />
            <span className="choice-text">
              <span className="choice-title">{option.title}</span>
              <span className="choice-note">{option.note}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
