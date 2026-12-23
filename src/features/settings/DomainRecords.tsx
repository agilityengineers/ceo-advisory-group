"use client";

import type { DomainRecordView } from "@/server/domains";
import type { DomainStage } from "@/server/services/domains";
import { CopyButton } from "@/ui/CopyButton";

export const STAGE_LABEL: Record<DomainStage, string> = {
  pending_dns: "Pending DNS",
  verifying: "Verifying",
  ssl_issuing: "SSL issuing",
  live: "Live",
  failed: "Needs attention",
};

function StagePill({ stage }: { stage: DomainStage }) {
  if (stage === "live") return <span className="pill pill-ok">{STAGE_LABEL[stage]}</span>;
  return <span className="pill pill-warn">{STAGE_LABEL[stage]}</span>;
}

/** The records to add for one domain, each with where it stands. */
export function DomainRecords({ records, locked = false }: { records: DomainRecordView[]; locked?: boolean }) {
  const txtRecords = records.filter((r) => r.ownership && r.stage !== "live").map((r) => ({ hostname: r.hostname, ...r.ownership! }));
  return (
    <>
      <div className="t-scroll" style={{ marginTop: 12 }}>
        <table className="t" style={{ minWidth: 560 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "12%" }}>
                Type
              </th>
              <th scope="col" style={{ width: "22%" }}>
                Name / Host
              </th>
              <th scope="col" style={{ width: "46%" }}>
                Target / Value
              </th>
              <th scope="col" style={{ width: "20%" }}>
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr key={record.hostname}>
                <th scope="row">
                  <div className="row-title">{record.type}</div>
                </th>
                <td>
                  <div className="cell-text" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                    <span>{record.name}</span>
                    {!locked ? <CopyButton value={record.name} label={`${record.type} name ${record.name}`} /> : null}
                  </div>
                </td>
                <td>
                  <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                    <span>{record.value}</span>
                    {!locked ? <CopyButton value={record.value} label={`${record.type} value for ${record.name}`} /> : null}
                  </div>
                </td>
                <td>
                  <div>
                    <StagePill stage={record.stage} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {txtRecords.length > 0 ? (
        <div style={{ marginTop: 14 }}>
          <p className="help" style={{ marginBottom: 6, fontWeight: 600, color: "var(--ink)" }}>
            Optional TXT verification record (speeds up domain validation)
          </p>
          <div className="t-scroll">
            <table className="t" style={{ minWidth: 560 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "12%" }}>
                    Type
                  </th>
                  <th scope="col" style={{ width: "38%" }}>
                    Name / Host
                  </th>
                  <th scope="col" style={{ width: "50%" }}>
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {txtRecords.map((txt) => (
                  <tr key={txt.hostname}>
                    <th scope="row">
                      <div className="row-title">TXT</div>
                    </th>
                    <td>
                      <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                        <span>{txt.name}</span>
                        <CopyButton value={txt.name} label={`TXT name ${txt.name}`} />
                      </div>
                    </td>
                    <td>
                      <div className="cell-text break-all" style={{ display: "flex", alignItems: "center", lineHeight: "normal" }}>
                        <span>{txt.value}</span>
                        <CopyButton value={txt.value} label={`TXT value for ${txt.name}`} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </>
  );
}
