"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { AddressNotes, addressWarningId } from "@/features/addresses/AddressNotes";
import { DesignPicker } from "@/features/designs/DesignPicker";
import { designOptions, type DesignChoice } from "@/features/designs/registry";
import { draftMeetingNoteAction, publishLandingAction, removeLandingAction, saveLandingAction, unpublishLandingAction, type LandingState } from "./actions";
import { industriesText } from "@/features/industries/rules";
import type { PromotedInfo } from "./meeting";
import {
  ARTICLE_SOURCE_LABEL,
  ARTICLE_SOURCES,
  arrangeChairs,
  CHAIR_LOOK_LABEL,
  CHAIR_LOOKS,
  chairKey,
  EDIT_LIMITS,
  initials,
  isAdvisorGroup,
  MEETING_MODE_LABEL,
  MEETING_MODES,
  noteForAfterEdit,
  noteIsCurrent,
  PROVIDER_INFO,
  SECTIONS,
  type ArticleSource,
  type ChairLook,
  type LandingDoc,
  type MeetingMode,
  type SectionId,
} from "./rules";
import type { MeetingChoice, VideoChoice } from "./store";
import "./landing-setup.css";

const Eye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const Plus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const Cross = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

type Props = {
  slug: string;
  address: string;
  siteOrigin: string;
  id: string;
  status: "draft" | "published";
  liveSlug: string;
  hasChanges: boolean;
  visits: number;
  interviewClicks: number;
  doc: LandingDoc;
  /** "Chief Executive". */
  groupType: string;
  meetingChoices: MeetingChoice[];
  meetingsOn: boolean;
  /**
   * The meeting each choice under "Meeting to promote" leads to, as the
   * meeting and speaker pages state it now: "next", and each upcoming
   * meeting by its id. A choice with no entry promotes no meeting.
   */
  meetingInfo: Record<string, PromotedInfo>;
  /** An AI key is connected, so wording can be drafted again. */
  aiConnected: boolean;
  /**
   * The chairs the site shows, in the site's own order: one, or two
   * co-chairs. Their names and photos are read from their profiles.
   */
  chairs: SiteChair[];
  /** How many feeds the site's front page reads. */
  frontFeeds: number;
  /** The front page's published design, which "Same as my front page" follows. */
  frontTemplate: string;
  /** The site's Videos list, for "Member videos". */
  videos: VideoChoice[];
  /** Front page settings, when the viewer may open them. */
  frontPageHref: string | null;
};

/** One of the site's chairs, as the "Chairs on this page" card lists them. */
export type SiteChair = { memberId?: string; name: string; title: string; photoUrl: string | null };

/** What the review screen sends: the parts a chair may change here, and the meeting it was showing. */
function editValues(doc: LandingDoc, keepNote: boolean, seenMeeting: PromotedInfo["stamp"] | null) {
  return { slug: doc.slug, meeting: doc.meeting, sections: doc.sections, memberVideos: doc.memberVideos, copy: doc.copy, keepNote, seenMeeting, chairs: doc.chairs, articles: doc.articles, design: doc.design };
}

/**
 * Dashboard, reviewing one landing page. Not drawn beyond the Review link
 * on LandingSetup.dc.html; built from the same parts.
 *
 * Every part the AI wrote is plain text the chair can change. Nothing
 * here reaches visitors until "Publish page".
 *
 * The meeting wording belongs to one meeting. The meeting's date, place,
 * seats and speaker are never typed here: the page reads them from the
 * meeting and speaker pages. When the meeting moves on, or its speaker
 * changes, the wording drops off the page until the chair drafts it
 * again or keeps it.
 */
