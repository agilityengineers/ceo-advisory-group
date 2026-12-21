import type { CSSProperties } from "react";
import { telHref } from "@/features/front-page/chairs";
import { roboto } from "@/ui/fonts";
import { pageDesign } from "@/features/designs/registry";
import { VideoCard } from "@/features/front-page/templates/VideoCard";
import { footerLine } from "@/features/front-page/templates/wording";
import type { FrontPageView } from "@/features/front-page/view";
import "@/features/front-page/templates/video.css";
import { MAIN_BUTTON_LABEL, paragraphs, quoteAttribution } from "./rules";
import type { PublicGroup } from "@/features/groups/public";
import type { PublicChairPage } from "./store";
import type { MainButtonView } from "./targets";
import "./chair-page.css";

/* eslint-disable @next/next/no-img-element */

const Arrow = ({ size = 18 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const Check = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

/** The hero's tint is drawn a little deeper here than on the front page. Classic keeps its own flat tint over the photo. */
const HERO_TINT: Record<string, string> = {
  modern: "linear-gradient(100deg,rgba(0,40,62,.95) 0%,rgba(0,63,94,.88) 55%,rgba(0,63,94,.74) 100%)",
  midnight: "linear-gradient(100deg,rgba(4,14,25,.96) 0%,rgba(8,28,47,.9) 55%,rgba(8,28,47,.78) 100%)",
};

export type GroupCard = PublicGroup & { link: { href: string; label: string } | null };

/**
 * A chair's own page. Design file: ChairPage.dc.html.
 *
 * It wears the site's logo and footer, and the design the chair chose for
 * this page, or the front page's when they chose "Same as my front page":
 * the drawing's blue for Modern, the dark set for Midnight, and the
 * original site's photo bands and frames for Classic (the owner's
 * addition, under `data-design="classic"` in chair-page.css). Sections
 * with nothing in them are left out.
 */
export function ChairPage(props: {
  /** The site's published front page settings: logo, template, footer and links. */
  view: FrontPageView;
  page: PublicChairPage;
  groups: GroupCard[];
  main: MainButtonView;
}) {
  const { view, page, groups, main } = props;
  const design = pageDesign(page.design, view.template);
  const dark = design.tone === "dark";
  const t = design.theme;
  const vars = {
    "--chp-tint": HERO_TINT[design.key] ?? t.heroTint,
    "--chp-band-tint": t.bandTint,
    "--chp-page": t.page,
    "--chp-alt": t.alt,
    "--chp-card": t.card,
    "--chp-line": t.line,
    "--chp-ink": t.ink,
    "--chp-body": t.body,
    "--chp-link": t.link,
    "--chp-foot": t.foot,
    "--chp-foot-text": t.footText,
    // On a light section the outline is the link colour; on the dark set, the accent.
    "--chp-focus-light": dark ? "#ffb400" : t.link,
  } as CSSProperties;

  const tel = telHref(page.phone);
  // The chair's own story, then how they run their group, each shown once and only when written.
  const bio = paragraphs(page.story);
  const run = paragraphs(page.approach);
  const hasText = bio.length > 0 || run.length > 0;
  const hasSide = page.experience.length > 0 || page.aside !== null;
  const hasAbout = hasText || hasSide;
  const attribution = page.quote ? quoteAttribution(page.quote) : "";
  // "Book a CEO interview" in the header always books: it brings the closing section into view when that is where the booking button is.
  const headerHref = main.label === MAIN_BUTTON_LABEL.interview ? main.top : view.links.interview;

  return (
    <div className={`chp ${roboto.variable}`} style={vars} data-template={view.template} data-design={design.key} data-tone={design.tone}>
      <main id="main">
        {/* SECTION: header + chair hero */}
        <section className="chp-band" data-section="hero">
          <div className="chp-tint" />
          <div className="chp-wrap chp-rel">
            <header className="chp-header">
              <a href={view.links.home} className="chp-brand">
                {view.logo.show ? (
                  <span className={view.logo.whiteBackground ? "chp-logo chp-logo-white" : "chp-logo"}>
                    <img src={view.logo.src} alt="" className={view.logo.isDefault ? "chp-logo-default" : undefined} />
                  </span>
                ) : null}
                <span className="chp-brand-name">{view.siteName}</span>
              </a>
              <div className="chp-head-actions">
                {tel ? (
                  <a href={tel} className="chp-phone">
                    {page.phone}
                  </a>
                ) : null}
                <a className="chp-btn chp-btn-accent chp-btn-small" href={headerHref}>
                  {MAIN_BUTTON_LABEL.interview}
                </a>
              </div>
            </header>
            <div className={page.photoUrl ? "chp-g2 chp-hero-grid" : "chp-g2 chp-hero-grid chp-one"}>
              <div className="chp-min">
                <div className="chp-eyebrow">Vistage Chair{page.cityState ? ` · ${page.cityState}` : ""}</div>
                <h1 className="chp-h1">{page.name}</h1>
                {page.tagline ? <p className="chp-tagline">{page.tagline}</p> : null}
                <div className="chp-buttons">
                  <a className="chp-btn chp-btn-accent" href={main.top}>
                    {main.label} <Arrow />
                  </a>
                  {page.vistageUrl ? (
                    <a className="chp-btn chp-btn-outline" href={page.vistageUrl} target="_blank" rel="noopener">
                      My Vistage profile{" "}
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                      </svg>
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ) : null}
                </div>
              </div>
              {page.photoUrl ? (
                <div className="chp-photo-col" data-shape={page.photoShape}>
                  <div className="chp-photo">
                    <img src={page.photoUrl} alt={page.name} />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* SECTION: about the chair. The chair's story, "How I run my group" once, and beside them Experience and an optional picture or video. */}
        {hasAbout ? (
          <section className="chp-sec chp-light" data-section="about">
            <div className="chp-wrap chp-wrap-about">
              <div className="chp-bar" />
              <h2 className="chp-h2">About {page.firstName}</h2>
              <div className={hasText && hasSide ? "chp-g2 chp-about" : "chp-g2 chp-about chp-one"}>
                {hasText ? (
                  <div className="chp-min chp-story">
                    {bio.length > 0 ? (
                      <div className="chp-bio">
                        {bio.map((paragraph, index) => (
                          <p key={index}>{paragraph}</p>
                        ))}
                      </div>
                    ) : null}
                    {run.length > 0 ? (
                      <div className="chp-run">
                        <h3>How I run my group</h3>
                        {run.map((paragraph, index) => (
                          <p key={index}>{paragraph}</p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {hasSide ? (
                  <div className="chp-side">
                    {page.experience.length > 0 ? (
                      <div className="chp-experience">
                        <h3>Experience</h3>
                        <ul>
                          {page.experience.map((line, index) => (
                            <li key={index}>
                              <span className="chp-check">
                                <Check />
                              </span>
                              <span>{line}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {page.aside?.kind === "picture" ? (
                      <figure className="chp-aside chp-aside-picture">
                        <img src={page.aside.url} alt={page.aside.alt} />
                      </figure>
                    ) : null}
                    {page.aside?.kind === "video" ? (
                      // The whole video, at its own shape, in the middle of whatever room is left.
                      <div className="chp-aside chp-aside-video">
                        <div className="chp-aside-frame">
                          <VideoCard video={page.aside.video} accentPlay />
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: groups this chair leads */}
        {groups.length > 0 ? (
          <section className="chp-sec chp-alt chp-light" data-section="groups">
            <div className="chp-wrap">
              <div className="chp-bar" />
              <h2 className="chp-h2">Groups I chair</h2>
              <div className="chp-g3 chp-groups" data-count={Math.min(groups.length, 3)}>
                {groups.map((group) => (
                  <div key={group.id} className="chp-group">
                    <div className="chp-group-bar" />
                    {group.type ? <div className="chp-group-type">{group.type}</div> : null}
                    <h3>{group.title}</h3>
                    {group.description ? <p>{group.description}</p> : null}
                    {group.link ? (
                      <a href={group.link.href} aria-label={`${group.link.label}: ${group.title}`}>
                        {group.link.label} <Arrow size={16} />
                      </a>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: video (optional) */}
        {page.video ? (
          <section className="chp-sec chp-light" data-section="video">
            <div className="chp-wrap chp-wrap-video">
              <div className="chp-bar" />
              <h2 className="chp-h2">Hear from {page.firstName}</h2>
              <div className="chp-video">
                <VideoCard video={page.video} accentPlay />
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: a word from a member (optional) */}
        {page.quote ? (
          <section className="chp-sec-quote chp-alt chp-light" data-section="quote">
            <figure className="chp-wrap chp-wrap-quote">
              <blockquote>
                <p>{page.quote.text}</p>
              </blockquote>
              {attribution ? <figcaption>{attribution}</figcaption> : null}
            </figure>
          </section>
        ) : null}

        {/* SECTION: next step */}
        <section id="next" className="chp-band" data-section="next">
          <div className="chp-tint" />
          <div className="chp-wrap chp-rel chp-next">
            <h2>Start with a conversation</h2>
            <p>
              A CEO interview is a conversation about your business and what you want from a peer group. It is how every
              member starts.
            </p>
            <a className="chp-btn chp-btn-accent" href={main.bottom}>
              {main.label} <Arrow />
            </a>
          </div>
        </section>
      </main>

      {/* SECTION: footer */}
      <footer className="chp-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> .{" "}
        <a href={view.links.privacy}>Privacy Policy</a>
      </footer>
    </div>
  );
}
