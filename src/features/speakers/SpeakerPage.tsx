import type { CSSProperties, ReactNode } from "react";
import { ChairNameLink } from "@/features/chair-page/ChairNameLink";
import type { ChairLink } from "@/features/chair-page/links";
import { telHref } from "@/features/front-page/chairs";
import { PRESETS } from "@/features/front-page/templates/Modern";
import { VideoCard } from "@/features/front-page/templates/VideoCard";
import { footerLine } from "@/features/front-page/templates/wording";
import type { FrontPageView } from "@/features/front-page/view";
import { interviewPath } from "@/features/interview/rules";
import { defaultVideoHeading, firstName, interviewFrom, linkLabel, paragraphs } from "./rules";
import { SpeakerForm } from "./SpeakerForm";
import type { PublicSpeaker } from "./store";
import "@/features/chair-page/chair-link.css";
import "@/features/front-page/templates/video.css";
import "./speaker-page.css";

/* eslint-disable @next/next/no-img-element */

export const Icon = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const Arrow = () => (
  <Icon size={18}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);
const LinkIcon = () => (
  <Icon size={18}>
    <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
  </Icon>
);

const HERO_TINT = {
  light: "linear-gradient(100deg,rgba(0,40,62,.95) 0%,rgba(0,63,94,.88) 55%,rgba(0,63,94,.74) 100%)",
  midnight: "linear-gradient(100deg,rgba(4,14,25,.96) 0%,rgba(8,28,47,.9) 55%,rgba(8,28,47,.78) 100%)",
};

/** The site's colours for the sections under the hero, as the meeting pages use them. */
export function speakerVars(view: FrontPageView): CSSProperties {
  const midnight = view.template === "midnight";
  const t = (midnight ? PRESETS.midnight : PRESETS.modern).theme;
  return {
    "--spk-tint": midnight ? HERO_TINT.midnight : HERO_TINT.light,
    "--spk-page": t.page,
    "--spk-alt": t.alt,
    "--spk-card": t.card,
    "--spk-line": t.line,
    "--spk-line-soft": midnight ? t.line : "#e6edf2",
    "--spk-ink": t.ink,
    "--spk-body": t.body,
    "--spk-mute": midnight ? t.body : "#5a6a77",
    "--spk-link": t.link,
    "--spk-foot": t.foot,
    "--spk-foot-text": t.footText,
    "--spk-focus-light": midnight ? "#ffb400" : t.link,
  } as CSSProperties;
}

/** The site's header on its own band: logo and name, the Speakers link, the phone and the interview button. */
export function SpeakerHeader(props: { view: FrontPageView; speakersHref: string; interviewHref: string | null }) {
  const { view } = props;
  const phone = view.chairs.find((chair) => chair.phone)?.phone ?? "";
  const tel = telHref(phone);
  return (
    <header className="spk-header">
      <a href={view.links.home} className="spk-brand">
        {view.logo.show ? (
          <span className={view.logo.whiteBackground ? "spk-logo spk-logo-white" : "spk-logo"}>
            <img src={view.logo.src} alt="" className={view.logo.isDefault ? "spk-logo-default" : undefined} />
          </span>
        ) : null}
        <span className="spk-brand-name">{view.siteName}</span>
      </a>
      <nav className="spk-head-actions" aria-label="Site">
        <a href={props.speakersHref} className="spk-head-link">
          Speakers
        </a>
        {tel ? (
          <a href={tel} className="spk-head-link">
            {phone}
          </a>
        ) : null}
        {props.interviewHref ? (
          <a className="spk-btn spk-btn-accent spk-btn-small" href={props.interviewHref}>
            Book a CEO interview
          </a>
        ) : null}
      </nav>
    </header>
  );
}

export function SpeakerFooter({ view }: { view: FrontPageView }) {
  return (
    <footer className="spk-foot">
      {footerLine(view)}
      <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> . <a href={view.links.privacy}>Privacy Policy</a>
    </footer>
  );
}

