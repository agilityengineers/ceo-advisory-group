"use client";

import { useState, useTransition } from "react";
import {
  MENU_COLLAPSE_OPTIONS,
  MENU_GROUPING_OPTIONS,
  MENU_SCROLL_OPTIONS,
  START_PAGE_OPTIONS,
  type DashboardPreferences,
} from "@/ui/dashboard-prefs";
import { updateDashboardPrefsAction } from "./actions";
import type { AdminSite } from "./queries";

/** Per-chair dashboard and left-hand menu options, edited by the super admin. */
export function DashboardPrefsTable({ sites }: { sites: AdminSite[] }) {
  const [bySite, setBySite] = useState<Record<string, DashboardPreferences>>(() =>
    Object.fromEntries(sites.map((s) => [s.id, s.dashboardPrefs])),
  );
  const [status, setStatus] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [pendingSite, setPendingSite] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  if (sites.length === 0) return null;

  const change = <K extends keyof DashboardPreferences>(
    siteId: string,
    key: K,
    value: DashboardPreferences[K],
  ) => {
    const prev = bySite[siteId];
    if (!prev || prev[key] === value) return;
    const next: DashboardPreferences = { ...prev, [key]: value };
    setBySite((cur) => ({ ...cur, [siteId]: next }));
    setPendingSite(siteId);
    setStatus((cur) => ({ ...cur, [siteId]: { ok: true, text: "Saving..." } }));
    startTransition(async () => {
      const result = await updateDashboardPrefsAction(siteId, next);
      setPendingSite((cur) => (cur === siteId ? null : cur));
      if (!result.ok) {
        setBySite((cur) => ({ ...cur, [siteId]: prev }));
        setStatus((cur) => ({
          ...cur,
          [siteId]: { ok: false, text: result.message ?? "Could not save." },
        }));
      } else {
        setStatus((cur) => ({
          ...cur,
          [siteId]: { ok: true, text: result.message ?? "Saved." },
        }));
      }
    });
  };

  return (
    <div className="t-scroll">
      <table className="t">
        <thead>
          <tr>
            <th style={{ width: "22%" }}>Chair site</th>
            <th style={{ width: "20%" }}>Menu grouping</th>
            <th style={{ width: "22%" }}>Collapsible menu</th>
            <th style={{ width: "18%" }}>Menu scroll</th>
            <th style={{ width: "18%" }}>Start page</th>
          </tr>
        </thead>
        <tbody>
          {sites.map((site) => {
            const prefs = bySite[site.id] ?? site.dashboardPrefs;
            const note = status[site.id];
            const busy = pendingSite === site.id;
            return (
              <tr key={site.id}>
                <td>
                  <div className="row-title">{site.name}</div>
                  <div className="row-note">{site.chairs}</div>
                  <div className="row-note">{site.address}</div>
                  {note ? (
                    <div
                      role="status"
                      style={{
                        marginTop: 4,
                        fontSize: 12,
                        fontWeight: 600,
                        color: note.ok ? "var(--ok-fg)" : "var(--danger)",
                      }}
                    >
                      {note.text}
                    </div>
                  ) : null}
                </td>
                <td>
                  <select
                    className="field"
                    aria-label={`Menu grouping for ${site.name}`}
                    value={prefs.menuGrouping}
                    disabled={busy}
                    onChange={(e) =>
                      change(site.id, "menuGrouping", e.target.value as DashboardPreferences["menuGrouping"])
                    }
                  >
                    {MENU_GROUPING_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="field"
                    aria-label={`Collapsible menu for ${site.name}`}
                    value={prefs.menuCollapse}
                    disabled={busy}
                    onChange={(e) =>
                      change(site.id, "menuCollapse", e.target.value as DashboardPreferences["menuCollapse"])
                    }
                  >
                    {MENU_COLLAPSE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="field"
                    aria-label={`Menu scroll for ${site.name}`}
                    value={prefs.menuScroll}
                    disabled={busy}
                    onChange={(e) =>
                      change(site.id, "menuScroll", e.target.value as DashboardPreferences["menuScroll"])
                    }
                  >
                    {MENU_SCROLL_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    className="field"
                    aria-label={`Start page for ${site.name}`}
                    value={prefs.startPage}
                    disabled={busy}
                    onChange={(e) =>
                      change(site.id, "startPage", e.target.value as DashboardPreferences["startPage"])
                    }
                  >
                    {START_PAGE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
