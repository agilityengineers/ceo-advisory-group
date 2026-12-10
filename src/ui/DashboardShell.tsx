import type { ReactNode } from "react";
import type { Viewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import type { NavGroup } from "./nav";
import { Sidebar } from "./Sidebar";
import { SignOut } from "./SignOut";
import "./dashboard.css";

/** The frame every signed-in page sits in: sidebar on the left, page on the right. */
export function DashboardShell(props: {
  viewer: Viewer;
  /** "Super admin", "Chair", "Co-chair" or "Assistant". */
  roleLabel: string;
  brandName: string;
  logoSrc?: string;
  nav: NavGroup[];
  children: ReactNode;
}) {
  return (
    <div className="dash">
      <Sidebar
        brandName={props.brandName}
        logoSrc={props.logoSrc ?? "/brand/cag-logo.png"}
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
