import Link from "next/link";
import type { CSSProperties } from "react";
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

/**
 * Public Privacy Policy and Terms of Service rendered on the platform app host
 * (e.g. app.ceo-advisory-group.com/privacy and /terms) without requiring sign-in,
 * so visitors and OAuth verification checks (including Google) can read them.
 */
export function PlatformLegalPage({ page }: { page: "privacy" | "terms" }) {
  const title = page === "privacy" ? "Privacy Policy" : "Terms of Service";
  const text = page === "privacy" ? STANDARD_PRIVACY_POLICY : STANDARD_TERMS_OF_SERVICE;
  const year = new Date().getFullYear();

  return (
    <div className="sp" style={APP_THEME} data-template="classic">
      <header className="sp-head">
        <div className="sp-wrap">
          <Link href="/sign-in" className="sp-brand">
            <span className="sp-logo">
              <img src="/brand/cag-logo.png" alt="" className="sp-logo-default" />
            </span>
            <span>CEO Advisory Group</span>
          </Link>
        </div>
      </header>
      <main className="sp-main" id="main">
        <div className="sp-wrap sp-narrow">
          <h1>{title}</h1>
          <StructuredText text={text} />
          <aside className="sp-contact-box" aria-label="Contact information">
            <h2>Questions or requests</h2>
            <p className="sp-text">
              For questions about{" "}
              {page === "privacy"
                ? "this Privacy Policy, Google Sign-In data, or to request access to or deletion of your personal data"
                : "these Terms of Service"}
              , please visit{" "}
              <a href="https://ceo-advisory-group.com/contact">ceo-advisory-group.com/contact</a>.
            </p>
          </aside>
        </div>
      </main>
      <footer className="sp-foot">
        © {year} CEO Advisory Group. All Rights Reserved.{" "}
        <a href="https://ceo-advisory-group.com/contact">Contact Us</a>.{" "}
        <Link href="/terms">Terms of Service</Link> . <Link href="/privacy">Privacy Policy</Link>
        <Link className="sp-foot-login" href="/sign-in">
          Sign in
        </Link>
      </footer>
    </div>
  );
}
