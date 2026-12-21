"use client";

import "./designs.css";

/* eslint-disable @next/next/no-img-element */

export type DesignPickerOption = {
  value: string;
  /** The choice's name, which is also the radio button's name. */
  title: string;
  /** One line under the name. Optional. */
  note?: string;
  /** A small picture of the look, from the design registry. */
  snapshot: string;
};

/**
 * The choice of a design, with a small picture of each above its name,
 * so a chair sees what they are choosing. Plain radio buttons in a
 * fieldset: the Tab key reaches the group once, arrow keys move the
 * choice, and the value travels in the form under `name`.
 *
 * The pictures are the owner's addition and are not in the drawings.
 */
export function DesignPicker(props: {
  legend: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: DesignPickerOption[];
  /** Added to the fieldset, for a screen that places it. */
  className?: string;
  /** Added to each choice, for a screen whose tests or styles name it. */
  optionClassName?: string;
  disabled?: boolean;
}) {
  return (
    <fieldset className={props.className ? `dz-picker ${props.className}` : "dz-picker"} disabled={props.disabled}>
      <legend className="lbl">{props.legend}</legend>
      <div className="dz-options">
        {props.options.map((option) => (
          <label key={option.value} className={props.optionClassName ? `dz-option ${props.optionClassName}` : "dz-option"}>
            <img className="dz-snap" src={option.snapshot} alt="" width={400} height={450} loading="lazy" decoding="async" />
            <span className="dz-name">
              <input type="radio" name={props.name} value={option.value} checked={props.value === option.value} onChange={() => props.onChange(option.value)} />{" "}
              {option.title}
            </span>
            {option.note ? <span className="dz-note">{option.note}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
