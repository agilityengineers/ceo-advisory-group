import type { CSSProperties, ReactNode } from "react";
import { ChairNameLink } from "@/features/chair-page/ChairNameLink";
import { telHref } from "@/features/front-page/chairs";
import { PRESETS } from "@/features/front-page/templates/Modern";
import { footerLine } from "@/features/front-page/templates/wording";
import type { FrontPageView } from "@/features/front-page/view";
import { formatTimeRange } from "@/features/time/zones";
import { hostsTitle, type EventHost } from "./hosts";
import { datesLine, eventPath, FORM_WORDING, formChoices, formKind } from "./rules";
import { SignupForm } from "./SignupForm";
import type { PublicEvent } from "./store";
import { initials, openTo, partnerViews, scheduleDays, speakerCards, type PageContext, type Who } from "./view";
import "@/features/chair-page/chair-link.css";
import "./event-page.css";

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

/** A typed location is only a link when it is a web link, such as a Zoom link. */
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

/** Names joined as drawn: "A", "A & B", "A, B & C", each with its own link. */
function HostNames({ hosts }: { hosts: EventHost[] }) {
  return (
    <>
      {hosts.map((host, index) => (
        <span key={`${host.name}-${index}`}>
          {index === 0 ? null : index === hosts.length - 1 ? " & " : ", "}
          <ChairNameLink name={host.name} about={host.about} />
        </span>
      ))}
    </>
  );
}

function WhoLine({ who }: { who: Who }) {
  if (who.kind === "none") return null;
  if (who.kind === "text") return <div className="evt-session-who">{who.text}</div>;
  if (who.kind === "chair") {
    return (
      <div className="evt-session-who">
        <ChairNameLink name={who.name} about={who.about} />, {who.title}
      </div>
    );
  }
  return (
    <div className="evt-session-who">
      {who.href ? <a href={who.href}>{who.name}</a> : who.name}
      {who.role ? `, ${who.role}` : ""}
    </div>
  );
}

const Bar = () => <div className="evt-bar" />;

/**
 * An event page. Design file: EventPage.dc.html, with every state in its
 * LOGIC block: who it is open to, one day or several, seats left or full
 * with a waitlist, instant confirmation or a request for the hosts, before
 * and after the event, and one host, co-chairs or several chairs.
 *
 * It wears the site's logo, footer and colours. An event always shows its
 * location. Once it has ended the form gives way to the recap.
 */
