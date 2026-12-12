"use client";

import { useActionState, useId } from "react";
import { setProgramPdfAction, type FormState } from "./actions";
import type { ProgramPdfRow } from "./queries";

const idle: FormState = { ok: true };

function Row({ row }: { row: ProgramPdfRow }) {
  const [state, action, pending] = useActionState(setProgramPdfAction, idle);
  const id = useId();
  return (
    <tr>
      <th scope="row">
        <div className="row-title">{row.programName}</div>
      </th>
      <td>
        {row.file ? (
          <a href={row.file.href} target="_blank" rel="noreferrer" className="pdf-file-link" style={{ fontSize: 13, fontWeight: 600 }}>
            {row.file.isLink ? "Linked file" : row.file.name}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : (
          <span style={{ fontSize: 13, color: "var(--body)" }}>None yet</span>
        )}
      </td>
      <td>
        <span className={row.file ? "pill pill-ok" : "pill pill-warn"}>{row.file ? "Ready" : "Missing"}</span>
      </td>
      <td>
        <form action={action} className="upload-row">
          <input type="hidden" name="programId" value={row.programId} />
          <label className="sr-only" htmlFor={`${id}-file`}>
            PDF for {row.programName}
          </label>
          <input
            id={`${id}-file`}
            name="file"
            type="file"
            accept="application/pdf"
          />
          <label className="sr-only" htmlFor={`${id}-link`}>
            Or a link to the PDF for {row.programName}
          </label>
          <input
            id={`${id}-link`}
            name="link"
            type="url"
            className="field field-small"
            placeholder="Or paste a link"
          />
          <button type="submit" className="btn btn-small" disabled={pending}>
            {row.file ? "Replace" : "Save"}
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
 * Program PDFs: one overview per program, used by the download button on
 * group meeting pages. A chair can replace one for their own site.
 */
export function ProgramPdfs({ rows }: { rows: ProgramPdfRow[] }) {
  return (
    <div className="t-scroll">
      <table className="t" style={{ minWidth: 860 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: "22%" }}>
              Program
            </th>
            <th scope="col" style={{ width: "18%" }}>
              File
            </th>
            <th scope="col" style={{ width: "10%" }}>
              Status
            </th>
            <th scope="col">Upload or link</th>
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
