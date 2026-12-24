import Link from "next/link";
import type { ReactNode } from "react";
import { DEFAULT_LOGO } from "@/features/front-page/settings";
import { PLATFORM } from "@/features/platform/identity";
import "./auth.css";

export type AuthPanel = {
  brandName: string;
  heading: string;
  lead: string;
  points: string[];
  /** The Vistage logo above the heading, as the Trusted Advisor sign-in draws it. */
  vistage?: boolean;
  /** Where the brand leads, such as the site's Trusted Advisors page. */
  brandHref?: string;
  /** The mark beside the name. Left out, the platform's own. */
  logo?: string;
};

/** The chair sign-in panel. */
export const CHAIR_PANEL: AuthPanel = {
  brandName: PLATFORM.name,
  heading: "Your chair site",
  lead: "For chairs, co-chairs and their assistants.",
  points: [
    "Keep your front page, chair page and meeting pages up to date.",
    "See every guest and lead in one place.",
    "Invite your co-chair and your assistant.",
  ],
};

/**
 * The Trusted Advisor sign-in panel, with the group and its chairs when
 * the link named the site. `groupName` is the group's public name, or
 * empty: never its Vistage name or number.
 */
export function advisorPanel(input: { groupName: string; chairNames: string; vistage: boolean; brandName: string; brandHref?: string } | null): AuthPanel {
  // A link that names a site speaks for that chair's group, Vistage name and all. With no site, this is the platform's own screen.
  const kind = input?.vistage ? "Vistage Trusted Advisor group" : "Trusted Advisor group";
  return {
    brandName: input?.brandName ?? PLATFORM.name,
    brandHref: input?.brandHref,
    logo: input ? DEFAULT_LOGO : undefined,
    vistage: input ? input.vistage : false,
    heading: "Your Trusted Advisor profile",
    lead: !input
      ? `For members of a ${kind}.`
      : input.groupName
        ? `For members of ${input.groupName}, the ${kind} chaired by ${input.chairNames || "your chair"}.`
        : `For members of the ${kind} chaired by ${input.chairNames || "your chair"}.`,
    points: [
      "Keep your profile, services and photo up to date.",
      "Choose whether your contact details show on your page.",
      "Add a video, articles and resources for members.",
    ],
  };
}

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
          {panel.brandHref ? (
            <a className="auth-brand" href={panel.brandHref}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={panel.logo ?? PLATFORM.logoOnDark} alt="" />
              <span>{panel.brandName}</span>
            </a>
          ) : (
            <div className="auth-brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={panel.logo ?? PLATFORM.logoOnDark} alt="" />
              <span>{panel.brandName}</span>
            </div>
          )}
          <div className="auth-pitch">
            {panel.vistage ? (
              <div className="auth-vistage">
                <div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/vistage-logo.png" alt="Vistage" />
                </div>
              </div>
            ) : null}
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
        <div className="auth-card">
          {children}
          <nav className="auth-legal" aria-label="Legal">
            <Link href="/terms">Terms of Service</Link>
            <span aria-hidden="true">·</span>
            <Link href="/privacy">Privacy Policy</Link>
          </nav>
        </div>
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