export function EventPage(props: {
  view: FrontPageView;
  event: PublicEvent;
  hosts: EventHost[];
  /** The site's chairs and the speaker pages, for the schedule and the speakers. */
  context: PageContext;
  timeZone: string;
  /** The private preview of a draft: the form shows but does not send. */
  preview?: boolean;
}) {
  const { view, event, hosts, context } = props;
  const { doc } = event;
  const midnight = view.template === "midnight";
  const t = (midnight ? PRESETS.midnight : PRESETS.modern).theme;
  const vars = {
    "--evt-tint": midnight ? HERO_TINT.midnight : HERO_TINT.light,
    "--evt-page": t.page,
    "--evt-alt": t.alt,
    "--evt-card": t.card,
    "--evt-line": t.line,
    "--evt-line-soft": midnight ? t.line : "#e6edf2",
    "--evt-ink": t.ink,
    "--evt-body": t.body,
    "--evt-mute": midnight ? t.body : "#5a6a77",
    "--evt-link": t.link,
    "--evt-foot": t.foot,
    "--evt-foot-text": t.footText,
    "--evt-focus-light": midnight ? "#ffb400" : t.link,
  } as CSSProperties;

  const phone = view.chairs.find((chair) => chair.phone)?.phone ?? "";
  const tel = telHref(phone);
  const ended = event.ended;
  const kind = formKind(doc.signup, event.counts.confirmed);
  const wording = kind ? FORM_WORDING[kind] : null;
  const dates = datesLine(doc);
  const time = formatTimeRange(doc.startDate, doc.startTime, doc.endTime, props.timeZone);
  const chips = openTo(doc, context);
  const faces = hosts.filter((host) => host.photoUrl);

  const recap = doc.recap.trim();
  const showRecap = ended && doc.sections.recap && (recap.length > 0 || doc.recapPhotos.length > 0);
  const days = doc.sections.schedule ? scheduleDays(doc, context) : [];
  const cards = doc.sections.speakers ? speakerCards(doc, context) : [];
  const partners = context.partnersOn && doc.sections.partners ? partnerViews(doc) : { presenting: [], supporting: [] };
  const showPartners = partners.presenting.length + partners.supporting.length > 0;
  const two = days.length > 1;
  const cta = ended ? (showRecap ? { href: "#recap", label: "See the recap" } : null) : wording ? { href: "#signup", label: wording.cta } : null;

  return (
    <div className="evt" style={vars} data-template={view.template} data-state={ended ? "after" : "before"}>
      <main id="main">
        {/* SECTION: header + event hero + sign-up form */}
        <section className="evt-band" data-section="hero">
          <div className="evt-tint" />
          <div className="evt-wrap evt-rel">
            <header className="evt-header">
              <a href={view.links.home} className="evt-brand">
                {view.logo.show ? (
                  <span className={view.logo.whiteBackground ? "evt-logo evt-logo-white" : "evt-logo"}>
                    <img src={view.logo.src} alt="" className={view.logo.isDefault ? "evt-logo-default" : undefined} />
                  </span>
                ) : null}
                <span className="evt-brand-name">{view.siteName}</span>
              </a>
              <div className="evt-head-actions">
                {tel ? (
                  <a href={tel} className="evt-phone">
                    {phone}
                  </a>
                ) : null}
                {cta ? (
                  <a className="evt-btn evt-btn-accent evt-btn-small" href={cta.href}>
                    {cta.label}
                  </a>
                ) : null}
              </div>
            </header>
            <div className="evt-g2 evt-hero-grid">
              <div className="evt-min">
                <div className="evt-pill">Event</div>
                <h1 className="evt-h1">{doc.name}</h1>
                {doc.description ? <p className="evt-lead">{doc.description}</p> : null}
                {chips.length > 0 ? (
                  <div className="evt-open">
                    <div className="evt-open-label" id="evt-open-to">
                      Open to
                    </div>
                    <ul className="evt-chips" aria-labelledby="evt-open-to">
                      {chips.map((chip) => (
                        <li className="evt-chip" key={chip}>
                          {chip}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <div className="evt-g2 evt-facts">
                  <div className="evt-fact" data-fact="dates">
                    <span className="evt-fact-icon">
                      <Icon>
                        <rect x="3" y="5" width="18" height="16" rx="2" />
                        <path d="M3 10h18M8 3v4M16 3v4" />
                      </Icon>
                    </span>
                    <div className="evt-min">
                      <div className="evt-fact-label">Dates</div>
                      <div className="evt-fact-value">{dates || "To be announced"}</div>
                    </div>
                  </div>
                  {time ? (
                    <div className="evt-fact" data-fact="time">
                      <span className="evt-fact-icon">
                        <Icon>
                          <circle cx="12" cy="12" r="9" />
                          <path d="M12 7v5l3 2" />
                        </Icon>
                      </span>
                      <div className="evt-min">
                        <div className="evt-fact-label">Time</div>
                        <div className="evt-fact-value">{time}</div>
                      </div>
                    </div>
                  ) : null}
                  <div className="evt-fact" data-fact="location">
                    <span className="evt-fact-icon">
                      <Icon>
                        <path d="M12 21s7-6.2 7-11a7 7 0 0 0-14 0c0 4.8 7 11 7 11z" />
                        <circle cx="12" cy="10" r="2.5" />
                      </Icon>
                    </span>
                    <div className="evt-min">
                      <div className="evt-fact-label">Location</div>
                      <div className="evt-fact-value">{doc.where ? <Where text={doc.where} /> : "To be announced"}</div>
                    </div>
                  </div>
                  {event.seatsLeft !== null && !ended ? (
                    <div className="evt-fact" data-fact="seats">
                      <span className="evt-fact-icon">
                        <Icon>
                          <circle cx="9" cy="8" r="3" />
                          <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5a3 3 0 0 1 0 6M18 14c2 .8 3 3 3 6" />
                        </Icon>
                      </span>
                      <div className="evt-min">
                        <div className="evt-fact-label">Seats</div>
                        <div className="evt-fact-value">
                          {event.seatsLeft > 0
                            ? `${event.seatsLeft} ${event.seatsLeft === 1 ? "seat" : "seats"} left`
                            : doc.signup.waitlist
                              ? "Full. Waitlist open."
                              : "Full."}
                        </div>
                      </div>
                    </div>
                  ) : null}
                </div>
                {hosts.length > 0 ? (
                  <div className="evt-hosted">
                    {faces.length > 0 ? (
                      <div className="evt-faces">
                        {faces.map((host, index) => (
                          <div className="evt-face" key={`${host.name}-${index}`} style={{ zIndex: faces.length - index }}>
                            <img src={host.photoUrl ?? ""} alt={host.name} />
                          </div>
                        ))}
                      </div>
                    ) : null}
                    <div className="evt-min">
                      <div className="evt-hosted-label">Hosted by</div>
                      <div className="evt-hosted-names">
                        <HostNames hosts={hosts} />, {hostsTitle(hosts)}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>

              <div id="signup" className="evt-form-card">
                {ended ? (
                  <div className="evt-ended">
                    <h2>This event has ended</h2>
                    <p>{showRecap ? "Thank you to everyone who joined us. The recap and photos are further down this page." : "Thank you to everyone who joined us."}</p>
                    {showRecap ? (
                      <a className="evt-btn evt-btn-accent" href="#recap">
                        See the recap <Arrow />
                      </a>
                    ) : null}
                  </div>
                ) : kind ? (
                  <SignupForm
                    event={event.slug}
                    kind={kind}
                    choices={formChoices({ audience: doc.audience, partnersOn: context.partnersOn, groupNames: context.groups.map((group) => group.name) })}
                    again={eventPath(event.slug)}
                    preview={props.preview}
                  />
                ) : (
                  <div className="evt-ended">
                    <h2>This event is full</h2>
                    <p>Every seat is taken, so sign-ups are closed.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* SECTION: recap, shown after the event */}
        {showRecap ? (
          <section id="recap" className="evt-sec evt-light" data-section="recap">
            <div className="evt-wrap">
              <Bar />
              <h2 className="evt-h2">Event recap</h2>
              {recap
                ? recap.split(/\n\s*\n/).map((paragraph, index) => (
                    <p className="evt-recap-text" key={index}>
                      {paragraph}
                    </p>
                  ))
                : null}
              {doc.recapPhotos.length > 0 ? (
                <div className="evt-g3 evt-recap-photos">
                  {doc.recapPhotos.map((photo, index) => (
                    <div key={photo.fileId}>
                      <img src={photo.url} alt={`From the event, photo ${index + 1}`} />
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ) : null}

        {/* SECTION: schedule, one or more days */}
        {days.length > 0 ? (
          <section className="evt-sec evt-alt evt-light" data-section="schedule">
            <div className="evt-wrap">
              <Bar />
              <h2 className="evt-h2">Schedule</h2>
              <div className={two ? "evt-g2 evt-days" : "evt-days evt-days-one"}>
                {days.map((day) => (
                  <div className="evt-day" key={day.n}>
                    <h3 className="evt-day-head">{day.label}</h3>
                    <ol className="evt-sessions">
                      {day.rows.map((row) => (
                        <li className="evt-session" key={row.id}>
                          <div className="evt-session-time">{row.time}</div>
                          <div className="evt-session-text">
                            <div className="evt-session-title">{row.title}</div>
                            <WhoLine who={row.who} />
                          </div>
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: speakers */}
        {cards.length > 0 ? (
          <section className="evt-sec evt-light" data-section="speakers">
            <div className="evt-wrap">
              <Bar />
              <h2 className="evt-h2">Speakers</h2>
              <div className="evt-g3 evt-speakers">
                {cards.map((card) => (
                  <div className="evt-speaker" key={card.key}>
                    <div className={card.logo ? "evt-speaker-photo evt-speaker-logo" : "evt-speaker-photo"}>
                      {card.photoUrl ? <img src={card.photoUrl} alt={card.logo ? "" : card.name} /> : <span aria-hidden="true">{initials(card.name)}</span>}
                    </div>
                    <h3>{card.name}</h3>
                    {card.role ? <div className="evt-speaker-role">{card.role}</div> : null}
                    {card.text ? <p>{card.text}</p> : null}
                    {card.href ? (
                      <a className="evt-speaker-link" href={card.href}>
                        Meet the speaker<span className="sr-only">: {card.name}</span>
                      </a>
                    ) : null}
                    {card.partner ? <span className="evt-partner-tag">Partner speaker</span> : null}
                  </div>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: partners and sponsors, while the feature is on for the site */}
        {showPartners ? (
          <section className="evt-sec evt-alt evt-light evt-partners-sec" data-section="partners">
            <div className="evt-wrap">
              <Bar />
              <h2 className="evt-h2">Partners and sponsors</h2>
              {partners.presenting.map((partner) => (
                <div className="evt-presenting" key={partner.id}>
                  {partner.logoUrl ? (
                    <div className="evt-presenting-logo">
                      <img src={partner.logoUrl} alt={`${partner.name} logo`} />
                    </div>
                  ) : null}
                  <div className="evt-presenting-text">
                    <div className="evt-presenting-label">Presenting partner</div>
                    <h3>{partner.name}</h3>
                    {partner.about ? <p>{partner.about}</p> : null}
                    {partner.href ? (
                      <a className="evt-presenting-link" href={partner.href} target="_blank" rel="noopener nofollow">
                        Visit {partner.name} <Arrow />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
              {partners.supporting.length > 0 ? (
                <>
                  <h3 className="evt-supporting-label">Supporting partners</h3>
                  <div className="evt-g3 evt-supporting">
                    {partners.supporting.map((partner) => (
                      <div className="evt-supporter" key={partner.id}>
                        {partner.logoUrl ? (
                          <div className="evt-supporter-logo">
                            <img src={partner.logoUrl} alt="" />
                          </div>
                        ) : null}
                        {partner.href ? (
                          <a href={partner.href} target="_blank" rel="noopener nofollow">
                            {partner.name}
                            <span className="sr-only"> (opens in a new tab)</span>
                          </a>
                        ) : (
                          <span className="evt-supporter-name">{partner.name}</span>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              ) : null}
            </div>
          </section>
        ) : null}
      </main>

      {/* SECTION: footer */}
      <footer className="evt-foot">
        {footerLine(view)}
        <a href={view.links.contact}>Contact Us</a>. <a href={view.links.terms}>Terms of Service</a> . <a href={view.links.privacy}>Privacy Policy</a>
      </footer>
    </div>
  );
}
