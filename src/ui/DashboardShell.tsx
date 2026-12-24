import type { ReactNode } from "react";
import { PLATFORM } from "@/features/platform/identity";
import type { Viewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { DEFAULT_DASHBOARD_PREFERENCES, type DashboardPreferences } from "./dashboard-prefs";
import type { NavGroup } from "./nav";
import { Sidebar, type SidebarLogo } from "./Sidebar";
import { SignOut } from "./SignOut";
import "./dashboard.css";

/** The frame every signed-in page sits in: sidebar on the left, page on the right. */
export function DashboardShell(props: {
  viewer: Viewer;
  /** "Super admin", "Chair", "Co-chair" or "Assistant". */
  roleLabel: string;
  brandName: string;
  /** The site's own logo, as set on Front page. Left out, the platform's logo shows. */
  logo?: SidebarLogo;
  nav: NavGroup[];
  /** Per-site sidebar and dashboard layout preferences. */
  prefs?: DashboardPreferences;
  /** The navigation's name, and what ends it: a Trusted Advisor's screen has its own, with Sign out in it. */
  navLabel?: string;
  navEnd?: ReactNode;
  /** The name shown under "Signed in as". The account's name unless said otherwise. */
  whoName?: string;
  children: ReactNode;
}) {
  const prefs = props.prefs ?? DEFAULT_DASHBOARD_PREFERENCES;
  return (
    <div className="dash">
      <Sidebar
        brandName={props.brandName}
        logo={props.logo ?? { src: PLATFORM.logoOnDark, show: true, whiteBackground: false, isDefault: false }}
        nav={props.nav}
        collapseMode={prefs.menuCollapse}
        scrollMode={prefs.menuScroll}
        navLabel={props.navLabel}
        navEnd={props.navEnd}
        who={
          <>
            {/* The person the super admin is viewing as is not the one signed in. */}
            {props.viewer.impersonatedBy ? "Viewing as" : "Signed in as"}
            <br />
            <strong>{props.whoName ?? props.viewer.name}</strong> · {props.roleLabel}
            {props.navEnd ? null : <SignOut provider={env().AUTH_PROVIDER} />}
          </>
        }
      />
      <main className="dash-main" id="main">
        {props.children}
      </main>
    </div>
  );
}

export function PageHeader(props: {
  kicker: string;
  title: string;
  action?: ReactNode;
  lead?: ReactNode;
}) {
  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.kicker}</div>
          <h1 className="page-title">{props.title}</h1>
        </div>
        {props.action}
      </header>
      {props.lead ? <p className="page-lead">{props.lead}</p> : null}
    </>
  );
}