function Names({ hosts, joiner }: { hosts: { name: string; about: ChairLink | null }[]; joiner: string }) {
  return (
    <>
      {hosts.map((host, index) => (
        <span key={host.name}>
          {index > 0 ? joiner : null}
          <ChairNameLink name={host.name} about={host.about} />
        </span>
      ))}
    </>
  );
}

const Bar = () => <div className="spk-bar" />;

/**
 * A speaker page. Design file: SpeakerPage.dc.html.
 *
 * Before the meeting it invites guests to the talk; once the meeting's
 * day is over it becomes a record of it, with the recap, and the form
 * becomes "Book a CEO interview". The date always shows; the location
 * only when the chair switched Meeting location on.
 */
export function SpeakerPage(props: {
  view: FrontPageView;
  page: PublicSpeaker;
  /** The chairs who get the requests, with where their names link. */
  hosts: { name: string; about: ChairLink | null }[];
  /** Speaker pre-work is switched on for the site. */
  preworkOn: boolean;
  /** A preview: the form shows but does not send, and resources are not links. */
  preview?: boolean;
}) {
  const { view, page, hosts } = props;
  const { doc, talk, timing } = page;
  const after = timing === "after";
  const first = firstName(doc.name);
  const hostNames = hosts.map((host) => host.name).join(" or ") || view.siteName;
  const interviewHref = doc.next.interview ? interviewPath(view.links.interview, interviewFrom(page.slug)) : null;
  // The preview lives on the app's address; links to the site's own pages go to the site.
  const onSite = (path: string) => `${view.links.siteOrigin ?? ""}${path}`;
  const speakersHref = onSite("/speakers");
  const talkAbout = talk ? paragraphs(talk.about) : [];
  const takeaways = talk?.takeaways ?? [];
  const aboutSpeaker = paragraphs(doc.about);
  const links = [
    doc.website ? { href: doc.website, label: "Website" } : null,
    doc.linkedin ? { href: doc.linkedin, label: "LinkedIn" } : null,
    doc.bookLink ? { href: doc.bookLink, label: linkLabel(doc.bookLink) } : null,
  ].filter((link): link is { href: string; label: string } => link !== null);
  const showVideo = doc.showVideo && doc.video !== null;
  const heading = doc.videoHeading || defaultVideoHeading(doc.name);
  const showTalks = doc.options.talks && doc.talks.length > 1;
  const showPrework = props.preworkOn && !after && doc.prework.length > 0;
  const showResources = doc.resources.length > 0;
  const showRecap = after && (doc.recap || doc.recapPhotos.length > 0);
  const pill = after ? "Past speaker" : "Guest speaker";
  const showTalk = Boolean(talk && (talkAbout.length > 0 || takeaways.length > 0));
  const showSpeaker = aboutSpeaker.length > 0 || (doc.options.links && links.length > 0);
  // As drawn, the sections take turns: white, then the light band. A section left out keeps the turns going.
  const shown = (
    [
      ["talk", showTalk],
      ["video", showVideo],
      ["speaker", showSpeaker],
      ["talks", showTalks],
      ["prework", showPrework],
      ["resources", showResources],
      ["recap", showRecap],
    ] as const
  )
    .filter(([, on]) => on)
    .map(([id]) => id);
  const band = (id: (typeof shown)[number]) => (shown.indexOf(id) % 2 === 1 ? "spk-sec spk-alt spk-light" : "spk-sec spk-light");
  const group = page.groupName || view.siteName;

  return (
    <div className="spk" style={speakerVars(view)} data-template={view.template} data-timing={timing}>
      <main id="main">
        {/* SECTION: header + speaker hero */}
        <section className="spk-band" data-section="hero">
          <div className="spk-tint" />
          <div className="spk-wrap spk-rel">
            <SpeakerHeader view={view} speakersHref={speakersHref} interviewHref={interviewHref} />
            <div className={doc.photo ? "spk-g2 spk-hero-grid" : "spk-hero-grid spk-hero-one"}>
              <div className="spk-min">
                <div className={after ? "spk-pill spk-pill-past" : "spk-pill"}>
                  {pill} · {group}
                </div>
                <h1 className="spk-h1">{doc.name}</h1>
                {doc.role ? <div className="spk-role">{doc.role}</div> : null}
                {talk ? <p className="spk-talk-title">{talk.title}</p> : null}
                {talk?.summary ? <p className="spk-talk-summary">{talk.summary}</p> : null}
                {page.date || page.time || page.where ? (
                  <div className="spk-facts">
                    {page.date ? (
                      <div className="spk-fact" data-fact="date">
                        <span className="spk-fact-icon">
                          <Icon>
                            <rect x="3" y="5" width="18" height="16" rx="2" />
                            <path d="M3 10h18M8 3v4M16 3v4" />
                          </Icon>
                        </span>
                        <div className="spk-min">
                          <div className="spk-fact-label">{after ? "Spoke on" : "Date"}</div>
                          <div className="spk-fact-value">{page.date}</div>
                        </div>
                      </div>
                    ) : null}
                    {page.time ? (
                      <div className="spk-fact" data-fact="time">
                        <span className="spk-fact-icon">
                          <Icon>
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 7v5l3 2" />
                          </Icon>
                        </span>
                        <div className="spk-min">
                          <div className="spk-fact-label">Time</div>
                          <div className="spk-fact-value">{page.time}</div>
                        </div>
                      </div>
                    ) : null}
                    {page.where ? (
                      <div className="spk-fact" data-fact="location">
                        <span className="spk-fact-icon">
                          <Icon>
                            <path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" />
                            <circle cx="12" cy="10" r="2.5" />
                          </Icon>
                        </span>
                        <div className="spk-min">
                          <div className="spk-fact-label">Location</div>
                          <div className="spk-fact-value">{page.where}</div>
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {after ? (
                  <div className="spk-hero-buttons">
                    {page.form === "interview" ? (
                      <a className="spk-btn spk-btn-accent" href="#next">
                        Book a CEO interview <Arrow />
                      </a>
                    ) : null}
                    {doc.options.list ? (
                      <a className="spk-btn spk-btn-outline" href={speakersHref}>
                        See all speakers
                      </a>
                    ) : null}
                  </div>
                ) : page.form === "seat" || page.meetingHref ? (
                  <div className="spk-hero-buttons">
                    {page.form === "seat" ? (
                      <a className="spk-btn spk-btn-accent" href="#next">
                        Request a guest seat <Arrow />
                      </a>
                    ) : null}
                    {page.meetingHref ? (
                      <a className="spk-btn spk-btn-outline" href={onSite(page.meetingHref)}>
                        {page.current?.kind === "event" ? "See the event page" : "See the meeting page"}
                      </a>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {doc.photo ? (
                <div className="spk-photo-col">
                  <div className="spk-photo">
                    <img src={doc.photo.url} alt={doc.name} />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </section>

        {/* SECTION: about the talk */}
        {talk && showTalk ? (
          <section className={band("talk")} data-section="talk">
            <div className="spk-wrap spk-wrap-1040">
              <Bar />
              <h2 className="spk-h2">About this talk</h2>
              <div className={talkAbout.length > 0 && takeaways.length > 0 ? "spk-g2 spk-talk" : "spk-talk spk-talk-one"}>
                {talkAbout.length > 0 ? (
                  <div className="spk-min">
                    {talkAbout.map((paragraph, index) => (
                      <p key={index} className="spk-para">
                        {paragraph}
                      </p>
                    ))}
                  </div>
                ) : null}
                {takeaways.length > 0 ? (
                  <div className="spk-takeaways">
                    <h3>What you will take away</h3>
                    <ul>
                      {takeaways.map((item, index) => (
                        <li key={index}>
                          <span className="spk-tick">
                            <Icon size={18}>
                              <path d="M5 12l5 5 9-10" />
                            </Icon>
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: video (optional) */}
        {showVideo && doc.video ? (
          <section className={band("video")} data-section="video">
            <div className="spk-wrap spk-wrap-940">
              <Bar />
              <h2 className="spk-h2">{heading}</h2>
              {!doc.videoHeading && hosts[0] ? (
                <p className="spk-sub">
                  <ChairNameLink name={hosts[0].name} about={hosts[0].about} /> sat down with {first} ahead of the meeting.
                </p>
              ) : null}
              <div className="spk-video">
                <VideoCard video={doc.video} accentPlay />
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: about the speaker */}
        {showSpeaker ? (
          <section className={band("speaker")} data-section="speaker">
            <div className="spk-wrap spk-wrap-940">
              <Bar />
              <h2 className="spk-h2">About {doc.name}</h2>
              {aboutSpeaker.map((paragraph, index) => (
                <p key={index} className={index === 0 ? "spk-para spk-para-first" : "spk-para"}>
                  {paragraph}
                </p>
              ))}
              {doc.options.links && links.length > 0 ? (
                <div className="spk-links">
                  {links.map((link) => (
                    <a key={link.label} className="spk-btn spk-btn-link" href={link.href} target="_blank" rel="noopener nofollow">
                      <LinkIcon /> {link.label}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* SECTION: this speaker's talks (optional) */}
        {showTalks ? (
          <section className={band("talks")} data-section="talks">
            <div className="spk-wrap">
              <Bar />
              <h2 className="spk-h2">Talks {first} gives</h2>
              <p className="spk-sub">{first} speaks to Vistage groups on more than one subject.</p>
              <div className="spk-g3 spk-talks">
                {doc.talks.map((item) => (
                  <div className="spk-card" key={item.id}>
                    {!after && talk?.id === item.id ? <span className="spk-here">At this meeting</span> : null}
                    <div className="spk-card-bar" />
                    <h3>{item.title}</h3>
                    {item.summary ? <p>{item.summary}</p> : null}
                    {item.bestFor ? (
                      <div className="spk-best">
                        <strong>Best for:</strong> {item.bestFor}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: pre-work for members (only while Speaker pre-work is on, and only before the meeting) */}
        {showPrework ? (
          <section className={band("prework")} data-section="prework">
            <div className="spk-wrap spk-wrap-940">
              <Bar />
              <h2 className="spk-h2">Before the meeting</h2>
              <p className="spk-sub">For members of the group. {first} asks that you come having done the following.</p>
              <ol className="spk-prework">
                {doc.prework.map((item, index) => (
                  <li key={index}>
                    <strong>{index + 1}.</strong> {item}
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}

        {/* SECTION: resources from the speaker. Three states: open, waiting for the meeting, members only */}
        {showResources ? (
          <section className={band("resources")} data-section="resources" data-state={page.resources.state}>
            <div className="spk-wrap spk-wrap-940">
              <Bar />
              <h2 className="spk-h2">Resources from {doc.name}</h2>
              {page.resources.state === "open" ? (
                <>
                  <p className="spk-sub">Provided by {first} for the group.</p>
                  <ul className="spk-resources">
                    {page.resources.items.map((item) => {
                      const inner = (
                        <>
                          <span className="spk-res-icon">
                            <Icon size={18}>
                              {item.typeLabel === "Link" ? (
                                <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />
                              ) : (
                                <>
                                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                                  <path d="M14 3v5h5" />
                                </>
                              )}
                            </Icon>
                          </span>
                          <span className="spk-res-text">
                            <span className="spk-res-title">{item.title}</span>
                            <span className="spk-res-type">{item.typeLabel}</span>
                          </span>
                          <span className="spk-res-go">
                            <Icon size={18}>{item.typeLabel === "Link" ? <path d="M7 17L17 7M9 7h8v8" /> : <path d="M12 4v12M6 11l6 6 6-6M4 20h16" />}</Icon>
                          </span>
                        </>
                      );
                      return (
                        <li key={item.id}>
                          {item.href ? (
                            <a href={item.href} className="spk-res" rel={item.typeLabel === "Link" ? "noopener nofollow" : undefined}>
                              {inner}
                            </a>
                          ) : (
                            <div className="spk-res">{inner}</div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </>
              ) : (
                <div className="spk-res-note">
                  <span className="spk-res-note-icon">
                    {page.resources.state === "wait" ? (
                      <Icon>
                        <rect x="3" y="5" width="18" height="16" rx="2" />
                        <path d="M3 10h18M8 3v4M16 3v4" />
                      </Icon>
                    ) : (
                      <Icon size={22}>
                        <rect x="5" y="11" width="14" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                      </Icon>
                    )}
                  </span>
                  <div className="spk-min">
                    {page.resources.state === "wait" ? (
                      <>
                        <h3>Available after the meeting</h3>
                        <p>
                          {first}&apos;s slides and handouts will be here for members of the group once the meeting{page.date ? ` on ${page.date}` : ""} is over.
                        </p>
                      </>
                    ) : (
                      <>
                        <h3>For members of the group</h3>
                        <p>These resources are for the group&apos;s members. If you are a member, use the private link your chair sent you.</p>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </section>
        ) : null}

        {/* SECTION: recap after the meeting (shows only once the meeting date has passed) */}
        {showRecap ? (
          <section className={band("recap")} data-section="recap">
            <div className="spk-wrap spk-wrap-1040">
              <Bar />
              <h2 className="spk-h2">From the meeting</h2>
              {paragraphs(doc.recap).map((paragraph, index) => (
                <p key={index} className="spk-recap">
                  {paragraph}
                </p>
              ))}
              {doc.recapPhotos.length > 0 ? (
                <div className="spk-g3 spk-recap-photos">
                  {doc.recapPhotos.map((photo, index) => (
                    <div key={photo.fileId}>
                      <img src={photo.url} alt={`From the meeting, photo ${index + 1}`} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* SECTION: next step. A guest seat starts with a CEO interview */}
        {page.form ? (
          <section id="next" className="spk-band spk-next" data-section="next">
            <div className="spk-tint" />
            <div className="spk-wrap spk-rel spk-next-wrap">
              <div className="spk-g2 spk-next-grid">
                <div className="spk-min">
                  <h2 className="spk-next-title">{after || timing === "none" ? "Join us at the next meeting" : "Join us as a guest for this talk"}</h2>
                  {page.form === "seat" && page.date ? (
                    <p className="spk-next-lead">
                      {doc.name} speaks to the group on <strong>{page.date}</strong>. A small number of guest seats are open to business leaders who are a fit for the group.
                    </p>
                  ) : page.form === "interview" && page.nextMeetingDate ? (
                    <p className="spk-next-lead">
                      The group&apos;s next meeting is on <strong>{page.nextMeetingDate}</strong>. A small number of guest seats are open to business leaders who are a fit for the group.
                    </p>
                  ) : (
                    <p className="spk-next-lead">A small number of guest seats are open to business leaders who are a fit for the group.</p>
                  )}
                  <ol className="spk-steps">
                    <li>
                      <span className="spk-step-number">1</span>
                      <div className="spk-min">
                        <div className="spk-step-title">Tell us about you</div>
                        <div className="spk-step-text">Send the short form with your company details.</div>
                      </div>
                    </li>
                    <li>
                      <span className="spk-step-number">2</span>
                      <div className="spk-min">
                        <div className="spk-step-title">
                          Talk with {hosts.length > 0 ? <Names hosts={hosts} joiner=" or " /> : view.siteName}
                        </div>
                        <div className="spk-step-text">This is the CEO interview: a conversation about your business and what you want from a peer group.</div>
                      </div>
                    </li>
                    <li>
                      <span className="spk-step-number">3</span>
                      <div className="spk-min">
                        <div className="spk-step-title">Get your invitation</div>
                        <div className="spk-step-text">If it is a fit for both of you, you are invited to the meeting and sent the location.</div>
                      </div>
                    </li>
                  </ol>
                </div>
                <div className="spk-form-card">
                  <SpeakerForm speaker={page.slug} mode={page.form} hostNames={hostNames} again={`/speakers/${page.slug}`} preview={props.preview} />
                </div>
              </div>
            </div>
          </section>
        ) : null}
      </main>
      <SpeakerFooter view={view} />
    </div>
  );
}
