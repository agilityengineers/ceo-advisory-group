import type { FrontPageView } from "@/features/front-page/view";
import { interviewPath } from "@/features/interview/rules";
import { Arrow, SpeakerFooter, SpeakerHeader, speakerVars } from "./SpeakerPage";
import { speakerPath } from "./rules";
import type { ListCard } from "./store";
import "./speaker-page.css";

/* eslint-disable @next/next/no-img-element */

function Card({ card, past }: { card: ListCard; past: boolean }) {
  return (
    <a className="spk-person" href={speakerPath(card.slug)}>
      <div className="spk-person-top">
        <div className="spk-person-photo">{card.photoUrl ? <img src={card.photoUrl} alt="" /> : null}</div>
        <span className={past ? "spk-person-pill spk-person-pill-past" : "spk-person-pill"}>{past ? "Past" : "Upcoming"}</span>
      </div>
      <h3>{card.name}</h3>
      {card.role ? <div className="spk-person-role">{card.role}</div> : null}
      {card.talkTitle ? <p className="spk-person-talk">{card.talkTitle}</p> : null}
      <div className="spk-person-date">{card.date}</div>
    </a>
  );
}

/**
 * The site's Speakers page. Design file: Speakers.dc.html.
 *
 * Speakers coming up, then past speakers unless the chair hides them.
 * Only published speakers the chair set to show in the list appear.
 */
export function SpeakersList(props: { view: FrontPageView; coming: ListCard[]; past: ListCard[]; showPast: boolean }) {
  const { view } = props;
  const interview = interviewPath(view.links.interview, "speakers");
  const showPast = props.showPast && props.past.length > 0;
  return (
    <div className="spk" style={speakerVars(view)} data-template={view.template}>
      <main id="main">
        {/* SECTION: header + title */}
        <section className="spk-band" data-section="hero">
          <div className="spk-tint" />
          <div className="spk-wrap spk-rel">
            <SpeakerHeader view={view} speakersHref="/speakers" interviewHref={interview} />
            <div className="spk-list-hero">
              <h1 className="spk-list-title">Speakers</h1>
              <p className="spk-list-lead">
                Each month the group works with a speaker chosen for what its members are facing right now. Here is who is coming, and who has been in the room.
              </p>
            </div>
          </div>
        </section>

        {/* SECTION: upcoming speakers */}
        <section className="spk-list-sec spk-light" data-section="coming">
          <div className="spk-wrap">
            <h2 className="spk-list-h2">Coming up</h2>
            {props.coming.length > 0 ? (
              <div className="spk-g3 spk-cards">
                {props.coming.map((card) => (
                  <Card key={card.slug} card={card} past={false} />
                ))}
              </div>
            ) : (
              <p className="spk-empty">The next speakers have not been announced yet. Check back soon.</p>
            )}
          </div>
        </section>

        {/* SECTION: past speakers (optional) */}
        {showPast ? (
          <section className="spk-list-past spk-light" data-section="past">
            <div className="spk-wrap">
              <h2 className="spk-list-h2">Past speakers</h2>
              <div className="spk-g3 spk-cards">
                {props.past.map((card) => (
                  <Card key={card.slug} card={card} past />
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* SECTION: closing */}
        <section className="spk-closing spk-light" data-section="closing">
          <div className="spk-wrap">
            <h2 className="spk-closing-title">Want to hear one of these talks in person?</h2>
            <p>A guest seat starts with a conversation with the chair.</p>
            <a className="spk-btn spk-btn-accent" href={interview}>
              Book a CEO interview <Arrow />
            </a>
          </div>
        </section>
      </main>
      <SpeakerFooter view={view} />
    </div>
  );
}
