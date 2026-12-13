"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { refreshAdminDomainAction } from "./actions";
import type { AdminDomainRow } from "./queries";

const STAGE_LABEL: Record<AdminDomainRow["stage"], string> = {
  starter: "Starter address",
  pending_dns: "Pending DNS",
  verifying: "Verifying",
  ssl_issuing: "SSL issuing",
  live: "Live",
  failed: "Needs attention",
};

function DomainPill({ stage }: { stage: AdminDomainRow["stage"] }) {
  if (stage === "live") return <span className="pill pill-ok">{STAGE_LABEL[stage]}</span>;
  if (stage === "starter") return <span className="pill">{STAGE_LABEL[stage]}</span>;
  return <span className="pill pill-warn">{STAGE_LABEL[stage]}</span>;
}

export function AdminDomainsTable({ rows }: { rows: AdminDomainRow[] }) {
  const router = useRouter();
  const [pendingSiteId, setPendingSiteId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  if (rows.length === 0) {
    return <p className="prose">There are no chair sites yet.</p>;
  }

  function handleRefresh(siteId: string) {
    setNotice(null);
    setPendingSiteId(siteId);
    startTransition(async () => {
      const res = await refreshAdminDomainAction(siteId);
      setNotice(res.message);
      setPendingSiteId(null);
      router.refresh();
    });
  }

  return (
    <>
      {notice ? (
        <p role="status" className="help" style={{ marginTop: 8 }}>
          {notice}
        </p>
      ) : null}
      {/* On a phone the table scrolls sideways, and a row may hold nothing to press: the keyboard reaches the table itself. */}
      <div className="t-scroll" style={{ marginTop: 12 }} role="region" aria-label="Chair domains" tabIndex={0}>
        <table className="t" style={{ minWidth: 680 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "22%" }}>
                Chair site
              </th>
              <th scope="col" style={{ width: "28%" }}>
                Domain
              </th>
              <th scope="col" style={{ width: "16%" }}>
                Status
              </th>
              <th scope="col" style={{ width: "20%" }}>
                Cloudflare ID
              </th>
              <th scope="col" style={{ width: "14%" }}>
                Action
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const key = `${row.siteId}:${row.hostname ?? "starter"}`;
              const canRefresh = Boolean(row.cloudflareHostnameId) && row.stage !== "live";
              return (
                <tr key={key}>
                  <th scope="row">
                    <div className="row-title">{row.siteName}</div>
                    <div className="help" style={{ margin: "2px 0 0", fontSize: 12 }}>
                      {row.starterAddress}
                    </div>
                  </th>
                  <td>
                    <div className="cell-text break-all">
                      {row.hostname ?? "Using starter address"}
                    </div>
                    {row.detail ? (
                      <div className="form-error" style={{ marginTop: 4, fontSize: 12 }}>
                        {row.detail}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <DomainPill stage={row.stage} />
                  </td>
                  <td>
                    <div className="cell-text break-all" style={{ fontSize: 12, color: "var(--muted)" }}>
                      {row.cloudflareHostnameId ?? "—"}
                    </div>
                  </td>
                  <td>
                    {canRefresh ? (
                      <button
                        type="button"
                        className="btn btn-small"
                        disabled={isPending && pendingSiteId === row.siteId}
                        onClick={() => handleRefresh(row.siteId)}
                      >
                        {isPending && pendingSiteId === row.siteId ? "Checking..." : "Check now"}
                      </button>
                    ) : (
                      <span className="help" style={{ margin: 0, fontSize: 12 }}>
                        {row.lastCheckedAt ? `Checked ${row.lastCheckedAt.slice(0, 10)}` : "—"}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
