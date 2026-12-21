import type { CSSProperties, ReactNode } from "react";
import { ChairNameLink } from "@/features/chair-page/ChairNameLink";
import { telHref } from "@/features/front-page/chairs";
import { groupChairsOf } from "@/features/groups/public";
import { PRESETS } from "@/features/front-page/templates/Modern";
import { BOOK, footerLine } from "@/features/front-page/templates/wording";
import type { FrontPageView, ViewChair } from "@/features/front-page/view";
import { interviewPath } from "@/features/interview/rules";
import { joinNames } from "@/features/recipients/rules";
import { formatDay, formatTimeRange } from "@/features/time/zones";
import { GuestForm } from "./GuestForm";
import { agendaRows, meetingPath, pillText } from "./rules";
import type { MeetingSpeaker } from "./speaker";
import type { PublicMeeting } from "./store";
import "@/features/chair-page/chair-link.css";
import "./meeting-page.css";

/* eslint-disable @next/next/no-img-element */

const Icon = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
const Arrow = () => (
  <Icon size={18}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </Icon>
);

const HERO_TINT = {
  light: "linear-gradient(100deg,rgba(0,40,62,.95) 0%,rgba(0,63,94,.86) 55%,rgba(0,63,94,.70) 100%)",
  midnight: "linear-gradient(100deg,rgba(4,14,25,.96) 0%,rgba(8,28,47,.9) 55%,rgba(8,28,47,.78) 100%)",
};

/** Names joined in a sentence, each with its own "About the chair" link: "Ann Lee and Ben Ray". */
function Names({ chairs, joiner }: { chairs: ViewChair[]; joiner: string }) {
  return (
    <>
      {chairs.map((chair, index) => (
        <span key={chair.name}>
          {index > 0 ? joiner : null}
          <ChairNameLink name={chair.name} about={chair.about} />
        </span>
      ))}
    </>
  );
}

/** An address someone typed is only a link when it is a web link, such as a Zoom link. */
function webAddress(text: string): string | null {
  if (!/^https:\/\/[^\s]+$/i.test(text)) return null;
  try {
    return new URL(text).toString();
  } catch {
    return null;
  }
}

function Where({ text }: { text: string }) {
  const href = webAddress(text);
  if (!href) return <>{text}</>;
  return (
    <a href={href} rel="noopener nofollow">
      {text}
    </a>
  );
}

/**
 * A group meeting page. Design file: MeetingPage.dc.html.
 *
 * It wears the site's logo, footer and colours. The date always shows;
 * the location only when the chair switched Location on. A meeting whose
 * day is over stays up without its form.
 */
