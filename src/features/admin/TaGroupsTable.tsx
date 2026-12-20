"use client";

import { useActionState } from "react";
import { Switch } from "@/ui/Switch";
import {
  markVerifiedAction,
  removeVerificationAction,
  switchFeatureAction,
  type FormState,
} from "./actions";
import type { TaRow } from "./queries";

const idle: FormState = { ok: true };

const dateFormat = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" });
function day(value: Date | null): string {
  return value ? dateFormat.format(new Date(value)) : "";
}

function VerificationRow({ row }: { row: TaRow }) {
  const isVerified = row.status === "verified";
  const [state, action, pending] = useActionState(
    isVerified ? removeVerificationAction : markVerifiedAction,
    idle,
  );
  const formId = `ta-form-${row.groupId ?? row.site.id}`;

  return (
    <tr>
      <th scope="row">
        <div>
          <div className="row-title">{row.site.address}</div>
          <div style={{ fontSize: 13, color: "var(--body)" }}>{row.site.chairs}</div>
        </div>
      </th>
      <td>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)" }}>{row.groupName}</div>
        {row.groupChairs ? <div style={{ fontSize: 13, color: "var(--body)" }}>Led by {row.groupChairs}</div> : null}
      </td>
      <td>
        <form id={formId} action={action}>
          <input type="hidden" name="siteId" value={row.site.id} />
          <input type="hidden" name="groupId" value={row.groupId ?? ""} />
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span className={isVerified ? "pill pill-ok" : "pill pill-warn"}>
              {isVerified ? "Verified" : "Not verified"}
            </span>
            <button type="submit" className="btn btn-small" disabled={pending}>
              {isVerified ? "Remove" : "Mark verified"}
            </button>
          </div>
          <div style={{ marginTop: 4, fontSize: 13, color: "var(--body)" }}>
            {isVerified
              ? `Confirmed with Vistage on ${day(row.verifiedAt)}`
              : `Asked on ${day(row.requestedAt)}`}
          </div>
          <div role="status" className={state.message && !state.ok ? "form-error" : "sr-only"}>
            {state.message ?? ""}
          </div>
        </form>
      </td>
      <td>
        <input
          form={formId}
          name="howVerified"
          aria-label={`How you verified ${row.groupName ?? row.site.address}`}
          className="field field-small"
          type="text"
          maxLength={300}
          defaultValue={row.howVerified ?? ""}
          readOnly={isVerified}
          placeholder="For example: confirmed with [Vistage contact]"
        />
      </td>
      <td>
        <div className="cell-center">
          <Switch
            label={`Trusted Advisors page for ${row.site.address}, ${row.groupName ?? ""}`.replace(/, $/, "")}
            checked={row.pageOn}
            disabled={!isVerified}
            onChange={(next) => switchFeatureAction(row.site.id, "trusted_advisors", next)}
          />
        </div>
      </td>
    </tr>
  );
}

/** Trusted Advisor groups: verify a chair's group, then turn their page on. */
export function TaGroupsTable({ rows }: { rows: TaRow[] }) {
  return (
    <div className="t-scroll">
      <table className="t" style={{ minWidth: 860 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: "24%" }}>
              Chair site
            </th>
            <th scope="col" style={{ width: "16%" }}>
              Trusted Advisor group
            </th>
            <th scope="col" style={{ width: "24%" }}>
              Verification
            </th>
            <th scope="col" style={{ width: "22%" }}>
              How you verified
            </th>
            <th scope="col" className="center" style={{ width: "14%" }}>
              Trusted Advisors page
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) =>
            row.status === "none" ? (
              <tr key={row.groupId ?? row.site.id}>
                <th scope="row">
                  <div>
                    <div className="row-title">{row.site.address}</div>
                    <div style={{ fontSize: 13, color: "var(--body)" }}>{row.site.chairs}</div>
                  </div>
                </th>
                <td>
                  <div style={{ fontSize: 13, color: row.groupName ? "var(--ink)" : "var(--body)", fontWeight: row.groupName ? 700 : 400 }}>{row.groupName ?? "None"}</div>
                  {row.groupChairs ? <div style={{ fontSize: 13, color: "var(--body)" }}>Led by {row.groupChairs}</div> : null}
                </td>
                <td>
                  <div style={{ fontSize: 13, color: "var(--body)" }}>Has not asked</div>
                </td>
                <td />
                <td>
                  <div className="cell-center">Locked</div>
                </td>
              </tr>
            ) : (
              <VerificationRow key={`${row.groupId ?? row.site.id}-${row.status}`} row={row} />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
