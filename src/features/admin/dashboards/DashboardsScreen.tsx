import Link from "next/link";
import { PageHeader } from "@/ui/DashboardShell";
import { AddDashboard } from "./AddDashboard";
import { NameAndAddresses } from "./NameAndAddresses";
import type { DashboardView } from "./rules";
import "./dashboards.css";

/** Super admin, Dashboards: every dashboard in a list, and the open one below it. */
export function DashboardsScreen({ dashboards, open }: { dashboards: DashboardView[]; open: DashboardView | null }) {
  return (
    <>
      <PageHeader kicker="Super admin" title="Dashboards" action={<AddDashboard />} />
      <section className="card db-card" aria-labelledby="db-list">
        <h2 className="h2" id="db-list">
          Your dashboards
        </h2>
        <p className="help db-help">
          Each dashboard is the same platform under a name that fits the people it is for. It has its own landing page, its own addresses and its own invitation form. A
          visitor sees the dashboard whose address they came in on. Chair Dashboard is the one being built now. The others hold their addresses for later and show nothing to
          search engines until they have a page.
        </p>
        <div className="t-scroll">
          <table className="t db-table" style={{ minWidth: 760 }}>
            <thead>
              <tr>
                <th scope="col" style={{ width: "22%" }}>
                  Dashboard
                </th>
                <th scope="col" style={{ width: "20%" }}>
                  Made for
                </th>
                <th scope="col" style={{ width: "26%" }}>
                  Addresses
                </th>
                <th scope="col" style={{ width: "14%" }}>
                  Landing page
                </th>
                <th scope="col" style={{ width: "18%" }}>
                  <span className="sr-only">Open</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {dashboards.map((dashboard) => {
                const isOpen = dashboard.id === open?.id;
                return (
                  <tr key={dashboard.id} data-dashboard={dashboard.key}>
                    <th scope="row">
                      <div className="row-title">{dashboard.name}</div>
                      {isOpen ? <div className="row-note">Open below</div> : null}
                    </th>
                    <td>{dashboard.madeFor}</td>
                    <td>
                      {dashboard.addresses.length === 0
                        ? "None yet"
                        : dashboard.addresses.map((address) => <div key={address.id}>{address.hostname}</div>)}
                    </td>
                    <td>{dashboard.later ? <span className="pill">Later</span> : <span className="pill pill-warn">Draft</span>}</td>
                    <td>
                      <Link className="btn" href={`/admin/dashboards/${dashboard.key}`} aria-current={isOpen ? "true" : undefined} aria-label={`Open ${dashboard.name}`} scroll={false}>
                        Open
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      {open ? (
        <>
          <div className="db-open">
            <div className="db-open-name">
              {/* eslint-disable-next-line @next/next/no-img-element -- a small fixed picture of our own */}
              <img src="/brand/dashboard-logo.png" alt="" width={40} height={40} />
              <div>
                <div className="db-kicker">Dashboard</div>
                <h2 className="db-title">{open.name}</h2>
              </div>
            </div>
          </div>
          <NameAndAddresses key={open.id} dashboard={open} />
        </>
      ) : null}
    </>
  );
}
