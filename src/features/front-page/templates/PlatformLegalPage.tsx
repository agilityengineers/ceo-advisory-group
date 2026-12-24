import type { CSSProperties } from "react";
import { PLATFORM } from "@/features/platform/identity";
import { STANDARD_PRIVACY_POLICY, STANDARD_TERMS_OF_SERVICE } from "../legal-defaults";
import { StructuredText } from "./SitePage";
import "./site-page.css";

/* eslint-disable @next/next/no-img-element */

const APP_THEME = {
  "--sp-band": "#003f5e",
  "--sp-page": "#ffffff",
  "--sp-ink": "#10202d",
  "--sp-body": "#2c3d4b",
  "--sp-link": "#1f4e73",
  "--sp-foot": "#003f5e",
  "--sp-foot-text": "#c9d6de",
} as CSSProperties;

export type PlatformLegalLinks = { home: string; signIn: string; terms: string; privacy: string };

/**
 * The platform's own Privacy Policy and Terms of Service, read without
 * signing in: on the dashboard's address (chair-dashboard.com/terms) and
 * on the one sign-in lives at, so visitors and the checks Google makes
 * before it allows sign-in with Google can read them.
 *
 * `links` are the page's own, because the two addresses lead to different
 * places. `contact` is where to write, or null when there is nowhere yet.
 */
export function PlatformLegalPage({ page, links, contact }: { page: "privacy" | "terms"; links: PlatformLegalLinks; contact: { href: string; label: string } | null }) {
  const title = page === "privacy" ? "Privacy Policy" : "Terms of Service";
  const text = page === "privacy" ? STANDARD_PRIVACY_POLICY : STANDARD_TERMS_OF_SERVICE;
  const year = new Date().getFullYear();

  return (
    <div className="sp" style={APP_THEME} data-template="classic">
      <header className="sp-head">
        <div className="sp-wrap">
          <a href={links.home} className="sp-brand">
            <span className="sp-logo">
              <img src={PLATFORM.logoOnDark} alt="" />
            </span>
            <span>{PLATFORM.name}</span>
          </a>
        </div>
      </header>
      <main className="sp-main" id="main">
        <div className="sp-wrap sp-narrow">
          <h1>{title}</h1>
          <StructuredText text={text} />
          {contact ? (
            <aside className="sp-contact-box" aria-label="Contact information">
              <h2>Questions or requests</h2>
              <p className="sp-text">
                For questions about{" "}
                {page === "privacy"
                  ? "this Privacy Policy, Google Sign-In data, or to request access to or deletion of your personal data"
                  : "these Terms of Service"}
                , please {contact.href.startsWith("mailto:") ? "write to" : "use"} <a href={contact.href}>{contact.label}</a>.
              </p>
            </aside>
          ) : null}
        </div>
      </main>
      <footer className="sp-foot">
        © {year} {PLATFORM.name}, a platform of {PLATFORM.company}. All Rights Reserved. {contact ? <a href={contact.href}>Contact Us</a> : null}
        {contact ? ". " : null}
        <a href={links.terms}>Terms of Service</a> . <a href={links.privacy}>Privacy Policy</a>
        <a className="sp-foot-login" href={links.signIn}>
          Sign in
        </a>
      </footer>
    </div>
  );
}
