"use client";

import { useActionState, useId } from "react";
import { ASK_FIELDS, askLabels, type AskField } from "@/features/meetings/rules";
import { setGuestFormAction, type FormState } from "./actions";
import type { GuestFormRow } from "./guest-forms";

const idle: FormState = { ok: true };

/** The column headings: short, as the fields are called on a company's form. */
const HEADS = askLabels(false);

const box = { width: 24, height: 24, margin: 0 } as const;

function Row({ row }: { row: GuestFormRow }) {
  const [state, action, pending] = useActionState(setGuestFormAction, idle);
  const id = useId();
  const formId = `${id}-form`;
  const labels = askLabels(row.form.firm);
  return (
    <tr>
      <th scope="row">
        <div className="row-title">{row.programName}</div>
      </th>
      {ASK_FIELDS.map((field: AskField) =>
        field === "revenue" && !row.askRevenue ? (
          <td key={field} className="center">
            <span style={{ fontSize: 13, color: "var(--body)" }}>Not asked</span>
          </td>
        ) : (
          <td key={field} className="center">
            <input
              type="checkbox"
              form={formId}
              name="ask"
              value={field}
              defaultChecked={row.form.ask[field]}
              aria-label={`${labels[field]}, on for new ${row.programName} pages`}
              style={box}
            />
          </td>
        ),
      )}
      <td className="center">
        <input type="checkbox" form={formId} name="firm" value="yes" defaultChecked={row.form.firm} aria-label={`Call the company a firm on ${row.programName} pages`} style={box} />
      </td>
      <td>
        <form id={formId} action={action} className="upload-row">
          <input type="hidden" name="programId" value={row.programId} />
          <button type="submit" className="btn btn-small" disabled={pending}>
            Save
          </button>
          <span role="status" className={state.message ? (state.ok ? "help" : "form-error") : "sr-only"}>
            {state.message ?? ""}
          </span>
        </form>
      </td>
    </tr>
  );
}

/**
 * Guest form fields: what the guest request form of a new group meeting
 * page starts with, for each meeting type. A chair still switches each
 * field on or off for their own page.
 */
export function GuestFormsTable({ rows }: { rows: GuestFormRow[] }) {
  return (
    <div className="t-scroll">
      <table className="t" style={{ minWidth: 1180 }}>
        <thead>
          <tr>
            <th scope="col">Meeting type</th>
            {ASK_FIELDS.map((field) => (
              <th scope="col" key={field} className="center">
                {HEADS[field]}
              </th>
            ))}
            <th scope="col" className="center">
              Calls it a firm
            </th>
            <th scope="col">
              <span className="sr-only">Save</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <Row key={row.programId} row={row} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
