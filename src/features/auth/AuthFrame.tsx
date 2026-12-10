import type { ReactNode } from "react";
import "./auth.css";

export type AuthPanel = {
  brandName: string;
  heading: string;
  lead: string;
  points: string[];
};

/** The chair sign-in panel. Trusted Advisors get their own wording in step 9. */
export const CHAIR_PANEL: AuthPanel = {
  brandName: "CEO Advisory Group",
  heading: "Your chair site",
  lead: "For Vistage chairs, co-chairs and their assistants.",
  points: [
    "Keep your front page, chair page and meeting pages up to date.",
    "See every guest and lead in one place.",
    "Invite your co-chair and your assistant.",
  ],
};

function Tick() {
  return (
    <span className="auth-tick">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12l5 5L20 7" />
      </svg>
    </span>
  );
}

/** Brand panel on the left, form card on the right. As drawn in AdvisorSignIn.dc.html. */
export function AuthFrame({ panel, children }: { panel: AuthPanel; children: ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-panel" aria-label={panel.brandName}>
        <div className="auth-panel-inner">
          <div className="auth-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/cag-logo.png" alt="" />
            <span>{panel.brandName}</span>
          </div>
          <div className="auth-pitch">
            <h1 className="auth-h1">{panel.heading}</h1>
            <p className="auth-lead">{panel.lead}</p>
            <ul className="auth-points">
              {panel.points.map((point) => (
                <li key={point}>
                  <Tick />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <main className="auth-main" id="main">
        <div className="auth-card">{children}</div>
      </main>
    </div>
  );
}

export function Arrow() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
