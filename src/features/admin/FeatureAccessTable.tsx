"use client";

import { levelAllowsFeature } from "@/features/access/levels";
import { Switch } from "@/ui/Switch";
import { switchFeatureAction } from "./actions";
import type { AdminSite, FeatureRow, TaRow } from "./queries";

function StartsWith({ value }: { value: FeatureRow["startsWith"] }) {
  if (value === "always_on") return <span style={{ fontSize: 13, color: "var(--body)" }}>Always on</span>;
  return <span className={value === "on" ? "pill pill-ok" : "pill"}>{value === "on" ? "On" : "Off"}</span>;
}

/** Feature access: one row per feature, one switch per chair site. */
export function FeatureAccessTable(props: {
  sites: AdminSite[];
  rows: FeatureRow[];
  taRows: TaRow[];
}) {
  const { sites, rows, taRows } = props;
  const verified = new Set(taRows.filter((r) => r.status === "verified").map((r) => r.site.id));

  return (
    <div className="t-scroll">
      <table className="t" style={{ minWidth: Math.max(860, 420 + sites.length * 150) }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: "34%" }}>
              Feature
            </th>
            <th scope="col" className="center" style={{ width: "15%" }}>
              New sites start with
            </th>
            {sites.map((site) => (
              <th scope="col" key={site.id} className="center">
                {site.address}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                <div>
                  <div className="row-title">{row.name}</div>
                  <div className="row-note">{row.description}</div>
                </div>
              </th>
              <td>
                <div className="cell-center">
                  <StartsWith value={row.startsWith} />
                </div>
              </td>
              {sites.map((site) => {
                // A free account has one page: what it cannot have says so, whatever the switch holds.
                if (!levelAllowsFeature(site.level, row.key)) {
                  return (
                    <td key={site.id}>
                      <div className="cell-center">Not in Free</div>
                    </td>
                  );
                }
                if (row.startsWith === "always_on") {
                  return (
                    <td key={site.id}>
                      <div className="cell-center">Always on</div>
                    </td>
                  );
                }
                if (row.needsVerifiedTaGroup && !verified.has(site.id)) {
                  return (
                    <td key={site.id}>
                      <div className="cell-center">Locked</div>
                    </td>
                  );
                }
                return (
                  <td key={site.id}>
                    <div className="cell-center">
                      <Switch
                        label={`${row.name} for ${site.address}`}
                        checked={row.states[site.id] === true}
                        onChange={(next) => switchFeatureAction(site.id, row.key, next)}
                      />
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
