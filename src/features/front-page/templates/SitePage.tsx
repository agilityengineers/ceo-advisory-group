import type { CSSProperties, ReactNode } from "react";
import type { FrontPageView } from "../view";
import { PRESETS } from "./Modern";
import { footerLine } from "./wording";
import "./site-page.css";

/* eslint-disable @next/next/no-img-element */

/**
 * The frame for a site's smaller pages (Contact Us, Terms of Service,
 * Privacy Policy and the booking page): the site's logo and name on its
 * own colour, the page, and the same footer as the front page. These
 * pages are not drawn in the design; they take the template's colours.
 */
export function SitePage(props: { view: FrontPageView; title: string; children: ReactNode }) {
  const { view } = props;
  const theme =
    view.template === "classic"
      ? { band: "#003f5e", page: "#ffffff", ink: "#222222", body: "#333333", link: "#23527c", foot: "#003f5e", footText: "#c9d6de" }
      : (() => {
          const t = PRESETS[view.template].theme;
          return { band: t.brand, page: t.page, ink: t.ink, body: t.body, link: t.link, foot: t.foot, footText: t.footText };
        })();
  const vars = {
    "--sp-band": theme.band,
    "--sp-page": theme.page,
    "--sp-ink": theme.ink,
    "--sp-body": theme.body,
    "--sp-link": theme.link,
    "--sp-foot": theme.foot,
    "--sp-foot-text": theme.footText,
  } as CSSProperties;

  return (
    <div className="sp" style={vars} data-template={view.template}>
      <header className="sp-head">
        <div className="sp-wrap">
          <a href={view.links.home} className="sp-brand">
            {view.logo.show ? (
              <span className={view.logo.whiteBackground ? "sp-logo sp-logo-white" : "sp-logo"}>
                <img src={view.logo.src} alt="" className={view.logo.isDefault ? "sp-logo-default" : undefined} />
              </span>
            ) : null}
            <span>{view.siteName}</span>
          </a>
        </div>
      </header>
      <main className="sp-main" id="main">
        <div className="sp-wrap sp-narrow">
          <h1>{props.title}</h1>
          {props.children}
        </div>
      </main>
      <footer className="sp-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> .{" "}
        <a href={view.links.privacy}>Privacy Policy</a>
        <a className="sp-foot-login" href={view.links.login}>
          Login
        </a>
      </footer>
    </div>
  );
}

/** Plain text as paragraphs: a blank line starts a new one. Nothing typed is ever treated as markup. */
export function Paragraphs({ text }: { text: string }) {
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean);
  return (
    <>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="sp-text">
          {paragraph}
        </p>
      ))}
    </>
  );
}

/**
 * Renders plain-text legal copy with optional `## Heading` lines and `- Bullet`
 * blocks as semantic headings, lists, and paragraphs. Everything is rendered as
 * plain text — never raw HTML.
 */
export function StructuredText({ text }: { text: string }) {
  const blocks = text
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);

  return (
    <>
      {blocks.map((block, index) => {
        if (block.startsWith("## ")) {
          return <h2 key={index}>{block.slice(3).trim()}</h2>;
        }
        if (block.startsWith("Effective date:")) {
          return (
            <p key={index} className="sp-meta">
              {block}
            </p>
          );
        }
        const lines = block.split("\n").map((line) => line.trim());
        if (lines.length > 0 && lines.every((line) => line.startsWith("- "))) {
          return (
            <ul key={index} className="sp-bullets">
              {lines.map((line, itemIndex) => {
                const body = line.slice(2).trim();
                const colon = body.indexOf(": ");
                if (colon > 0 && colon < 70) {
                  return (
                    <li key={itemIndex}>
                      <strong>{body.slice(0, colon)}:</strong> {body.slice(colon + 2)}
                    </li>
                  );
                }
                return <li key={itemIndex}>{body}</li>;
              })}
            </ul>
          );
        }
        return (
          <p key={index} className="sp-text">
            {block}
          </p>
        );
      })}
    </>
  );
}
