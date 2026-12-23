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
import "./classic.css";
import { AreaLinks } from "./AreaLinks";

/* eslint-disable @next/next/no-img-element */

/**
 * Template 1, Classic: the owner's current front page, reproduced as
 * drawn in Main.dc.html. Layout, colours, type and wording are the
 * original's; nothing here tidies them.
 */
export function ClassicTemplate({ view }: { view: FrontPageView }) {
  const who = facilitators(view);
  const showsArticles = view.sections.includes("articles");
  const linkedin = view.chairs.find((chair) => chair.linkedinUrl)?.linkedinUrl ?? "";
  // The platform's own site has no chair's Vistage page to send people to, so it sends them to Vistage itself.
  const vistage = view.main ? VISTAGE_HOME : (view.chairs.find((chair) => chair.vistageUrl)?.vistageUrl ?? "");

  const banner = (alone: boolean) => {
    const picture = <img src={view.banner.image} alt={bannerAlt(view)} />;
    const className = alone ? "cl-banner cl-banner-alone" : "cl-banner";
    return view.banner.link ? (
      <a className={className} href={view.banner.link}>
        {picture}
      </a>
    ) : (
      <div className={className}>{picture}</div>
    );
  };

  return (
    <div className={`cl ${roboto.variable}`}>
      <main id="main">
        {/* SECTION 1: hero */}
        <section className="cl-sec-hero" data-section="hero">
          <div className="cl-tint cl-tint-hero" />
          <div className="cl-wrap cl-hero-wrap">
            <div className="cl-two cl-hero-grid">
              <div className="cl-min">
                <div className="cl-brand">
                  {view.logo.show ? (
                    <span className={view.logo.whiteBackground ? "cl-logo cl-logo-white" : "cl-logo"}>
                      <img
                        src={view.logo.src}
                        alt={`${view.siteName} logo`}
                        className={view.logo.isDefault ? "cl-logo-default" : undefined}
                      />
                    </span>
                  ) : null}
                  <h1>{view.siteName}</h1>
                </div>
                <img className="cl-divider cl-divider-hero" src="/front-page/divider-hero.png" alt="" />
                <h2 className="cl-hero-label">{who.label}</h2>
                {who.customHeading ? (
                  <h3 className="cl-hero-name">{who.customHeading}</h3>
                ) : who.names ? (
                  <h3 className="cl-hero-name">
                    <ChairNames chairs={view.chairs} />
                    {who.title ? `, ${who.title}` : ""}
                  </h3>
                ) : view.main ? (
                  <h3 className="cl-hero-name">{who.title}</h3>
                ) : null}
                {who.bio ? <p className="cl-hero-bio">{who.bio}</p> : null}
              </div>
              <div className="cl-hero-right">
                <a className="cl-cta cl-cta-hero" href={view.links.interview}>
                  {BOOK}
                </a>
                {who.phone || showsArticles ? (
                  <div className="cl-hero-phone">
                    {who.phone ? telHref(who.phone) ? <a href={telHref(who.phone)}>{who.phone}</a> : who.phone : null}
                    {who.phone && showsArticles ? " | " : null}
                    {showsArticles ? <a href="#articles">Articles &amp; News</a> : null}
                  </div>
                ) : null}
                {view.videos.hero ? (
                  <div className="cl-frame cl-frame-light cl-hero-video">
                    <VideoCard video={view.videos.hero} />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {blocks(view).map((block) => {
          switch (block.id) {
            case "vistage":
              return (
                <section key={block.id} data-section={block.id} className="cl-sec-vistage">
                  <div className="cl-wrap">
                    <div className="cl-two cl-halves">
                      <div className="cl-vistage-left">
                        <img className="cl-vistage-logo" src="/brand/vistage-logo.png" alt={VISTAGE_LOGO_ALT} />
                        {vistage ? (
                          <div className="cl-vistage-more">
                            Click <a href={vistage}>HERE</a> for More Information About Vistage
                          </div>
                        ) : null}
                      </div>
                      <div className="cl-vistage-right">
                        <div className="cl-quote">&quot;{QUOTE}&quot;</div>
                        {linkedin ? (
                          <a className="cl-linkedin" href={linkedin}>
                            <img src="/front-page/linkedin-button.png" alt="Connect with me on LinkedIn" />
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </section>
              );

            case "cochairs":
              return (
                <section key={block.id} data-section={block.id} id="chairs" className="cl-sec-plain">
                  <div className="cl-wrap cl-members-wrap">
                    <img className="cl-divider cl-divider-top" src="/front-page/divider-top.png" alt="" />
                    <h2 className="cl-h2-dark">Meet Your Co-Chairs</h2>
                    <div className="cl-two cl-chairs">
                      {view.chairs.map((chair) => (
                        <ChairCard key={chair.name} chair={chair} />
                      ))}
                    </div>
                    <img className="cl-divider cl-divider-bottom" src="/front-page/divider-bottom.png" alt="" />
                  </div>
                </section>
              );

            case "platform":
              return (
                <section key={block.id} data-section={block.id} id="platform" className="cl-sec-platform">
                  <div className="cl-tint cl-tint-platform" />
                  <div className="cl-wrap cl-platform-wrap">
                    <div className={view.videos.platform ? "cl-two cl-platform-grid" : "cl-two cl-one"}>
                      {view.videos.platform ? (
                        <div className="cl-platform-video">
                          <div className="cl-frame cl-frame-dark">
                            <VideoCard video={view.videos.platform} showTitle />
                          </div>
                        </div>
                      ) : null}
                      <div className="cl-platform-text">
                        <h2>{PLATFORM_HEADING}</h2>
                        <p>{PLATFORM_TEXT}</p>
                      </div>
                    </div>
                  </div>
                </section>
              );

            case "testimonials":
              return (
                <section key={block.id} data-section={block.id} id="members" className="cl-sec-plain">
                  <div className="cl-wrap cl-members-wrap">
                    <img className="cl-divider cl-divider-top" src="/front-page/divider-top.png" alt="" />
                    <h2 className="cl-h2-dark">{MEMBERS_HEADING}</h2>
                    <div className="cl-three">
                      {view.videos.testimonials.map((video) => (
                        <div key={video.id} className="cl-frame cl-frame-dark">
                          <VideoCard video={video} showTitle />
                        </div>
                      ))}
                    </div>
                    {block.withBanner ? banner(false) : null}
                    <img className="cl-divider cl-divider-bottom" src="/front-page/divider-bottom.png" alt="" />
                  </div>
                </section>
              );

            case "banner":
              return (
                <section key={block.id} data-section={block.id} className="cl-sec-plain">
                  <div className="cl-wrap cl-members-wrap">
                    <img className="cl-divider cl-divider-top" src="/front-page/divider-top.png" alt="" />
                    {banner(true)}
                    <img className="cl-divider cl-divider-bottom" src="/front-page/divider-bottom.png" alt="" />
                  </div>
                </section>
              );

            case "meeting":
              return (
                <section key={block.id} data-section={block.id} id="meeting" className="cl-sec-meeting">
                  <div className="cl-tint cl-tint-meeting" />
                  <div className="cl-wrap cl-meeting-wrap">
                    <h2>{MEETING_HEADING}</h2>
                    <p className="cl-meeting-lead">{MEETING_TEXT}</p>
                    <div className={view.videos.meeting ? "cl-two cl-meeting-grid" : "cl-two cl-one cl-meeting-grid"}>
                      {view.videos.meeting ? (
                        <div className="cl-min">
                          <div className="cl-frame cl-frame-light">
                            <VideoCard video={view.videos.meeting} showTitle />
                          </div>
                        </div>
                      ) : null}
                      <div className="cl-meeting-side">
                        <img className="cl-meeting-icon" src="/front-page/peer-group-icon.png" alt="Peer group icon" />
                        <p>{MEETING_RESULT}</p>
                        <a className="cl-cta cl-cta-meeting" href={view.links.interview}>
                          <span className="cl-cta-big">{BOOK}</span>
                          {who.phone ? <span className="cl-cta-small">{who.phone}</span> : null}
                        </a>
                      </div>
                    </div>
                  </div>
                </section>
              );

            case "articles":
              return (
                <section key={block.id} data-section={block.id} id="articles" className="cl-sec-plain">
                  <div className="cl-wrap cl-articles-wrap">
                    <img className="cl-divider cl-divider-top" src="/front-page/divider-top.png" alt="" />
                    <div className={view.articleColumns === 3 ? "cl-posts cl-posts-3" : "cl-posts"}>
                      {view.articles.map((post) => (
                        <article key={post.link} className="cl-post">
                          {post.image ? (
                            <img className="cl-post-img" src={post.image} alt="" loading="lazy" />
                          ) : (
                            <div className="cl-post-img cl-post-noimg" />
                          )}
                          <div className="cl-post-body">
                            <span className="cl-post-date">{articleDate(post.date)}</span>
                            <h3 className="cl-clamp2">
                              <a href={post.link}>{post.title}</a>
                            </h3>
                            <p className="cl-clamp4">{post.excerpt}</p>
                            <a className="cl-post-more" href={post.link} aria-label={`Read more: ${post.title}`}>
                              READ MORE <span aria-hidden="true">&raquo;</span>
                            </a>
                          </div>
                        </article>
                      ))}
                    </div>
                    <img className="cl-divider cl-divider-bottom cl-divider-articles" src="/front-page/divider-bottom.png" alt="" />
                  </div>
                </section>
              );

            // The original page has no closing band, so Classic draws none; custom sections render here.
            default: {
              const custom = view.customSections[block.id];
              return custom ? (
                <CustomSectionBlock key={block.id} section={custom} variant="classic" defaultCtaHref={view.links.interview} />
              ) : null;
            }
          }
        })}
        <AreaLinks areas={view.areas} />
      </main>

      {/* SECTION 7: footer */}
      <footer className="cl-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> .{" "}
        <a href={view.links.privacy}>Privacy Policy</a>
        <a className="cl-foot-login" href={view.links.login}>
          Login
        </a>
      </footer>
    </div>
  );
}

function bannerAlt(view: FrontPageView): string {
  return view.banner.image.startsWith("/front-page/")
    ? "Vistage. Get real results from a CEO peer group you can trust. Explore Vistage."
    : "Promotion";
}

/** One chair's card in "Meet Your Co-Chairs". Not drawn for Classic; set in its type and colours. */
function ChairCard({ chair }: { chair: ViewChair }) {
  const tel = telHref(chair.phone);
  return (
    <article className="cl-chair">
      {chair.photoUrl ? <img className="cl-chair-photo" src={chair.photoUrl} alt="" /> : null}
      <div className="cl-min">
        <h3>
          <ChairNameLink name={chair.name} about={chair.about} />
        </h3>
        <div className="cl-chair-title">{chair.title}</div>
        {chair.bio ? <p>{chair.bio}</p> : null}
        <div className="cl-chair-links">
          {chair.linkedinUrl ? <a href={chair.linkedinUrl}>Connect on LinkedIn</a> : null}
          {chair.phone ? tel ? <a href={tel}>{chair.phone}</a> : <span>{chair.phone}</span> : null}
        </div>
      </div>
    </article>
  );
}
