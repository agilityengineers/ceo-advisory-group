"use client";

import { useActionState } from "react";
import { setIndustriesAction, type FormState } from "./actions";

const idle: FormState = { ok: true };

/** Industries: the one list the platform offers, one per line, in the order shown. */
export function IndustryList({ industries }: { industries: string[] }) {
  const [state, action, pending] = useActionState(setIndustriesAction, idle);
  return (
    <form action={action} style={{ marginTop: 12, maxWidth: 520 }}>
      <label className="lbl" htmlFor="ind-list">
        Industries, one per line
      </label>
      <textarea id="ind-list" name="industries" className="field" rows={12} defaultValue={industries.join("\n")} aria-describedby="ind-help" />
      <p className="help" id="ind-help">
        Renaming or removing an industry changes what is offered from now on. What people already chose is kept as they chose it.
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          Save industries
        </button>
        <span role="status" className={state.message ? (state.ok ? "help" : "form-error") : "sr-only"}>
          {state.message ?? ""}
        </span>
      </div>
    </form>
  );
}