export function MeetingPage(props: {
  /** The site's published front page settings: logo, template, chairs, footer and links. */
  view: FrontPageView;
  meeting: PublicMeeting;
  /** The site's time zone, to name the zone the times are in. */
  timeZone: string;
  /** Where "Download the program overview (PDF)" leads, or null when the program has no file. */
  pdfHref: string | null;
  /** The speaker attached to this meeting, if any. */
  speaker: MeetingSpeaker | null;
  /** The private preview of a draft: the form shows but does not send. */
  preview?: boolean;
}) {
  const { view, meeting, speaker } = props;
  const { doc, program } = meeting;
  const midnight = view.template === "midnight";
  const t = (midnight ? PRESETS.midnight : PRESETS.modern).theme;
  const vars = {
    "--mtg-tint": midnight ? HERO_TINT.midnight : HERO_TINT.light,
    "--mtg-brand": t.brand,
    "--mtg-page": t.page,
    "--mtg-alt": t.alt,
    "--mtg-card": t.card,
    "--mtg-line": t.line,
    "--mtg-line-soft": midnight ? t.line : "#e6edf2",
    "--mtg-ink": t.ink,
    "--mtg-body": t.body,
    "--mtg-link": t.link,
    "--mtg-foot": t.foot,
    "--mtg-foot-text": t.footText,
    "--mtg-focus-light": midnight ? "#ffb400" : t.link,
  } as CSSProperties;

  // The chairs who lead the meeting's group, whatever the front page's Single chair / Co-chairs setting.
  const chairs = groupChairsOf(view.everyChair, meeting.group);
  const co = chairs.length > 1;
  const phone = chairs.find((chair) => chair.phone)?.phone ?? "";
  const tel = telHref(phone);
  // The layout is drawn for one or two chairs: a group with more names them all and shows the first two photos.
  const photos = chairs.filter((chair) => chair.photoUrl).slice(0, 2);
  const date = formatDay(doc.date);
  const time = formatTimeRange(doc.date, doc.startTime, doc.endTime, props.timeZone);
  const open = !meeting.isPast;

  const showAbout = doc.sections.about;
  const showAgenda = doc.sections.agenda && doc.agenda.length > 0;
  const showProgram = doc.sections.program && program.hasProgram;
  const showSpeaker = doc.sections.speaker && speaker !== null;
  const expectCards = (doc.who ? 1 : 0) + (doc.format ? 1 : 0) + (chairs.length > 0 ? 1 : 0);
  const agenda = agendaRows(doc);

  return (
    <div className="mtg" style={vars} data-template={view.template}>
      <main id="main">
        {/* SECTION: header + meeting hero + guest request form */}
        <section className="mtg-band" data-section="hero">
          <div className="mtg-tint" />
          <div className="mtg-wrap mtg-rel">
            <header className="mtg-header">
              <a href={view.links.home} className="mtg-brand">
                {view.logo.show ? (
                  <span className={view.logo.whiteBackground ? "mtg-logo mtg-logo-white" : "mtg-logo"}>
                    <img src={view.logo.src} alt="" className={view.logo.isDefault ? "mtg-logo-default" : undefined} />
                  </span>
                ) : null}
                <span className="mtg-brand-name">{view.siteName}</span>
              </a>
              <div className="mtg-head-actions">
                {tel ? (
                  <a href={tel} className="mtg-phone">
                    {phone}
                  </a>
                ) : null}
                {open ? (
                  <a className="mtg-btn mtg-btn-accent mtg-btn-small" href="#rsvp">
                    Request a seat
                  </a>
                ) : null}
              </div>
            </header>
            <div className="mtg-g2 mtg-hero-grid">
              <div className="mtg-min">
                <div className="mtg-pill">{pillText(program)}</div>
                <h1 className="mtg-h1">{doc.headline}</h1>
                {doc.lead ? <p className="mtg-lead">{doc.lead}</p> : null}
                <div className="mtg-g2 mtg-facts">
                  {date ? (
                    <div className="mtg-fact" data-fact="date">
                      <span className="mtg-fact-icon">
                        <Icon>
                          <rect x="3" y="5" width="18" height="16" rx="2" />
                          <path d="M3 10h18M8 3v4M16 3v4" />
                        </Icon>
                      </span>
                      <div className="mtg-min">
                        <div className="mtg-fact-label">Date</div>
                        <div className="mtg-fact-value">{date}</div>
                      </div>
                    </div>
                  ) : null}
                  {time ? (
                    <div className="mtg-fact" data-fact="time">
                      <span className="mtg-fact-icon">
                        <Icon>
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </Icon>
                      </span>
                      <div className="mtg-min">
                        <div className="mtg-fact-label">Time</div>
                        <div className="mtg-fact-value">{time}</div>
                      </div>
                    </div>
                  ) : null}
                  <div className="mtg-fact" data-fact="location">
                    <span className="mtg-fact-icon">
                      <Icon>
                        <path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" />
                        <circle cx="12" cy="10" r="2.5" />
                      </Icon>
                    </span>
                    <div className="mtg-min">
                      <div className="mtg-fact-label">Location</div>
                      <div className="mtg-fact-value">{doc.sections.location && doc.where ? <Where text={doc.where} /> : "Shared once your seat is confirmed"}</div>
                    </div>
                  </div>
                  {meeting.seatsLeft !== null ? (
                    <div className="mtg-fact" data-fact="seats">
                      <span className="mtg-fact-icon">
                        <Icon>
                          <circle cx="9" cy="8" r="3" />
                          <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .8 3 3 3 6" />
                        </Icon>
                      </span>
                      <div className="mtg-min">
                        <div className="mtg-fact-label">Guest seats</div>
                        <div className="mtg-fact-value">{meeting.seatsLeft}</div>
                      </div>
                    </div>
                  ) : null}
                </div>
                {doc.sections.chair && chairs.length > 0 ? (
                  <div className="mtg-hosted">
                    {photos.length > 0 ? (
                      <div className="mtg-faces">
                        {photos.map((chair) => (
                          <div className="mtg-face" key={chair.name}>
                            <img src={chair.photoUrl ?? ""} alt={chair.name} />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="mtg-min">
                      <div className="mtg-hosted-label">Hosted by</div>
                      <div className="mtg-hosted-names">
                        <Names chairs={chairs} joiner=" & " />, {co ? "Vistage Co-Chairs" : chairs[0].title}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <div id="rsvp" className="mtg-form-card">
                {open ? (
                  <GuestForm
                    meeting={meeting.slug}
                    fields={meeting.fields}
                    choices={meeting.choices}
                    goesTo={joinNames(meeting.requestsGoTo, "and") || view.siteName}
                    inTouch={joinNames(meeting.requestsGoTo, "or") || view.siteName}
                    again={meetingPath(meeting.slug)}
                    preview={props.preview}
                  />
                ) : (
                  <div className="mtg-thanks">
                    <h2>This meeting has taken place</h2>
                    <p>Guest requests for this meeting are closed. To hear about the next one, book a CEO interview.</p>
                    <a className="mtg-btn mtg-btn-accent" href={interviewPath(view.links.interview, "meeting")}>
                      {BOOK} <Arrow />
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: what to expect (optional) */}
        {showAbout && expectCards > 0 ? (
          <section className="mtg-sec mtg-alt mtg-light" data-section="about">
            <div className="mtg-wrap">
              <div className="mtg-bar" />
              <h2 className="mtg-h2">What to expect</h2>
              <div className="mtg-g3 mtg-expect" data-count={expectCards}>
                {doc.who ? (
                  <div className="mtg-card">
                    <div className="mtg-card-bar" />
                    <h3>Who it&apos;s for</h3>
                    <p>{doc.who}</p>
                  </div>
                ) : null}
                {doc.format ? (
                  <div className="mtg-card">
                    <div className="mtg-card-bar" />
                    <h3>How the group works</h3>
                    <p>{doc.format}</p>
                  </div>
                ) : null}
                {chairs.length > 0 ? (
                  <div className="mtg-card" data-card="host">
                    <div className="mtg-card-bar" />
                    <h3>{co ? "Your hosts" : "Your host"}</h3>
                    <p>
                      <Names chairs={chairs} joiner=" and " />, {co ? "Vistage Co-Chairs" : chairs[0].title},{" "}
                      {co
                        ? "facilitate the meeting and will be your points of contact before and after."
                        : "facilitates the meeting and will be your point of contact before and after."}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: meet the speaker (optional; shows only when a speaker page is attached) */}
        {showSpeaker && speaker ? (
          <section className="mtg-speaker-sec mtg-light" data-section="speaker">
            <div className="mtg-wrap mtg-wrap-speaker">
              <div className="mtg-speaker">
                {speaker.photoUrl ? (
                  <div className="mtg-speaker-photo">
                    <img src={speaker.photoUrl} alt={speaker.name} />
                  </div>
                ) : null}
                <div className="mtg-speaker-text">
                  <div className="mtg-speaker-kicker">Guest speaker at this meeting</div>
                  <h2>{speaker.name}</h2>
                  {speaker.role ? <div className="mtg-speaker-role">{speaker.role}</div> : null}
                  {speaker.talkTitle || speaker.summary ? (
                    <p className="mtg-speaker-talk">
                      {speaker.talkTitle ? <strong>{speaker.talkTitle}.</strong> : null} {speaker.summary}
                    </p>
                  ) : null}
                </div>
                <a className="mtg-btn mtg-btn-brand" href={speaker.href}>
                  Meet the speaker <Arrow />
                </a>
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: agenda (optional) */}
        {showAgenda ? (
          <section className="mtg-sec mtg-light" data-section="agenda">
            <div className="mtg-wrap mtg-wrap-agenda">
              <div className="mtg-bar" />
              <h2 className="mtg-h2">Agenda</h2>
              <ol className="mtg-agenda">
                {agenda.map((row, index) => (
                  <li key={index}>
                    <div className="mtg-agenda-time">{row.time}</div>
                    <div className="mtg-agenda-text">{row.text}</div>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}

        {/* SECTION: about the program, with Explore link and PDF (optional; hidden for custom events) */}
        {showProgram ? (
          <section className="mtg-program-sec" data-section="program" data-first={showAgenda ? undefined : "true"}>
            <div className="mtg-wrap">
              <div className="mtg-program">
                <div className="mtg-program-logo">
                  <img src="/brand/vistage-logo.png" alt="Vistage" />
                </div>
                <div className="mtg-program-text">
                  <div className="mtg-program-label">{program.label}</div>
                  <h2>About the Vistage {program.name}</h2>
                  <p>{program.blurb}</p>
                  <div className="mtg-program-buttons">
                    {program.exploreUrl ? (
                      <a className="mtg-btn mtg-btn-accent" href={program.exploreUrl}>
                        Explore the {program.name} <Arrow />
                      </a>
                    ) : null}
                    {props.pdfHref ? (
                      <a className="mtg-btn mtg-btn-outline" href={props.pdfHref} id="program-pdf">
                        <Icon size={18}>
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
        ) : null}
      </main>

      {/* SECTION: footer */}
      <footer className="mtg-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> . <a href={view.links.privacy}>Privacy Policy</a>
      </footer>
    </div>
  );
}
