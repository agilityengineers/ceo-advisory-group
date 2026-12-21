import type { CSSProperties, ReactNode } from "react";
import { ChairAboutLink, ChairNameLink, ChairNames } from "@/features/chair-page/ChairNameLink";
import { telHref } from "@/features/front-page/chairs";
import { articleDate } from "@/features/front-page/feed-parser";
import { pageDesign } from "@/features/designs/registry";
import { VideoCard } from "@/features/front-page/templates/VideoCard";
import { BOOK, footerLine, MEMBERS_HEADING } from "@/features/front-page/templates/wording";
import type { ViewChair } from "@/features/front-page/view";
import { formatDay } from "@/features/time/zones";
import { firstName, forWho, initials, seatsText, servingLine } from "./rules";
import type { LandingView } from "./view";
import "@/features/chair-page/chair-link.css";
import "@/features/front-page/templates/video.css";
import "./landing-page.css";

/* eslint-disable @next/next/no-img-element */

const Icon = ({ children, size = 18 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const Arrow = () => (
  <Icon>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
const Phone = () => (
  <Icon>
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
  </Icon>
);
const Pin = ({ size = 18 }: { size?: number }) => (
  <Icon size={size}>
    <path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" />
    <circle cx="12" cy="10" r="2.5" />
  </Icon>
);

const HERO_TINT: Record<string, string> = {
  modern: "linear-gradient(100deg,rgba(0,40,62,.94) 0%,rgba(0,63,94,.84) 55%,rgba(0,63,94,.66) 100%)",
  midnight: "linear-gradient(100deg,rgba(4,14,25,.96) 0%,rgba(8,28,47,.9) 55%,rgba(8,28,47,.78) 100%)",
};
const BAND_TINT: Record<string, string> = { modern: "rgba(0,63,94,.88)", midnight: "rgba(6,20,34,.9)" };

/** "March 12" for "2026-03-12": the day interviews should be booked by. */
function monthDay(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return "";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", day: "numeric" }).format(new Date(Date.UTC(year, month - 1, day)));
}

/**
 * A chair's round photo. It leads where their name leads, when there is
 * somewhere to go. A chair with no photo gets their initials.
 */
function ChairBubble(props: { chair: ViewChair }) {
  const { chair } = props;
  const picture = chair.photoUrl ? (
    // Beside a linked name the photo says nothing more, so it has no words of its own.
    <img src={chair.photoUrl} alt={chair.about ? "" : chair.name} />
  ) : (
    <span className="lpg-chair-initials" aria-hidden="true">
      {initials(chair.name)}
    </span>
  );
  // With nowhere to link to, the photo stands on its own.
  if (!chair.about) return <div className="lpg-chair-photo">{picture}</div>;
  return (
    <ChairAboutLink about={chair.about} className="lpg-chair-photo" quiet>
      {picture}
    </ChairAboutLink>
  );
}

/** "About Nina" and "Connect on LinkedIn", each only when the chair has it. */
function ChairLinks(props: { chair: ViewChair; button?: boolean }) {
  const { chair } = props;
  return (
    <>
      <ChairAboutLink about={chair.about} className={props.button ? "lpg-about lpg-about-button" : "lpg-about"}>
        About {firstName(chair.name)} <Arrow />
      </ChairAboutLink>
      {chair.linkedinUrl ? (
        <a className="lpg-linkedin" href={chair.linkedinUrl} target="_blank" rel="noopener">
          Connect on LinkedIn <Arrow />
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      ) : null}
    </>
  );
}

/**
 * An industry landing page. Design file: LandingPage.dc.html.
 *
 * The headline, introduction, challenges, questions, towns, the area
 * sentence and the meeting wording are the AI's draft as the chair
 * reviewed it, printed as plain text. Everything else comes from the
 * site: the program facts, the chairs, the member videos, the meeting
 * card, the meeting's speaker and the buttons, which all lead to the CEO
 * interview form.
 *
 * The next meeting section is the owner's addition and is not in the
 * drawing: it shows only when the page promotes a meeting and there is
 * wording or a speaker to show.
 *
 * So are the round chair photos that lead to each chair's own page, the
 * two looks for co-chairs (together, their photos overlapping, or side
 * by side) in the order the chair chose, and the articles above the
 * closing section, which start switched off. One chair keeps the card as
 * drawn.
 */
export function LandingPage(props: { view: LandingView }) {
  const { view } = props;
  const { doc, front, program, meeting } = view;
  const { copy, sections } = doc;
  // The page's own design, or the front page's (src/features/designs/registry.ts).
  const design = pageDesign(doc.design, front.template);
  const dark = design.tone === "dark";
  const t = design.theme;
  const vars = {
    "--lpg-tint": HERO_TINT[design.key] ?? t.heroTint,
    "--lpg-band": BAND_TINT[design.key] ?? t.bandTint,
    "--lpg-brand": t.brand,
    "--lpg-page": t.page,
    "--lpg-alt": t.alt,
    "--lpg-card": t.card,
    "--lpg-line": t.line,
    "--lpg-line-soft": dark ? t.line : "#e6edf2",
    "--lpg-ink": t.ink,
    "--lpg-body": t.body,
    "--lpg-mute": t.mute,
    "--lpg-link": t.link,
    "--lpg-chip": dark ? t.card : "#f1f5f8",
    "--lpg-foot": t.foot,
    "--lpg-foot-text": t.footText,
    "--lpg-focus-light": dark ? "#ffb400" : t.link,
  } as CSSProperties;

  // The chairs this page features, and every chair the site shows, both in the page's own order.
  const { chairs, hosts } = view;
  const phone = hosts.find((chair) => chair.phone)?.phone ?? "";
  const tel = telHref(phone);
  const names = hosts.map((chair) => firstName(chair.name)).filter(Boolean).join(" or ");
  const together = chairs.length === 2 && view.look === "together";
  const cities = [...new Set(chairs.map((chair) => (chair.city ?? "").trim()).filter(Boolean))];
  const posts = view.articles;
  const book = view.interviewHref;
  const serving = servingLine(copy.towns);
  const showChallenges = sections.challenges && copy.challenges.length > 0;
  const showChair = sections.chair && chairs.length > 0;
  const showVideos = sections.videos && view.videos.length > 0;
  const showFaq = sections.faq && copy.faqs.length > 0;
  const seats = meeting && meeting.seatsLeft !== null && meeting.seatsLeft > 0 ? seatsText(meeting.seatsLeft).toLowerCase() : "";
  // The meeting's own section: its wording and its speaker, each only when there is one to show.
  const speaker = meeting?.speaker ?? null;
  const showMeeting = sections.meeting && meeting !== null && (meeting.note !== "" || speaker !== null);

  return (
    <div className="lpg" style={vars} data-template={front.template} data-design={design.key} data-tone={design.tone}>
      <main id="main">
        {/* SECTION: header + industry hero (AI-written headline and intro) + next meeting card */}
        <section className="lpg-hero" data-section="hero">
          <div className="lpg-tint" />
          <div className="lpg-wrap lpg-rel">
            <header className="lpg-header">
              <a href={front.links.home} className="lpg-brand">
                {front.logo.show ? (
                  <span className={front.logo.whiteBackground ? "lpg-logo lpg-logo-white" : "lpg-logo"}>
                    <img src={front.logo.src} alt="" className={front.logo.isDefault ? "lpg-logo-default" : undefined} />
                  </span>
                ) : null}
                <span className="lpg-brand-name">{front.siteName}</span>
              </a>
              <div className="lpg-head-actions">
                {tel ? (
                  <a href={tel} className="lpg-phone">
                    <Phone /> {phone}
                  </a>
                ) : null}
                <a className="lpg-btn lpg-btn-accent lpg-btn-small" href={book}>
                  {BOOK}
                </a>
              </div>
            </header>
            <div className="lpg-g2 lpg-hero-grid">
              <div className="lpg-min">
                <div className="lpg-pill">
                  For {copy.audience} in {copy.areaName}
                </div>
                <h1 className="lpg-h1">{copy.headline}</h1>
                <p className="lpg-lead">{copy.intro}</p>
                {serving ? (
                  <div className="lpg-serving">
                    <span className="lpg-serving-icon">
                      <Pin />
                    </span>
                    <span>{serving}</span>
                  </div>
                ) : null}
                <div className="lpg-hero-buttons">
                  <a className="lpg-btn lpg-btn-accent lpg-btn-lift" href={book}>
                    {BOOK} <Arrow />
                  </a>
                  {tel ? (
                    <a className="lpg-btn lpg-btn-outline" href={tel}>
                      <Phone /> {phone}
                    </a>
                  ) : null}
                </div>
              </div>

              <div id="interview" className="lpg-card" data-meeting={meeting ? "scheduled" : "none"}>
                {meeting ? (
                  <div>
                    <div className="lpg-card-kicker">{meeting.label}</div>
                    <div className="lpg-card-facts">
                      <div className="lpg-card-date">
                        <span className="lpg-card-icon">
                          <Icon size={20}>
                            <rect x="3" y="5" width="18" height="16" rx="2" />
                            <path d="M3 10h18M8 3v4M16 3v4" />
                          </Icon>
                        </span>
                        {formatDay(meeting.date)}
                      </div>
                      <div className="lpg-card-where">
                        <span className="lpg-card-icon">
                          <Pin size={20} />
                        </span>
                        {meeting.where || "Shared once your seat is confirmed"}
                      </div>
                      {meeting.seatsLeft !== null ? (
                        <div className="lpg-card-seats">
                          <span className="lpg-card-icon-plain">
                            <Icon size={20}>
                              <circle cx="9" cy="8" r="3" />
                              <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .8 3 3 3 6" />
                            </Icon>
                          </span>
                          {seatsText(meeting.seatsLeft)}
                        </div>
                      ) : null}
                    </div>
                    <div className="lpg-card-how">How to get a seat</div>
                  </div>
                ) : (
                  <div>
                    <div className="lpg-card-kicker">Your first step</div>
                    <h2 className="lpg-card-h2">Start with a CEO interview</h2>
                  </div>
                )}
                <ol className="lpg-steps">
                  <li>
                    <span className="lpg-step-no">1</span>
                    <span>{names ? `Book a CEO interview with ${names}.` : "Book a CEO interview."}</span>
                  </li>
                  <li>
                    <span className="lpg-step-no">2</span>
                    <span>Talk through your business and what you want from a group.</span>
                  </li>
                  <li>
                    <span className="lpg-step-no">3</span>
                    <span>If it is a fit, join the next meeting as a guest.</span>
                  </li>
                </ol>
                <a className="lpg-btn lpg-btn-accent lpg-btn-block" href={book}>
                  {BOOK} <Arrow />
                </a>
                {meeting ? (
                  <p className="lpg-card-note">Interviews come first, so book yours before {monthDay(meeting.date)} to be considered for this meeting.</p>
                ) : null}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: the next meeting (optional): AI-written wording, and the speaker from the site's own speaker pages */}
        {showMeeting && meeting ? (
          <section className="lpg-sec lpg-light" data-section="meeting">
            <div className="lpg-wrap">
              <div className="lpg-bar" />
              <h2 className="lpg-h2">{meeting.heading}</h2>
              {meeting.note ? <p className="lpg-sub">{meeting.note}</p> : null}
              {speaker ? (
                <div className="lpg-speaker">
                  {speaker.photoUrl ? (
                    <div className="lpg-speaker-photo">
                      <img src={speaker.photoUrl} alt={speaker.name} />
                    </div>
                  ) : null}
                  <div className="lpg-speaker-text">
                    <div className="lpg-speaker-kicker">Guest speaker at this meeting</div>
                    <h3>{speaker.name}</h3>
                    {speaker.role ? <div className="lpg-speaker-role">{speaker.role}</div> : null}
                    {speaker.talkTitle || speaker.summary ? (
                      <p>
                        {speaker.talkTitle ? <strong>{speaker.talkTitle}.</strong> : null} {speaker.summary}
                      </p>
                    ) : null}
                    <a className="lpg-speaker-link" href={speaker.href}>
                      Meet the speaker <Arrow />
                    </a>
                  </div>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* SECTION: industry challenges (AI-written, optional) */}
        {showChallenges ? (
          <section className="lpg-sec lpg-alt lpg-light" data-section="challenges">
            <div className="lpg-wrap">
              <div className="lpg-bar" />
              <h2 className="lpg-h2">What {copy.audience} are working through</h2>
              <p className="lpg-sub">These are the kinds of issues members bring to the table. You will not solve them alone, and you do not have to.</p>
              <div className="lpg-g2 lpg-challenges">
                {copy.challenges.map((challenge, index) => (
                  <div className="lpg-box" key={index}>
                    <div className="lpg-box-bar" />
                    <h3>{challenge.title}</h3>
                    <p>{challenge.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: how the group works (fixed program facts, not AI-written) */}
        <section className="lpg-sec" data-section="program">
          <div className="lpg-wrap">
            <div className="lpg-program">
              <div className="lpg-program-logo">
                <img src="/brand/vistage-logo.png" alt="Vistage" />
              </div>
              <div className="lpg-program-text">
                <div className="lpg-program-label">{program.label}</div>
                <h2>How the Vistage {program.name} works</h2>
                <p>
                  {forWho(program.who)} {program.format}
                </p>
                <div className="lpg-program-buttons">
                  {program.exploreUrl ? (
                    <a className="lpg-btn lpg-btn-accent" href={program.exploreUrl}>
                      Explore the {program.name} <Arrow />
                    </a>
                  ) : null}
                  {view.pdfHref ? (
                    <a className="lpg-btn lpg-btn-outline" href={view.pdfHref} id="program-pdf">
                      <Icon>
                        <path d="M12 4v12M6 11l6 6 6-6M4 20h16" />
                      </Icon>{" "}
                      Download the program overview (PDF)
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: the local chair, or co-chairs, in round photos that lead to each chair's own page (optional) */}
        {showChair ? (
          <section className="lpg-chair-sec lpg-light" data-section="chair" data-look={together ? "together" : chairs.length > 1 ? "side" : "one"}>
            {together ? (
              <div className="lpg-wrap">
                <div className="lpg-duo">
                  <div className="lpg-bubbles">
                    {chairs.map((chair) => (
                      <ChairBubble chair={chair} key={chair.name} />
                    ))}
                  </div>
                  <div className="lpg-duo-text">
                    <div className="lpg-chair-kicker">Your Vistage Co-Chairs in {copy.areaName}</div>
                    <h2>
                      <ChairNames chairs={chairs} />
                    </h2>
                    {cities.length > 0 ? (
                      <ul className="lpg-chips">
                        {cities.map((city) => (
                          <li key={city}>Based in {city}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                  <div className="lpg-duo-cols">
                    {chairs.map((chair) => (
                      <div className="lpg-duo-col" key={chair.name}>
                        <h3>
                          <ChairNameLink name={chair.name} about={chair.about} />
                        </h3>
                        {chair.bio ? <p>{chair.bio}</p> : null}
                        <ChairLinks chair={chair} />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className={chairs.length > 1 ? "lpg-wrap lpg-chairs lpg-chairs-side" : "lpg-wrap lpg-chairs"}>
                {chairs.map((chair) => (
                  <div className="lpg-chair" key={chair.name}>
                    <ChairBubble chair={chair} />
                    <div className="lpg-chair-text">
                      <div className="lpg-chair-kicker">
                        Your {chair.title} in {copy.areaName}
                      </div>
                      <h2>
                        <ChairNameLink name={chair.name} about={chair.about} />
                      </h2>
                      {chair.bio ? <p>{chair.bio}</p> : null}
                      {chair.city ? (
                        <ul className="lpg-chips">
                          <li>Based in {chair.city}</li>
                        </ul>
                      ) : null}
                      <ChairLinks chair={chair} button={chairs.length === 1} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {/* SECTION: member videos, three or six dealt from the page's own choice (optional) */}
        {showVideos ? (
          <section className="lpg-sec lpg-alt lpg-light" data-section="videos">
            <div className="lpg-wrap">
              <div className="lpg-bar" />
              <h2 className="lpg-h2">{MEMBERS_HEADING}</h2>
              <div className="lpg-g3 lpg-videos">
                {view.videos.map((video) => (
                  <div className="lpg-video" key={video.id}>
                    <VideoCard video={video} />
                    <div className="lpg-video-text">
                      <div className="lpg-video-title">{video.title || "Video"}</div>
                      {video.channel ? <div className="lpg-video-channel">{video.channel}</div> : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: the local area, with its towns */}
        <section className="lpg-sec lpg-light" data-section="area">
          <div className="lpg-wrap lpg-center">
            <div className="lpg-bar" />
            <h2 className="lpg-h2">A group rooted in {copy.areaName}</h2>
            {copy.areaIntro ? <p className="lpg-sub">{copy.areaIntro}</p> : null}
            {copy.towns.length > 0 ? (
              <ul className="lpg-towns">
                {copy.towns.map((town) => (
                  <li className="lpg-town" key={town}>
                    <span className="lpg-town-icon">
                      <Pin />
                    </span>{" "}
                    {town}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>

        {/* SECTION: questions and answers (AI-written, optional) */}
        {showFaq ? (
          <section className="lpg-faq-sec lpg-light" data-section="faq">
            <div className="lpg-wrap lpg-wrap-faq">
              <div className="lpg-bar" />
              <h2 className="lpg-h2">Questions {copy.audience} ask</h2>
              <div className="lpg-faqs">
                {copy.faqs.map((faq, index) => (
                  <div className="lpg-faq" key={index}>
                    <h3>{faq.question}</h3>
                    <p>{faq.answer}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: articles from the chair's feed (optional, off until switched on). Text from outside, printed as plain text. */}
        {posts.length > 0 ? (
          <section className="lpg-sec lpg-alt lpg-light" data-section="articles">
            <div className="lpg-wrap">
              <div className="lpg-bar" />
              <h2 className="lpg-h2">Articles &amp; News</h2>
              <div className="lpg-g3 lpg-posts">
                {posts.map((post) => (
                  <article className="lpg-post" key={post.link}>
                    {post.image ? <img className="lpg-post-img" src={post.image} alt="" loading="lazy" /> : <div className="lpg-post-img lpg-post-noimg" />}
                    <div className="lpg-post-body">
                      {post.date ? <span className="lpg-post-date">{articleDate(post.date)}</span> : null}
                      <h3>{post.title}</h3>
                      {post.excerpt ? <p>{post.excerpt}</p> : null}
                      <a className="lpg-post-more" href={post.link} aria-label={`Read more: ${post.title}`}>
                        Read more <Arrow />
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: closing call to action */}
        <section className="lpg-closing" data-section="closing">
          <div className="lpg-closing-tint" />
          <div className="lpg-wrap lpg-rel lpg-closing-inner">
            <h2>Take the first step: book your CEO interview</h2>
            {meeting ? (
              <p>
                {meeting.sentence} is on {formatDay(meeting.date)}
                {seats ? `, with ${seats}` : ""}.
              </p>
            ) : (
              <p>{names ? `A short conversation with ${names} is how every member starts.` : "A short conversation with the Chair is how every member starts."}</p>
            )}
            <div className="lpg-closing-buttons">
              <a className="lpg-btn lpg-btn-accent" href={book}>
                {BOOK} <Arrow />
              </a>
              {tel ? (
                <a className="lpg-btn lpg-btn-outline" href={tel}>
                  <Phone /> {phone}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      </main>

      {/* SECTION: footer */}
      <footer className="lpg-foot">
        {footerLine(front)}
        <a href={front.links.contact}>Contact Us</a>. <a href={front.links.terms}>Terms of Service</a> . <a href={front.links.privacy}>Privacy Policy</a>
      </footer>
    </div>
  );
}
