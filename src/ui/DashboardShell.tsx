import type { ReactNode } from "react";
import type { Viewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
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
  children: ReactNode;
}) {
  return (
    <div className="dash">
      <Sidebar
        brandName={props.brandName}
        logo={props.logo ?? { src: "/brand/cag-logo.png", show: true, whiteBackground: false, isDefault: true }}
        nav={props.nav}
        who={
          <>
            Signed in as
            <br />
            <strong>{props.viewer.name}</strong> · {props.roleLabel}
            <SignOut provider={env().AUTH_PROVIDER} />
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
