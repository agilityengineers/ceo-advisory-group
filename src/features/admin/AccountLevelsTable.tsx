"use client";

import { useState, useTransition } from "react";
import { ACCOUNT_LEVELS, LEVEL_LABEL, LEVEL_NOTE, type AccountLevel } from "@/features/access/levels";
import { setAccountLevelAction } from "./actions";
import type { AdminSite } from "./queries";

/** Account levels: one row per chair site, with the level the super admin chose for it. Saves as it changes. */
export function AccountLevelsTable({ sites }: { sites: AdminSite[] }) {
  const [levels, setLevels] = useState<Record<string, AccountLevel>>(() => Object.fromEntries(sites.map((site) => [site.id, site.level])));
  const [said, setSaid] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  if (sites.length === 0) return null;

  const change = (site: AdminSite, next: AccountLevel) => {
    const before = levels[site.id] ?? site.level;
    if (before === next) return;
    setLevels((all) => ({ ...all, [site.id]: next }));
    setBusy(site.id);
    setSaid((all) => ({ ...all, [site.id]: { ok: true, text: "Saving" } }));
    startTransition(async () => {
      const result = await setAccountLevelAction(site.id, next);
      setBusy((current) => (current === site.id ? null : current));
      if (!result.ok) setLevels((all) => ({ ...all, [site.id]: before }));
      setSaid((all) => ({ ...all, [site.id]: { ok: result.ok, text: result.message } }));
    });
  };

  return (
    <div className="t-scroll">
      <table className="t" style={{ minWidth: 620 }}>
        <thead>
          <tr>
            <th scope="col" style={{ width: "36%" }}>
              Chair site
            </th>
            <th scope="col" style={{ width: "24%" }}>
              Account level
            </th>
            <th scope="col">What it has</th>
          </tr>
        </thead>
        <tbody>
          {sites.map((site) => {
            const level = levels[site.id] ?? site.level;
            const note = said[site.id];
            return (
              <tr key={site.id} data-site={site.slug}>
                <th scope="row">
                  <div className="row-title">{site.name}</div>
                  <div className="row-note">
                    {site.address} · {site.chairs}
                  </div>
                </th>
                <td>
                  <select className="field" aria-label={`Account level for ${site.address}`} value={level} disabled={busy === site.id} onChange={(event) => change(site, event.target.value as AccountLevel)}>
                    {ACCOUNT_LEVELS.map((option) => (
                      <option key={option} value={option}>
                        {LEVEL_LABEL[option]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <div className="cell-text">{LEVEL_NOTE[level]}</div>
                  <div role="status" className={note ? (note.ok ? "row-note" : "form-error") : "sr-only"}>
                    {note?.text ?? ""}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
