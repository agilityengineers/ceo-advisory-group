import type { CSSProperties, ReactNode } from "react";
import { ChairNameLink } from "@/features/chair-page/ChairNameLink";
import type { ChairLink } from "@/features/chair-page/links";
import { telHref } from "@/features/front-page/chairs";
import { PRESETS } from "@/features/front-page/templates/Modern";
import { footerLine } from "@/features/front-page/templates/wording";
import type { FrontPageView } from "@/features/front-page/view";
import type { PageDoc } from "./rules";
import "@/features/chair-page/chair-link.css";
import "./trusted-advisors.css";

/* eslint-disable @next/next/no-img-element */

/** The parts the Trusted Advisors page and each profile share. */

export type Host = { name: string; about: ChairLink | null };

export const Icon = ({ children, size = 18 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const Arrow = () => (
  <Icon>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
export const Padlock = ({ size = 18 }: { size?: number }) => (
  <Icon size={size}>
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Icon>
);
export const LinkIcon = () => (
  <Icon>
    <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
  </Icon>
);
export const FileIcon = () => (
  <Icon>
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
    <path d="M14 3v5h5" />
  </Icon>
);

const HERO_TINT = {
  light: "linear-gradient(100deg,rgba(0,40,62,.95) 0%,rgba(0,63,94,.88) 55%,rgba(0,63,94,.74) 100%)",
  midnight: "linear-gradient(100deg,rgba(4,14,25,.96) 0%,rgba(8,28,47,.9) 55%,rgba(8,28,47,.78) 100%)",
};

/** The site's colours for the sections under the hero, as its other pages use them. */
export function advisorVars(view: FrontPageView): CSSProperties {
  const midnight = view.template === "midnight";
  const t = (midnight ? PRESETS.midnight : PRESETS.modern).theme;
  return {
    "--ta-tint": midnight ? HERO_TINT.midnight : HERO_TINT.light,
    "--ta-page": t.page,
    "--ta-alt": t.alt,
    "--ta-card": t.card,
    "--ta-line": t.line,
    "--ta-line-soft": midnight ? t.line : "#e6edf2",
    "--ta-ink": t.ink,
    "--ta-body": t.body,
    "--ta-mute": midnight ? t.body : "#5a6a77",
    "--ta-link": t.link,
    "--ta-brand": midnight ? "#0a679e" : "#003f5e",
    "--ta-foot": t.foot,
    "--ta-foot-text": t.footText,
    "--ta-focus-light": midnight ? "#ffb400" : t.link,
  } as CSSProperties;
}

/** Names joined as drawn: "A", "A and B" or "A or B", each with where it links. */
export function Names({ hosts, word }: { hosts: Host[]; word: "and" | "or" }) {
  return (
    <>
      {hosts.map((host, index) => (
        <span key={`${host.name}-${index}`}>
          {index === 0 ? null : index === hosts.length - 1 ? ` ${word} ` : ", "}
          <ChairNameLink name={host.name} about={host.about} />
        </span>
      ))}
    </>
  );
}

/** "Clarence Williams or Dana Lee", as plain text. */
export function namesText(hosts: Host[], word: "and" | "or"): string {
  const names = hosts.map((host) => host.name);
  if (names.length <= 1) return names[0] ?? "your chair";
  return `${names.slice(0, -1).join(", ")} ${word} ${names[names.length - 1]}`;
}

/** The site's header on the hero: logo and name (while "Your brand" is on), the page, the phone and the introduction button. */
export function AdvisorsHeader(props: { view: FrontPageView; page: PageDoc; pageHref: string; introHref: string | null }) {
  const { view } = props;
  const phone = view.chairs.find((chair) => chair.phone)?.phone ?? "";
  const tel = telHref(phone);
  return (
    <header className="ta-header">
      {props.page.brands.own ? (
        <a href={view.links.home} className="ta-brand">
          {view.logo.show ? (
            <span className={view.logo.whiteBackground ? "ta-logo ta-logo-white" : "ta-logo"}>
              <img src={view.logo.src} alt="" className={view.logo.isDefault ? "ta-logo-default" : undefined} />
            </span>
          ) : null}
          <span className="ta-brand-name">{view.siteName}</span>
        </a>
      ) : (
        <span />
      )}
      <nav className="ta-head-actions" aria-label="Site">
        <a href={props.pageHref} className="ta-head-link">
          Trusted Advisors
        </a>
        {tel ? (
          <a href={tel} className="ta-head-link">
            {phone}
          </a>
        ) : null}
        {props.introHref ? (
          <a className="ta-btn ta-btn-accent ta-btn-small" href={props.introHref}>
            Request an introduction
          </a>
        ) : null}
      </nav>
    </header>
  );
}

export function VistageLogo({ small }: { small?: boolean }) {
  return small ? (
    <div className="ta-vistage-small">
      <img src="/brand/vistage-logo.png" alt="Vistage" />
    </div>
  ) : (
    <div className="ta-vistage">
      <div>
        <img src="/brand/vistage-logo.png" alt="Vistage" />
      </div>
    </div>
  );
}

/** The chair's disclaimer and the Trusted Advisor sign-in link, above the footer. */
export function Disclaimer(props: { page: PageDoc; signInHref: string }) {
  return (
    <div className="ta-disclaimer">
      {props.page.disclaimer.trim() ? <p>{props.page.disclaimer.trim()}</p> : null}
      <p className="ta-signin">
        <a href={props.signInHref}>Trusted Advisor sign-in</a>
      </p>
    </div>
  );
}

export function AdvisorsFooter({ view }: { view: FrontPageView }) {
  return (
    <footer className="ta-foot">
      {footerLine(view)}
      <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> . <a href={view.links.privacy}>Privacy Policy</a>
    </footer>
  );
}

/** "Accounting and tax Trusted Advisor group" wording: with or without the Vistage name. */
export function groupKind(page: PageDoc): string {
  return page.brands.vistage ? "Vistage Trusted Advisor group" : "Trusted Advisor group";
}
