import type { CSSProperties } from "react";
import { ChairNameLink, ChairNames } from "@/features/chair-page/ChairNameLink";
import { telHref } from "../chairs";
import { articleDate } from "../feed-parser";
import type { FrontPageView, ViewChair } from "../view";
import { roboto } from "@/ui/fonts";
import { CustomSectionBlock } from "./CustomSectionBlock";
import { VideoCard } from "./VideoCard";
import {
  blocks,
  BOOK,
  facilitators,
  footerLine,
  MEETING_HEADING,
  MEETING_RESULT,
  MEETING_TEXT,
  MEMBERS_HEADING,
  PLATFORM_HEADING,
  PLATFORM_TEXT,
  QUOTE,
  VISTAGE_HOME,
  VISTAGE_LOGO_ALT,
} from "./wording";
import "./video.css";
import "./modern.css";

/* eslint-disable @next/next/no-img-element */

/**
 * Templates 2 and 3. Modern and Midnight are one design with different
 * settings (Modern.dc.html, Midnight.dc.html, ModernCoChairs.dc.html):
 * the colours, the corner radius and where the hero video sits. Those
 * settings are fixed per template here; a chair chooses the template,
 * not the individual values.
 */

type Theme = {
  brand: string;
  heroTint: string;
  bandTint: string;
  page: string;
  alt: string;
  card: string;
  line: string;
  ink: string;
  body: string;
  mute: string;
  link: string;
  foot: string;
  footText: string;
};

const CLASSIC_BLUE: Theme = {
  brand: "#003f5e",
  heroTint: "linear-gradient(100deg,rgba(0,40,62,.93) 0%,rgba(0,63,94,.80) 55%,rgba(0,63,94,.58) 100%)",
  bandTint: "rgba(0,63,94,.84)",
  page: "#ffffff",
  alt: "#f1f5f8",
  card: "#ffffff",
  line: "#dde6ec",
  ink: "#12283a",
  body: "#3b4d5c",
  mute: "#5a6a77",
  link: "#0a679e",
  foot: "#022a40",
  footText: "#b9cad5",
};

const MIDNIGHT: Theme = {
  brand: "#0b2740",
  heroTint: "linear-gradient(100deg,rgba(4,14,25,.95) 0%,rgba(8,28,47,.84) 55%,rgba(8,28,47,.64) 100%)",
  bandTint: "rgba(6,20,34,.88)",
  page: "#0a1a29",
  alt: "#0e2235",
  card: "#132d45",
  line: "rgba(255,255,255,.14)",
  ink: "#f3f8fc",
  body: "#cbd8e3",
  mute: "#a5b6c4",
  link: "#84c9f5",
  foot: "#050f19",
  footText: "#a2b4c2",
};

export const PRESETS = {
  modern: { theme: CLASSIC_BLUE, radius: 14, hero: "split" },
  midnight: { theme: MIDNIGHT, radius: 6, hero: "centered" },
} as const;

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const Phone = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
  </svg>
);

