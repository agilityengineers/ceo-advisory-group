"use client";

import { useState, useTransition } from "react";
import type { HeldName } from "@/server/more-domains";
import { moveSiteNameAction } from "./actions";
import type { AdminSite } from "./queries";

/** Names under the main domain: who holds each one, and a way to move it to another chair site. */
export function HeldNamesTable({ names, sites }: { names: HeldName[]; sites: AdminSite[] }) {
  const [to, setTo] = useState<Record<string, string>>({});
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const move = (name: HeldName) => {
    const target = sites.find((site) => site.id === to[name.id]);
    if (!target) return;
    if (!window.confirm(`Move ${name.address} from ${name.siteName} to ${target.name}? It stops showing ${name.siteName} at once.`)) return;
    setSaid(null);
    startTransition(async () => {
      const result = await moveSiteNameAction(name.id, target.id);
      setSaid({ ok: result.ok, text: result.message });
    });
  };

  return (
    <>
      <div className="t-scroll">
        <table className="t" style={{ minWidth: 680 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "30%" }}>
                Name
              </th>
              <th scope="col" style={{ width: "26%" }}>
                Held by
              </th>
              <th scope="col" style={{ width: "16%" }}>
                Shows
              </th>
              <th scope="col">Move to</th>
            </tr>
          </thead>
          <tbody>
            {names.map((name) => (
              <tr key={name.id} data-name={name.label}>
                <th scope="row">
                  <div className="row-title">{name.address}</div>
                  {name.isMain ? <div className="row-note">The site&apos;s main address</div> : null}
                </th>
                <td>
                  <div className="cell-text">{name.siteName}</div>
                </td>
                <td>
                  <div className="cell-text">{name.shows === "chair_page" ? "A chair's page" : "The whole site"}</div>
                </td>
                <td>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                    <select
                      className="field"
                      style={{ width: "auto", flex: "1 1 180px" }}
                      aria-label={`Move ${name.address} to`}
                      value={to[name.id] ?? ""}
                      disabled={pending}
                      onChange={(event) => setTo((all) => ({ ...all, [name.id]: event.target.value }))}
                    >
                      <option value="">Choose a chair site</option>
                      {sites
                        .filter((site) => site.id !== name.siteId && site.level !== "free")
                        .map((site) => (
                          <option key={site.id} value={site.id}>
                            {site.name}
                          </option>
                        ))}
                    </select>
                    <button type="button" className="btn" disabled={pending || !to[name.id]} aria-label={`Move ${name.address}`} onClick={() => move(name)}>
                      Move
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p role="status" className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
        {said?.text ?? ""}
      </p>
    </>
  );
}