export function ReviewScreen(props: Props) {
  const router = useRouter();
  const [doc, setDoc] = useState<LandingDoc>(props.doc);
  const [saved, setSaved] = useState<LandingDoc>(props.doc);
  const [status, setStatus] = useState(props.status);
  const [liveSlug, setLiveSlug] = useState(props.liveSlug);
  const [unpublished, setUnpublished] = useState(props.hasChanges);
  const [state, setState] = useState<LandingState>({ ok: true });
  const [busy, start] = useTransition();
  const [working, setWorking] = useState<"save" | "preview" | "publish" | "down" | "remove" | "note" | null>(null);
  // "Keep this wording", or wording just drafted again: it is for the meeting the page promotes now.
  const [keepNote, setKeepNote] = useState(false);
  const dirty = keepNote || JSON.stringify(doc) !== JSON.stringify(saved);
  const errors = state.errors ?? {};
  const { copy } = doc;
  const E = EDIT_LIMITS;

  // Nothing typed here is kept until it is saved, so leaving with changes asks first.
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const setCopy = <K extends keyof LandingDoc["copy"]>(name: K, value: LandingDoc["copy"][K]) =>
    setDoc((current) => ({ ...current, copy: { ...current.copy, [name]: value } }));

  // The meeting the page promotes with the choice on screen, or null for none.
  const promoting: PromotedInfo | null =
    !props.meetingsOn || doc.meeting.mode === "none" ? null : ((doc.meeting.mode === "next" ? props.meetingInfo.next : props.meetingInfo[doc.meeting.meetingId]) ?? null);
  const noteRewritten = doc.copy.meetingNote !== saved.copy.meetingNote;
  const noteCurrent = promoting !== null && (keepNote || noteRewritten || noteIsCurrent(doc.noteFor, promoting.stamp));

  function run(kind: "save" | "preview" | "publish") {
    setWorking(kind);
    start(async () => {
      const sending = doc;
      const values = editValues(sending, keepNote, promoting?.stamp ?? null);
      const result = kind === "publish" ? await publishLandingAction(props.slug, props.id, values) : await saveLandingAction(props.slug, props.id, values);
      setWorking(null);
      setState(result);
      if (!result.ok) return;
      // The server ties the wording to the meeting by the same rule.
      const noteFor = noteForAfterEdit(saved, sending, promoting?.stamp ?? null, keepNote);
      // A feed address is kept as it was checked: with its https, or as the feed a blog's own page names.
      const articles = { ...sending.articles, url: result.feedUrl ?? sending.articles.url };
      setSaved({ ...sending, noteFor, articles });
      setDoc((current) => ({ ...current, noteFor, articles: current.articles.url === sending.articles.url ? { ...current.articles, url: articles.url } : current.articles }));
      setKeepNote(false);
      if (kind === "publish" && result.publishedSlug) {
        setStatus("published");
        setLiveSlug(result.publishedSlug);
        setUnpublished(false);
      } else if (status === "published") {
        setUnpublished(true);
      } else {
        setLiveSlug(sending.slug);
      }
      if (kind === "preview") router.push(`/preview/${props.slug}/landing-pages/${props.id}`);
      else router.refresh();
    });
  }

  function preview() {
    if (!dirty) router.push(`/preview/${props.slug}/landing-pages/${props.id}`);
    else run("preview");
  }

  function redraft() {
    setWorking("note");
    start(async () => {
      const result = await draftMeetingNoteAction(props.slug, props.id, doc.meeting);
      setWorking(null);
      setState(result);
      if (result.ok && result.note !== undefined) {
        setCopy("meetingNote", result.note);
        setKeepNote(true);
      }
    });
  }

  function takeDown() {
    if (!window.confirm("Take this page down? Visitors will no longer be able to open it. Your draft is kept.")) return;
    setWorking("down");
    start(async () => {
      const result = await unpublishLandingAction(props.slug, props.id);
      setWorking(null);
      setState(result);
      if (result.ok) {
        setStatus("draft");
        setUnpublished(false);
        router.refresh();
      }
    });
  }

  function remove() {
    if (
      !window.confirm(
        `Delete this landing page? It cannot be brought back. Visitors who open its old link will be sent to ${props.address}. The people who asked for an interview from it stay on your board.`,
      )
    ) {
      return;
    }
    setWorking("remove");
    start(async () => {
      const result = await removeLandingAction(props.slug, props.id);
      setWorking(null);
      setState(result);
      if (result.ok) router.push(`/dashboard/${props.slug}/landing-pages`);
    });
  }

  const errorLine = (key: string) =>
    errors[key] ? (
      <p className="form-error" id={`r-${key.replace(/\./g, "-")}-error`}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `r-${key.replace(/\./g, "-")}-error` : undefined,
  });

  // The site's chairs in this page's order, and which of them the page shows.
  const arranged = arrangeChairs(props.chairs, doc.chairs);
  const shownKeys = new Set(arranged.shown.map(chairKey));
  const setChairs = (chairs: Partial<LandingDoc["chairs"]>) => setDoc((current) => ({ ...current, chairs: { ...current.chairs, ...chairs } }));
  const toggleChair = (key: string) => setChairs({ hidden: shownKeys.has(key) ? [...doc.chairs.hidden, key] : doc.chairs.hidden.filter((hidden) => hidden !== key) });
  const switchPositions = () => setChairs({ order: [...arranged.all].reverse().map(chairKey) });
  const setArticles = (articles: Partial<LandingDoc["articles"]>) => setDoc((current) => ({ ...current, articles: { ...current.articles, ...articles } }));

  // A problem with one town is shown under the whole list.
  const townsError = Object.keys(errors).find((key) => key.startsWith("copy.towns")) ?? "copy.towns";
  const liveUrl = `${props.siteOrigin}/for/${liveSlug}`;
  const meetingLabel = doc.meeting.mode === "specific" ? (props.meetingChoices.find((m) => m.id === doc.meeting.meetingId)?.label ?? "") : "";

  // Member videos: the ticked videos still in the Videos list, or the front page's testimonials when none is ticked.
  const ticked = props.videos.filter((video) => doc.memberVideos.ids.includes(video.id));
  const videoPool = ticked.length > 0 ? ticked.length : props.videos.filter((video) => video.testimonial).length;
  const tick = (id: string, on: boolean) =>
    setDoc((current) => ({
      ...current,
      memberVideos: {
        ...current.memberVideos,
        // Kept in the order of the Videos list; a video no longer in the list drops out here.
        ids: props.videos.filter((video) => (video.id === id ? on : current.memberVideos.ids.includes(video.id))).map((video) => video.id),
      },
    }));

  return (
    <div className="lp" data-dirty={dirty ? "true" : "false"} data-status={status}>
      <header className="page-head">
        <div>
          <div className="page-kicker">
            <Link href={`/dashboard/${props.slug}/landing-pages`}>Landing pages</Link>
          </div>
          <h1 className="page-title">Review landing page</h1>
        </div>
        <div className="lp-head-actions">
          <button type="button" className="btn" disabled={busy} onClick={preview}>
            <Eye /> {working === "preview" ? "Opening the preview" : "Preview page"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => run("save")}>
            {working === "save" ? "Saving" : "Save draft"}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run("publish")}>
            {working === "publish" ? "Publishing" : "Publish page"}
          </button>
        </div>
      </header>

      <p className="page-lead lp-state" data-testid="landing-state">
        {status === "published" ? (
          <>
            <span className="pill pill-ok">Published</span>{" "}
            <a href={liveUrl} target="_blank" rel="noopener">
              {props.address}/for/{liveSlug}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {unpublished || dirty ? " You have changes visitors cannot see yet. Publish the page to show them." : ""}
          </>
        ) : (
          <>
            <span className="pill pill-warn">Draft</span> Visitors cannot see this page until you publish it. Check every part the AI wrote first.
          </>
        )}
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <div className="cols">
        <div className="col col-main">
          {/* SECTION: the page's address */}
          <section className="card" aria-labelledby="r-address-h">
            <h2 className="h2" id="r-address-h">
              Page address
            </h2>
            <p className="help">The address you send to prospects. Use lowercase letters, numbers and hyphens.</p>
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-slug">
                  Page name
                </label>
                <div className="lp-slug">
                  <span className="lp-slug-prefix" aria-hidden="true">
                    {props.address}/for/
                  </span>
                  <input
                    id="r-slug"
                    className="field"
                    type="text"
                    maxLength={60}
                    value={doc.slug}
                    onChange={(event) => setDoc({ ...doc, slug: event.target.value })}
                    {...invalid("slug")}
                    aria-describedby={errors.slug ? "r-slug-error" : addressWarningId({ id: "r-slug-warning", slug: doc.slug, marked: false })}
                  />
                </div>
                {errorLine("slug")}
                <AddressNotes
                  id="r-slug-warning"
                  slug={doc.slug}
                  liveSlug={status === "published" ? liveSlug : ""}
                  address={props.address}
                  folder="for"
                  marked={Boolean(errors.slug)}
                />
              </div>
            </div>
          </section>

          {/* SECTION: headline and introduction */}
          <section className="card" aria-labelledby="r-hero-h">
            <h2 className="h2" id="r-hero-h">
              Headline and introduction
            </h2>
            <p className="help">The top of the page. Who the page is for also names its sections, such as &quot;What manufacturing CEOs are working through&quot;.</p>
            <div className="lp-form">
              <div className="lp-half">
                <label className="lbl" htmlFor="r-audience">
                  Who the page is for
                </label>
                <input id="r-audience" className="field" type="text" maxLength={E.audience} value={copy.audience} onChange={(event) => setCopy("audience", event.target.value)} {...invalid("copy.audience")} />
                {errorLine("copy.audience")}
              </div>
              <div className="lp-half">
                <label className="lbl" htmlFor="r-area-name">
                  Area name
                </label>
                <input id="r-area-name" className="field" type="text" maxLength={E.areaName} value={copy.areaName} onChange={(event) => setCopy("areaName", event.target.value)} {...invalid("copy.areaName")} />
                {errorLine("copy.areaName")}
              </div>
              <div>
                <label className="lbl" htmlFor="r-headline">
                  Headline
                </label>
                <input id="r-headline" className="field" type="text" maxLength={E.headline} value={copy.headline} onChange={(event) => setCopy("headline", event.target.value)} {...invalid("copy.headline")} />
                {errorLine("copy.headline")}
              </div>
              <div>
                <label className="lbl" htmlFor="r-intro">
                  Introduction
                </label>
                <textarea id="r-intro" className="field lp-textarea" rows={4} maxLength={E.intro} value={copy.intro} onChange={(event) => setCopy("intro", event.target.value)} {...invalid("copy.intro")} />
                {errorLine("copy.intro")}
              </div>
            </div>
          </section>

          {/* SECTION: the next meeting's wording */}
          <section className="card" aria-labelledby="r-note-h" data-note={!promoting ? "none" : copy.meetingNote === "" ? "empty" : noteCurrent ? "current" : "old"}>
            <h2 className="h2" id="r-note-h">
              Next meeting wording
            </h2>
            <p className="help">
              A few sentences on why this meeting is worth the reader&apos;s time. The meeting&apos;s date, place, seats and speaker are not typed here: the page reads them from your
              meeting and speaker pages each time it is opened, so they are always up to date.
            </p>
            <dl className="lp-facts" data-testid="meeting-now">
              <dt>Promoting</dt>
              <dd>{promoting ? promoting.label : "No meeting. The page promotes the CEO interview only."}</dd>
              {promoting ? (
                <>
                  <dt>Speaker</dt>
                  <dd>{promoting.speaker || "None attached, so the page shows no speaker."}</dd>
                </>
              ) : null}
            </dl>
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-note">
                  What is on at this meeting
                </label>
                <textarea
                  id="r-note"
                  className="field lp-textarea"
                  rows={4}
                  maxLength={E.meetingNote}
                  value={copy.meetingNote}
                  onChange={(event) => setCopy("meetingNote", event.target.value)}
                  aria-describedby={errors["copy.meetingNote"] ? "r-copy-meetingNote-error r-note-state" : "r-note-state"}
                  aria-invalid={errors["copy.meetingNote"] ? true : undefined}
                />
                {errorLine("copy.meetingNote")}
              </div>
            </div>
            <p className="help" id="r-note-state" data-testid="note-state">
              {!doc.sections.meeting
                ? "The Next meeting section is switched off, so visitors see neither this wording nor the speaker."
                : !promoting
                  ? "With no meeting to promote, visitors do not see this wording."
                  : copy.meetingNote === ""
                    ? "No wording yet. The section still shows the speaker when the meeting has one."
                    : noteCurrent
                      ? "This wording is for the meeting above."
                      : "This wording was written for an earlier meeting, or for a different speaker, so visitors do not see it. Draft it again, or keep it if it still fits."}
            </p>
            <div className="lp-note-actions">
              <button type="button" className="btn" disabled={busy || !promoting || !props.aiConnected} onClick={redraft}>
                {working === "note" ? "Writing the wording" : "Draft this wording again"}
              </button>
              {promoting && copy.meetingNote !== "" && !noteCurrent ? (
                <button type="button" className="btn" disabled={busy} onClick={() => setKeepNote(true)}>
                  Keep this wording
                </button>
              ) : null}
            </div>
            {props.aiConnected ? null : <p className="help">Connect an AI key on Landing pages to draft the wording again. You can still type it yourself.</p>}
          </section>

          {/* SECTION: industry challenges */}
          <section className="card" aria-labelledby="r-ch-h">
            <h2 className="h2" id="r-ch-h">
              Industry challenges
            </h2>
            <p className="help">The issues this audience is working through. A page with none leaves the section out.</p>
            <div className="lp-rows">
              {copy.challenges.map((row, index) => (
                <div className="lp-row" key={index} data-row="challenge">
                  <div className="lp-row-fields">
                    <div>
                      <label className="lbl" htmlFor={`r-ch-${index}-title`}>
                        Challenge {index + 1} title
                      </label>
                      <input
                        id={`r-ch-${index}-title`}
                        className="field"
                        type="text"
                        maxLength={E.challengeTitle}
                        value={row.title}
                        onChange={(event) => setCopy("challenges", copy.challenges.map((item, at) => (at === index ? { ...item, title: event.target.value } : item)))}
                        {...invalid(`copy.challenges.${index}.title`)}
                      />
                      {errorLine(`copy.challenges.${index}.title`)}
                    </div>
                    <div>
                      <label className="lbl" htmlFor={`r-ch-${index}-text`}>
                        Challenge {index + 1} text
                      </label>
                      <textarea
                        id={`r-ch-${index}-text`}
                        className="field lp-textarea"
                        rows={2}
                        maxLength={E.challengeText}
                        value={row.text}
                        onChange={(event) => setCopy("challenges", copy.challenges.map((item, at) => (at === index ? { ...item, text: event.target.value } : item)))}
                        {...invalid(`copy.challenges.${index}.text`)}
                      />
                      {errorLine(`copy.challenges.${index}.text`)}
                    </div>
                  </div>
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={`Remove challenge ${index + 1}`}
                    onClick={() => setCopy("challenges", copy.challenges.filter((_, at) => at !== index))}
                  >
                    <Cross />
                  </button>
                </div>
              ))}
            </div>
            {copy.challenges.length < E.challenges ? (
              <button type="button" className="btn lp-add" onClick={() => setCopy("challenges", [...copy.challenges, { title: "", text: "" }])}>
                <Plus /> Add a challenge
              </button>
            ) : null}
          </section>

          {/* SECTION: questions and answers */}
          <section className="card" aria-labelledby="r-faq-h">
            <h2 className="h2" id="r-faq-h">
              Questions and answers
            </h2>
            <p className="help">Check each answer is true for your group. A page with none leaves the section out.</p>
            <div className="lp-rows">
              {copy.faqs.map((row, index) => (
                <div className="lp-row" key={index} data-row="faq">
                  <div className="lp-row-fields">
                    <div>
                      <label className="lbl" htmlFor={`r-faq-${index}-q`}>
                        Question {index + 1}
                      </label>
                      <input
                        id={`r-faq-${index}-q`}
                        className="field"
                        type="text"
                        maxLength={E.question}
                        value={row.question}
                        onChange={(event) => setCopy("faqs", copy.faqs.map((item, at) => (at === index ? { ...item, question: event.target.value } : item)))}
                        {...invalid(`copy.faqs.${index}.question`)}
                      />
                      {errorLine(`copy.faqs.${index}.question`)}
                    </div>
                    <div>
                      <label className="lbl" htmlFor={`r-faq-${index}-a`}>
                        Answer {index + 1}
                      </label>
                      <textarea
                        id={`r-faq-${index}-a`}
                        className="field lp-textarea"
                        rows={3}
                        maxLength={E.answer}
                        value={row.answer}
                        onChange={(event) => setCopy("faqs", copy.faqs.map((item, at) => (at === index ? { ...item, answer: event.target.value } : item)))}
                        {...invalid(`copy.faqs.${index}.answer`)}
                      />
                      {errorLine(`copy.faqs.${index}.answer`)}
                    </div>
                  </div>
                  <button type="button" className="iconbtn" aria-label={`Remove question ${index + 1}`} onClick={() => setCopy("faqs", copy.faqs.filter((_, at) => at !== index))}>
                    <Cross />
                  </button>
                </div>
              ))}
            </div>
            {copy.faqs.length < E.faqs ? (
              <button type="button" className="btn lp-add" onClick={() => setCopy("faqs", [...copy.faqs, { question: "", answer: "" }])}>
                <Plus /> Add a question
              </button>
            ) : null}
          </section>

          {/* SECTION: the local area */}
          <section className="card" aria-labelledby="r-area-h">
            <h2 className="h2" id="r-area-h">
              Local area
            </h2>
            <p className="help">The towns show under the headline and in the local area section. Check each one is really in your area.</p>
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-area-intro">
                  About the area
                </label>
                <textarea id="r-area-intro" className="field lp-textarea" rows={2} maxLength={E.areaIntro} value={copy.areaIntro} onChange={(event) => setCopy("areaIntro", event.target.value)} {...invalid("copy.areaIntro")} />
                {errorLine("copy.areaIntro")}
              </div>
              <div>
                <label className="lbl" htmlFor="r-towns">
                  Towns, one on each line
                </label>
                <textarea
                  id="r-towns"
                  className="field lp-textarea"
                  rows={8}
                  value={copy.towns.join("\n")}
                  onChange={(event) => setCopy("towns", event.target.value.split("\n").slice(0, E.towns))}
                  {...invalid(townsError)}
                />
                {errorLine(townsError)}
              </div>
            </div>
          </section>

          {/* SECTION: search and share text */}
          <section className="card" aria-labelledby="r-seo-h">
            <h2 className="h2" id="r-seo-h">
              Search and share text
            </h2>
            <p className="help">What search results and shared links show for this page.</p>
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-seo-title">
                  Page title
                </label>
                <input id="r-seo-title" className="field" type="text" maxLength={E.seoTitle} value={copy.seoTitle} onChange={(event) => setCopy("seoTitle", event.target.value)} {...invalid("copy.seoTitle")} />
                {errorLine("copy.seoTitle")}
              </div>
              <div>
                <label className="lbl" htmlFor="r-seo-desc">
                  Description
                </label>
                <textarea
                  id="r-seo-desc"
                  className="field lp-textarea"
                  rows={3}
                  maxLength={E.seoDescription}
                  value={copy.seoDescription}
                  onChange={(event) => setCopy("seoDescription", event.target.value)}
                  {...invalid("copy.seoDescription")}
                />
                {errorLine("copy.seoDescription")}
              </div>
            </div>
          </section>
        </div>

        <div className="col col-side">
          {/* SECTION: who the page is for (as set when it was generated) */}
          <section className="card" aria-labelledby="r-who-h">
            <h2 className="h2" id="r-who-h">
              About this page
            </h2>
            <p className="help">As you set it when the page was drafted. To change these, generate a new page.</p>
            <dl className="lp-facts">
              <dt>Industry</dt>
              <dd>{doc.industry}</dd>
              <dt>Group type</dt>
              <dd>{props.groupType}</dd>
              <dt>Local area</dt>
              <dd>{doc.area}</dd>
              {isAdvisorGroup(doc.programId) ? (
                <>
                  <dt>Profession</dt>
                  <dd>{doc.profession || "Any profession"}</dd>
                  <dt>Industries served</dt>
                  <dd>{doc.industriesServed.length > 0 ? industriesText(doc.industriesServed) : "Any"}</dd>
                </>
              ) : (
                <>
                  <dt>Company revenue</dt>
                  <dd>{doc.revenue}</dd>
                  <dt>Employees</dt>
                  <dd>{doc.employees}</dd>
                </>
              )}
              {doc.angle ? (
                <>
                  <dt>Angle</dt>
                  <dd>{doc.angle}</dd>
                </>
              ) : null}
              <dt>Drafted by</dt>
              <dd>{PROVIDER_INFO[doc.provider].option}</dd>
            </dl>
            {doc.answers.length > 0 ? (
              <>
                <div className="lbl lp-answers-h">What you told the AI</div>
                <dl className="lp-answers">
                  {doc.answers.map((row) => (
                    <div key={row.question}>
                      <dt>{row.question}</dt>
                      <dd>{row.answer}</dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : null}
          </section>

          {/* SECTION: the meeting the page promotes */}
          <section className="card" aria-labelledby="r-meet-h">
            <h2 className="h2" id="r-meet-h">
              Next meeting card
            </h2>
            <p className="help">Shown in the card at the top of the page, and in the Next meeting section. A meeting that has taken place drops off by itself.</p>
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-meet">
                  Meeting to promote
                </label>
                <select
                  id="r-meet"
                  className="field"
                  value={doc.meeting.mode}
                  onChange={(event) => setDoc({ ...doc, meeting: { ...doc.meeting, mode: event.target.value as MeetingMode } })}
                >
                  {MEETING_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {MEETING_MODE_LABEL[mode]}
                    </option>
                  ))}
                </select>
                {!props.meetingsOn && doc.meeting.mode !== "none" ? (
                  <p className="help">Group meeting pages are switched off for your site, so the page promotes the CEO interview only.</p>
                ) : null}
              </div>
              {doc.meeting.mode === "specific" ? (
                <div>
                  <label className="lbl" htmlFor="r-meeting">
                    Which meeting
                  </label>
                  <select
                    id="r-meeting"
                    className="field"
                    value={meetingLabel ? doc.meeting.meetingId : ""}
                    onChange={(event) => setDoc({ ...doc, meeting: { mode: "specific", meetingId: event.target.value } })}
                    {...invalid("meeting.meetingId")}
                  >
                    <option value="">Choose a meeting</option>
                    {props.meetingChoices.map((meeting) => (
                      <option key={meeting.id} value={meeting.id}>
                        {meeting.label}
                      </option>
                    ))}
                  </select>
                  {errorLine("meeting.meetingId")}
                </div>
              ) : null}
            </div>
          </section>

          {/* SECTION: which sections show */}
          <section className="card" aria-labelledby="r-sec-h">
            <h2 className="h2" id="r-sec-h">
              Sections
            </h2>
            <p className="help">The top of the page, the program, the local area and the closing always show.</p>
            <div className="lp-sections">
              {SECTIONS.map((section) => {
                const on = doc.sections[section.id];
                return (
                  <div className="lp-section" key={section.id}>
                    <div className="lp-section-text">
                      <div className="lp-section-name">{section.name}</div>
                      <div className="lp-section-desc">{section.desc}</div>
                    </div>
                    <span className="lp-section-status">{on ? "Showing" : "Hidden"}</span>
                    <button
                      type="button"
                      role="switch"
                      className="sw"
                      aria-checked={on}
                      aria-label={`Show ${section.name}`}
                      onClick={() => setDoc({ ...doc, sections: { ...doc.sections, [section.id as SectionId]: !on } })}
                    >
                      <span className="sw-track">
                        <span className="sw-knob" />
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION: which chairs the page shows, who comes first, and how two are shown */}
          <section className="card" aria-labelledby="r-chairs-h" data-card="chairs">
            <h2 className="h2" id="r-chairs-h">
              Chairs on this page
            </h2>
            <p className="help">
              Shown in round photos in the Chair profile section. Each photo and name leads to that chair&apos;s own page. Photos, names and bios come from Profile &amp; integrations, so there
              is nothing to type here.
            </p>
            {arranged.all.length === 0 ? (
              <div className="note">No chair has a name on their profile yet.</div>
            ) : (
              <div className="lp-sections">
                {arranged.all.map((chair, index) => {
                  const key = chairKey(chair);
                  const on = shownKeys.has(key);
                  return (
                    <div className="lp-section" key={key} data-chair={chair.name}>
                      <span className="lp-chair-dot">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a small round photo from the site's own files */}
                        {chair.photoUrl ? <img src={chair.photoUrl} alt="" /> : <span aria-hidden="true">{initials(chair.name)}</span>}
                      </span>
                      <div className="lp-section-text">
                        <div className="lp-section-name">{chair.name}</div>
                        <div className="lp-section-desc">{arranged.all.length > 1 ? `${index === 0 ? "First" : "Second"} · ${chair.title}` : chair.title}</div>
                      </div>
                      <span className="lp-section-status">{on ? "Showing" : "Hidden"}</span>
                      <button type="button" role="switch" className="sw" aria-checked={on} aria-label={`Show ${chair.name}`} onClick={() => toggleChair(key)}>
                        <span className="sw-track">
                          <span className="sw-knob" />
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
            {arranged.all.length === 2 ? (
              <>
                <div className="lp-chair-order">
                  <button type="button" className="btn" onClick={switchPositions}>
                    Switch positions
                  </button>
                  <span className="lp-chair-order-note" role="status" data-testid="chair-order">
                    {arranged.all[0].name} comes first.
                  </span>
                </div>
                <div className="lp-form">
                  <div>
                    <label className="lbl" htmlFor="r-look">
                      When both show
                    </label>
                    <select id="r-look" className="field" value={doc.chairs.look} onChange={(event) => setChairs({ look: event.target.value as ChairLook })}>
                      {CHAIR_LOOKS.map((look) => (
                        <option key={look} value={look}>
                          {CHAIR_LOOK_LABEL[look]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <p className="help">Whoever comes first is also named first in &quot;Book a CEO interview with&quot;, and their phone number is the one at the top of the page.</p>
              </>
            ) : null}
            {!doc.sections.chair ? (
              <p className="help">The Chair profile section is switched off, so no chair shows on this page.</p>
            ) : arranged.all.length > 0 && arranged.shown.length === 0 ? (
              <p className="help">With nobody showing, the Chair profile section is left out.</p>
            ) : null}
          </section>

          {/* SECTION: member videos, the page's own choice */}
          <section className="card" aria-labelledby="r-vid-h">
            <h2 className="h2" id="r-vid-h">
              Member videos
            </h2>
            <p className="help">
              Tick the videos this page may show. Each visit shows a set picked at random from them. With none ticked, the page uses the Testimonials
              videos from your front page.
            </p>
            {doc.sections.videos ? null : <p className="help">Member videos is hidden under Sections, so visitors see none of these.</p>}
            <div className="lp-form">
              <div>
                <label className="lbl" htmlFor="r-vid-count">
                  Videos to show
                </label>
                <select
                  id="r-vid-count"
                  className="field"
                  value={doc.memberVideos.count}
                  onChange={(event) => setDoc({ ...doc, memberVideos: { ...doc.memberVideos, count: event.target.value === "6" ? 6 : 3 } })}
                >
                  <option value={3}>3, in one row</option>
                  <option value={6}>6, in two rows</option>
                </select>
                {doc.memberVideos.count === 6 && videoPool < 6 ? (
                  <p className="help" data-testid="videos-short">
                    Two rows need at least six videos. This page has {videoPool} to choose from, so one row shows for now.
                  </p>
                ) : null}
              </div>
            </div>
            {props.videos.length === 0 ? (
              <div className="note">Your Videos list is empty, so this page shows no videos.</div>
            ) : (
              <fieldset className="lp-fieldset">
                <legend className="lbl">Videos for this page</legend>
                <div className="lp-picks">
                  {props.videos.map((video) => (
                    <label className="lp-pick" key={video.id}>
                      <input type="checkbox" checked={doc.memberVideos.ids.includes(video.id)} onChange={(event) => tick(video.id, event.target.checked)} />
                      {video.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={video.thumbnail} alt="" />
                      ) : (
                        <span className="lp-pick-none" aria-hidden="true">
                          No preview
                        </span>
                      )}
                      <span className="lp-pick-text">
                        <span className="lp-pick-title">{video.title}</span>
                        <span className="lp-pick-note">
                          Shown in: {video.shownIn}
                          {video.live ? "" : ". Visitors see it once you publish your front page"}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="help">
              Add or remove videos under {props.frontPageHref ? <Link href={props.frontPageHref}>Front page</Link> : "Front page"}, Videos. A video shown in
              &quot;Landing pages&quot; there stays off your front page.
            </p>
          </section>

          {/* SECTION: articles at the bottom of the page */}
          <section className="card" aria-labelledby="r-art-h" data-card="articles">
            <h2 className="h2" id="r-art-h">
              Articles at the bottom
            </h2>
            <p className="help">Your three latest posts, just above the closing section. Off until you switch it on.</p>
            <div className="lp-sections">
              <div className="lp-section">
                <div className="lp-section-text">
                  <div className="lp-section-name">Articles &amp; News</div>
                  <div className="lp-section-desc">The latest posts from your feed</div>
                </div>
                <span className="lp-section-status">{doc.articles.on ? "Showing" : "Hidden"}</span>
                <button type="button" role="switch" className="sw" aria-checked={doc.articles.on} aria-label="Show Articles & News" onClick={() => setArticles({ on: !doc.articles.on })}>
                  <span className="sw-track">
                    <span className="sw-knob" />
                  </span>
                </button>
              </div>
            </div>
            {doc.articles.on ? (
              <div className="lp-form">
                <div>
                  <label className="lbl" htmlFor="r-art-source">
                    Where the posts come from
                  </label>
                  <select id="r-art-source" className="field" value={doc.articles.source} onChange={(event) => setArticles({ source: event.target.value as ArticleSource })}>
                    {ARTICLE_SOURCES.map((source) => (
                      <option key={source} value={source}>
                        {ARTICLE_SOURCE_LABEL[source]}
                      </option>
                    ))}
                  </select>
                  {doc.articles.source === "front" && props.frontFeeds === 0 ? (
                    <p className="help" data-testid="no-front-feed">
                      Your front page has no feed yet, so there is nothing to show. Add one under Front page, or choose another RSS feed address.
                    </p>
                  ) : null}
                </div>
                {doc.articles.source === "own" ? (
                  <div>
                    <label className="lbl" htmlFor="r-art-url">
                      RSS feed address
                    </label>
                    <input
                      id="r-art-url"
                      className="field"
                      type="text"
                      inputMode="url"
                      autoComplete="off"
                      maxLength={500}
                      placeholder="For example: yourblog.com/feed"
                      value={doc.articles.url}
                      onChange={(event) => setArticles({ url: event.target.value })}
                      {...invalid("articles.url")}
                    />
                    {errorLine("articles.url")}
                    <p className="help">Checked when you save. You can also give your blog&apos;s own address, and we look for its feed.</p>
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>

          {/* SECTION: the page's design. Not in the drawing: the owner's addition, from the design registry. */}
          <section className="card" aria-labelledby="r-dz-h" data-card="design">
            <h2 className="h2" id="r-dz-h">
              Page design
            </h2>
            <p className="help">How this page looks. Visitors see a change once you publish.</p>
            <DesignPicker
              legend="Landing page design"
              name="design"
              value={doc.design}
              onChange={(next) => setDoc((current) => ({ ...current, design: next as DesignChoice }))}
              options={designOptions(props.frontTemplate)}
            />
          </section>

          {/* SECTION: visits and interview clicks */}
          <section className="card" aria-labelledby="r-count-h">
            <h2 className="h2" id="r-count-h">
              Visits and interview clicks
            </h2>
            <p className="help">Counted while the page is published. Interview clicks are CEO interview requests sent from this page.</p>
            <div className="lp-counts">
              <div>
                <div className="lp-count-value" data-count="visits">
                  {props.visits}
                </div>
                <div className="lp-count-label">Visits</div>
              </div>
              <div>
                <div className="lp-count-value" data-count="clicks">
                  {props.interviewClicks}
                </div>
                <div className="lp-count-label">Interview clicks</div>
              </div>
            </div>
          </section>

          {/* SECTION: take down or remove */}
          <section className="card" aria-labelledby="r-end-h">
            <h2 className="h2" id="r-end-h">
              Take down or remove
            </h2>
            <p className="help">Taking a page down keeps its draft. Removing it deletes the page and sends visitors who open its old link to {props.address}.</p>
            <div className="lp-danger">
              {status === "published" ? (
                <button type="button" className="btn" disabled={busy} onClick={takeDown}>
                  {working === "down" ? "Taking down" : "Take down"}
                </button>
              ) : null}
              <button type="button" className="btn" disabled={busy} onClick={remove}>
                {working === "remove" ? "Removing" : "Remove page"}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