export function ModernTemplate({ view }: { view: FrontPageView }) {
  const preset = view.template === "midnight" ? PRESETS.midnight : PRESETS.modern;
  const t = preset.theme;
  const who = facilitators(view);
  const tel = telHref(who.phone);
  const linkedin = view.chairs.find((chair) => chair.linkedinUrl)?.linkedinUrl ?? "";
  // The platform's own site has no chair's Vistage page to send people to, so it sends them to Vistage itself.
  const vistage = view.main ? VISTAGE_HOME : (view.chairs.find((chair) => chair.vistageUrl)?.vistageUrl ?? "");
  const order = blocks(view);
  const has = (id: FrontPageView["sections"][number]) => view.sections.includes(id);
  // The Vistage bar overlaps the hero only when it comes straight after it.
  const trustOverlaps = order[0]?.id === "vistage";
  const centered = preset.hero === "centered" || !view.videos.hero;
  const photos = view.chairs.filter((chair) => chair.photoUrl);

  const vars = {
    "--mo-brand": t.brand,
    "--mo-hero-tint": t.heroTint,
    "--mo-band-tint": t.bandTint,
    "--mo-page": t.page,
    "--mo-alt": t.alt,
    "--mo-card": t.card,
    "--mo-line": t.line,
    "--mo-ink": t.ink,
    "--mo-body": t.body,
    "--mo-mute": t.mute,
    "--mo-link": t.link,
    "--mo-foot": t.foot,
    "--mo-foot-text": t.footText,
    "--mo-r": `${preset.radius}px`,
    "--mo-r-sm": `${Math.min(preset.radius, 8)}px`,
    "--mo-r-btn": `${Math.min(preset.radius, 12)}px`,
  } as CSSProperties;

  const logo = (className: string) =>
    view.logo.show ? (
      <span className={view.logo.whiteBackground ? `mo-logo ${className} mo-logo-white` : `mo-logo ${className}`}>
        <img src={view.logo.src} alt="" className={view.logo.isDefault ? "mo-logo-default" : undefined} />
      </span>
    ) : null;

  const banner = (alone: boolean) => {
    const picture = (
      <img
        src={view.banner.image}
        alt={
          view.banner.image.startsWith("/front-page/")
            ? "Vistage. Get real results from a CEO peer group you can trust. Explore Vistage."
            : "Promotion"
        }
      />
    );
    const className = alone ? "mo-banner mo-banner-alone" : "mo-banner";
    return view.banner.link ? (
      <a className={className} href={view.banner.link}>
        {picture}
      </a>
    ) : (
      <div className={className}>{picture}</div>
    );
  };

  return (
    <div
      className={`mo ${roboto.variable}`}
      style={vars}
      data-template={view.template}
      data-hero={centered ? "centered" : "split"}
      data-co={view.co ? "true" : "false"}
    >
      <main id="main">
      {/* SECTION: header + hero */}
      <section className="mo-sec-hero" id="top" data-section="hero">
        <div className="mo-hero-tint" />
        <div className="mo-wrap mo-rel">
          <header className="mo-header">
            <a href={view.links.home} className="mo-brand">
              {logo("mo-logo-head")}
              <span className="mo-brand-name">{view.siteName}</span>
            </a>
            <nav className="mo-navlinks" aria-label="Main">
              {has("platform") ? <a href="#platform">How Vistage works</a> : null}
              {has("testimonials") || has("banner") ? <a href="#members">Members</a> : null}
              {has("meeting") ? <a href="#meeting">Group meetings</a> : null}
              {has("articles") ? <a href="#articles">Articles &amp; News</a> : null}
            </nav>
            <div className="mo-head-actions">
              {tel ? (
                <a href={tel} className="mo-head-phone">
                  <Phone /> {who.phone}
                </a>
              ) : null}
              <a className="mo-btn mo-btn-accent mo-btn-small" href={view.links.interview}>
                {BOOK}
              </a>
            </div>
          </header>

          <div className={trustOverlaps ? "mo-g2 mo-hero-grid mo-hero-deep" : "mo-g2 mo-hero-grid"}>
            <div className="mo-hero-text">
              {who.names ? (
                <div className="mo-who">
                  {photos.length > 0 ? (
                    <div className="mo-bubbles">
                      {photos.map((chair) => (
                        <div key={chair.name} className="mo-bubble">
                          <img src={chair.photoUrl ?? ""} alt="" />
                        </div>
                      ))}
                    </div>
                  ) : null}
                  <div className="mo-who-text">
                    <div className="mo-who-label">{who.label}</div>
                    <div className="mo-who-name">
                      <ChairNames chairs={view.chairs} />
                      {!view.co && who.title ? `, ${who.title}` : ""}
                    </div>
                    {view.co ? <div className="mo-who-title">{who.title}</div> : null}
                  </div>
                </div>
              ) : view.heroCopy?.label?.trim() ? (
                <div className="mo-who-label">{who.label}</div>
              ) : null}
              <h1 className="mo-h1">{who.customHeading || QUOTE}</h1>
              {who.bio ? <p className="mo-hero-bio">{who.bio}</p> : null}
              <div className="mo-hero-buttons">
                <a className="mo-btn mo-btn-accent mo-btn-shadow" href={view.links.interview}>
                  {BOOK} <Arrow />
                </a>
                {tel ? (
                  <a className="mo-btn mo-btn-outline" href={tel}>
                    <Phone /> {who.phone}
                  </a>
                ) : null}
              </div>
            </div>
            {view.videos.hero ? (
              <div className="mo-hero-video">
                <div className="mo-video-frame mo-video-frame-hero">
                  <VideoCard video={view.videos.hero} />
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </section>

      {order.map((block, index) => {
        switch (block.id) {
          case "vistage":
            return (
              <section key={block.id} data-section={block.id} className="mo-rel">
                <div className="mo-wrap">
                  <div className={trustOverlaps ? "mo-trust mo-trust-overlap" : "mo-trust"}>
                    <div className="mo-trust-logo">
                      <img src="/brand/vistage-logo.png" alt={VISTAGE_LOGO_ALT} />
                    </div>
                    <div className="mo-trust-text">
                      {vistage ? (
                        <>
                          Click <a href={vistage}>HERE</a> for More Information About Vistage
                        </>
                      ) : null}
                    </div>
                    {linkedin ? (
                      <a href={linkedin} className="mo-trust-linkedin">
                        <img src="/front-page/linkedin-button.png" alt="Connect with me on LinkedIn" />
                      </a>
                    ) : null}
                  </div>
                </div>
              </section>
            );

          case "cochairs":
            return (
              <section key={block.id} data-section={block.id}
                id="chairs"
                className={order[index + 1]?.id === "platform" ? "mo-sec-chairs mo-sec-chairs-tight" : "mo-sec-chairs"}
              >
                <div className="mo-wrap">
                  <div className="mo-bar mo-bar-center" />
                  <h2 className="mo-h2 mo-h2-center">Meet Your Co-Chairs</h2>
                  <div className="mo-g2 mo-chairs">
                    {view.chairs.map((chair) => (
                      <ChairCard key={chair.name} chair={chair} />
                    ))}
                  </div>
                </div>
              </section>
            );

          case "platform":
            return (
              <section key={block.id} data-section={block.id} id="platform" className="mo-sec-platform">
                <div className="mo-wrap">
                  <div className={view.videos.platform ? "mo-g2 mo-platform" : "mo-g2 mo-platform mo-one"}>
                    {view.videos.platform ? (
                      <div className="mo-video-frame mo-video-frame-plain">
                        <VideoCard video={view.videos.platform} showTitle />
                      </div>
                    ) : null}
                    <div className="mo-min">
                      <div className="mo-bar" />
                      <h2 className="mo-h2 mo-h2-platform">{PLATFORM_HEADING}</h2>
                      <p className="mo-platform-text">{PLATFORM_TEXT}</p>
                    </div>
                  </div>
                </div>
              </section>
            );

          case "testimonials":
          case "banner":
            return (
              <section key={block.id} data-section={block.id} id={block.id === "banner" && has("testimonials") ? undefined : "members"} className="mo-sec-members">
                <div className="mo-wrap">
                  {block.id === "testimonials" ? (
                    <>
                      <div className="mo-bar mo-bar-center" />
                      <h2 className="mo-h2 mo-h2-center">{MEMBERS_HEADING}</h2>
                      <div className="mo-g3 mo-members">
                        {view.videos.testimonials.map((video) => (
                          <div key={video.id} className="mo-member">
                            <VideoCard video={video} />
                            <div className="mo-member-text">
                              <div className="mo-member-title">{video.title}</div>
                              {video.channel ? <div className="mo-member-chan">{video.channel}</div> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                      {block.withBanner ? banner(false) : null}
                    </>
                  ) : (
                    banner(true)
                  )}
                </div>
              </section>
            );

          case "meeting":
            return (
              <section key={block.id} data-section={block.id} id="meeting" className="mo-sec-meeting">
                <div className="mo-band-tint" />
                <div className="mo-wrap mo-rel mo-meeting-wrap">
                  <h2 className="mo-h2 mo-h2-meeting">{MEETING_HEADING}</h2>
                  <p className="mo-meeting-lead">{MEETING_TEXT}</p>
                  <div className={view.videos.meeting ? "mo-g2 mo-meeting" : "mo-g2 mo-meeting mo-one"}>
                    {view.videos.meeting ? (
                      <div className="mo-video-frame mo-video-frame-band">
                        <VideoCard video={view.videos.meeting} showTitle />
                      </div>
                    ) : null}
                    <div className="mo-meeting-box">
                      <img src="/front-page/peer-group-icon.png" alt="" />
                      <p>{MEETING_RESULT}</p>
                      <a className="mo-btn mo-btn-accent mo-btn-wide" href={view.links.interview}>
                        {BOOK}
                      </a>
                      {tel ? (
                        <a href={tel} className="mo-meeting-phone">
                          {who.phone}
                        </a>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            );

          case "articles":
            return (
              <section key={block.id} data-section={block.id} id="articles" className="mo-sec-articles">
                <div className="mo-wrap">
                  <div className="mo-bar mo-bar-center" />
                  <h2 className="mo-h2 mo-h2-center">Articles &amp; News</h2>
                  <div className={view.articleColumns === 2 ? "mo-g3 mo-posts mo-posts-2" : "mo-g3 mo-posts"}>
                    {view.articles.map((post) => (
                      <article key={post.link} className="mo-post">
                        {post.image ? (
                          <img className="mo-post-img" src={post.image} alt="" loading="lazy" />
                        ) : (
                          <div className="mo-post-img mo-post-noimg" />
                        )}
                        <div className="mo-post-body">
                          <span className="mo-post-date">{articleDate(post.date)}</span>
                          <h3 className="mo-clamp2">
                            <a href={post.link}>{post.title}</a>
                          </h3>
                          <p className="mo-clamp3">{post.excerpt}</p>
                          <a className="mo-post-more" href={post.link} aria-label={`Read more: ${post.title}`}>
                            READ MORE <Arrow />
                          </a>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );

          case "closing":
            return (
              <section key={block.id} data-section={block.id} className="mo-sec-closing">
                <div className="mo-wrap mo-closing">
                  <div className="mo-closing-who">
                    {logo("mo-logo-closing")}
                    <div className="mo-min">
                      <div className="mo-closing-name">{view.siteName}</div>
                      {who.names ? (
                        <div className="mo-closing-line">
                          {who.label}: {who.names}
                          {who.title ? `, ${who.title}` : ""}
                        </div>
                      ) : view.main ? (
                        <div className="mo-closing-line">
                          {who.label}: {who.title}
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <div className="mo-closing-buttons">
                    {tel ? (
                      <a className="mo-btn mo-btn-outline" href={tel}>
                        <Phone /> {who.phone}
                      </a>
                    ) : null}
                    <a className="mo-btn mo-btn-accent" href={view.links.interview}>
                      {BOOK} <Arrow />
                    </a>
                  </div>
                </div>
              </section>
            );

          default: {
            const custom = view.customSections[block.id];
            return custom ? (
              <CustomSectionBlock key={block.id} section={custom} variant="modern" defaultCtaHref={view.links.interview} />
            ) : null;
          }
        }
      })}
      </main>

      {/* SECTION: footer */}
      <footer className="mo-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> .{" "}
        <a href={view.links.privacy}>Privacy Policy</a>
        <a className="mo-foot-login" href={view.links.login}>
          Login
        </a>
      </footer>
    </div>
  );
}

function ChairCard({ chair }: { chair: ViewChair }) {
  const tel = telHref(chair.phone);
  return (
    <article className="mo-chair">
      {chair.photoUrl ? (
        <div className="mo-chair-photo">
          <img src={chair.photoUrl} alt="" />
        </div>
      ) : null}
      <div className="mo-chair-body">
        <h3>
          <ChairNameLink name={chair.name} about={chair.about} />
        </h3>
        <div className="mo-chair-title">{chair.title}</div>
        {chair.bio ? <p>{chair.bio}</p> : null}
        <div className="mo-chair-links">
          {chair.linkedinUrl ? (
            <a href={chair.linkedinUrl}>
              Connect on LinkedIn <Arrow />
            </a>
          ) : null}
          {tel ? (
            <a href={tel}>
              <Phone /> {chair.phone}
            </a>
          ) : null}
        </div>
      </div>
    </article>
  );
}
