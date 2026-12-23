import Link from "next/link";
import { PageHeader } from "@/ui/DashboardShell";
import { AddDashboard } from "./AddDashboard";
import type { LandingEdit } from "./landing";
import { LandingCards } from "./LandingPageTab";
import { NameAndAddresses } from "./NameAndAddresses";
import type { DashboardView } from "./rules";
import "./dashboards.css";

/** Where a dashboard's landing page stands. */
function LandingState({ dashboard }: { dashboard: DashboardView }) {
  if (dashboard.later) return <span className="pill">Later</span>;
  if (!dashboard.published) return <span className="pill pill-warn">Draft</span>;
  return dashboard.on ? <span className="pill pill-ok">Published</span> : <span className="pill">Switched off</span>;
}

const TABS = [
  { id: "landing", name: "Landing page", path: "" },
  { id: "form", name: "Invitation form", path: "/invitation-form" },
  { id: "requests", name: "Requests", path: "/requests" },
] as const;
export type DashboardTab = (typeof TABS)[number]["id"];

/** The open dashboard's name and its tabs. One held for later has none: there is nothing behind them. */
export function OpenDashboard({ dashboard, tab }: { dashboard: DashboardView; tab: DashboardTab }) {
  return (
    <div className="db-open">
      <div className="db-open-name">
        {/* eslint-disable-next-line @next/next/no-img-element -- a small fixed picture of our own */}
        <img src="/brand/dashboard-logo.png" alt="" width={40} height={40} />
        <div>
          <div className="db-kicker">Dashboard</div>
          <h2 className="db-title">{dashboard.name}</h2>
        </div>
      </div>
      {dashboard.later ? null : (
        <nav className="db-tabs" aria-label={`Parts of ${dashboard.name}`}>
          {TABS.map(({ id, name, path }) => (
            <Link key={id} className="db-tab" href={`/admin/dashboards/${dashboard.key}${path}`} aria-current={id === tab ? "page" : undefined} scroll={false}>
              {name}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/**
 * Super admin, Dashboards: every dashboard in a list, and the open one
 * below it. `landing` is the open one's landing page, or null while it is
 * held for later. Only the tabs that have something behind them are shown.
 */
export function DashboardsScreen({ dashboards, open, landing }: { dashboards: DashboardView[]; open: DashboardView | null; landing: LandingEdit | null }) {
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
                    <td>
                      <LandingState dashboard={dashboard} />
                    </td>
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
          <OpenDashboard dashboard={open} tab="landing" />
          {landing ? (
            <LandingCards key={open.id} dashboard={open} landing={landing}>
              <NameAndAddresses dashboard={open} />
            </LandingCards>
          ) : (
            <NameAndAddresses key={open.id} dashboard={open} />
          )}
        </>
      ) : null}
    </>
  );
}
