"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { AddressNotes, addressWarningId } from "@/features/addresses/AddressNotes";
import { freePageName } from "@/features/chair-page/rules";
import { goesToLine, RECIPIENT_ROLE, type RecipientChoice } from "@/features/recipients/rules";
import { publishMeetingAction, replaceProgramPdfAction, restoreProgramPdfAction, saveMeetingAction, type MeetingState } from "./actions";
import {
  askList,
  ATTEND_LABEL,
  ATTENDS,
  CUSTOM_HINTS,
  groupNameFor,
  startingRecipients,
  MAX_AGENDA,
  SECTIONS,
  suggestSlug,
  wordingFor,
  type AskField,
  type Attend,
  type GroupChoice,
  type MeetingDoc,
  type Program,
  type SectionId,
} from "./rules";
import "./meeting-setup.css";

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
const Eye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export type PdfRow = {
  programId: string;
  programName: string;
  file: { name: string; href: string; isLink: boolean; own: boolean } | null;
};

type Props = {
  slug: string;
  /** The site's address, shown before the page name. */
  address: string;
  /** The site's address with its scheme, for a link to the published page. */
  siteOrigin: string;
  /** The page being edited, or null for a new page. */
  id: string | null;
  status: "draft" | "published";
  /** The page name visitors use today, for a published page. */
  liveSlug: string;
  /** Published, with saved changes visitors cannot see yet. */
  hasChanges: boolean;
  doc: MeetingDoc;
  programs: Program[];
  /** Who "Send requests to" offers: the chairs, then assistants who can use Guests & leads. */
  recipients: RecipientChoice[];
  /** Page names other meeting pages on this site already use. */
  takenSlugs: string[];
  /** The site's groups: a page belongs to one, its name follows the group's public name, and its requests start with the group's chairs. */
  groups: GroupChoice[];
  pdfs: PdfRow[];
  /** "Eastern Time": the zone the times are written in. */
  timeZoneLabel: string;
  /** The viewer can open Team & access, so its name is a link. */
  canOpenTeam: boolean;
};


/**
 * Dashboard, new or edited group meeting page. Design file: MeetingSetup.dc.html.
 *
 * Nothing here reaches visitors until "Publish page". "Save draft" keeps
 * the work; "Preview page" saves it and shows it as visitors would see it.
 */
export function MeetingScreen(props: Props) {
  const router = useRouter();
  const { programs } = props;
  const [doc, setDoc] = useState<MeetingDoc>(props.doc);
  const [saved, setSaved] = useState<MeetingDoc>(props.doc);
  const [id, setId] = useState<string | null>(props.id);
  const [status, setStatus] = useState(props.status);
  const [liveSlug, setLiveSlug] = useState(props.liveSlug);
  const [unpublished, setUnpublished] = useState(props.hasChanges);
  const [state, setState] = useState<MeetingState>({ ok: true });
  const [busy, startBusy] = useTransition();
  const [working, setWorking] = useState<"save" | "preview" | "publish" | null>(null);

  const program = programs.find((candidate) => candidate.id === doc.programId) ?? programs[0];
  const taken = useMemo(() => new Set(props.takenSlugs), [props.takenSlugs]);
  // A Group choice shows only when the site has more than one group of this type.
  const sameType = props.groups.filter((group) => group.programId === doc.programId);
  const dirty = JSON.stringify(doc) !== JSON.stringify(saved);
  const errors = state.errors ?? {};

  // Nothing typed here is kept until it is saved, so leaving with changes asks first.
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  /**
   * Until the chair types a page name, it follows the group the page is
   * for (found from its type and who gets its requests), the type and the
   * date: "ceo-peer-group-january-2027".
   */
  const named = (next: MeetingDoc): MeetingDoc => {
    if (next.slugTyped) return next;
    const type = programs.find((candidate) => candidate.id === next.programId) ?? programs[0];
    const date = /^\d{4}-\d{2}-\d{2}$/.test(next.date) ? next.date : "";
    return { ...next, slug: freePageName(suggestSlug(type, date, groupNameFor(props.groups, next)), taken) };
  };
  const change = (make: (current: MeetingDoc) => MeetingDoc) => setDoc((current) => named(make(current)));
  const set = <K extends keyof MeetingDoc>(name: K, value: MeetingDoc[K]) => change((current) => ({ ...current, [name]: value }));

  /** A page's group, and "Send requests to" following it while the chair has not ticked others. */
  function withGroup(current: MeetingDoc, group: GroupChoice | null): Pick<MeetingDoc, "groupId" | "sendTo"> {
    const before = props.groups.find((candidate) => candidate.id === current.groupId) ?? null;
    const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const followed = same(current.sendTo, startingRecipients(props.recipients, before));
    return { groupId: group?.id ?? "", sendTo: followed ? startingRecipients(props.recipients, group) : current.sendTo };
  }

  function pickType(next: Program) {
    change((current) => {
      const before = wordingFor(programs.find((candidate) => candidate.id === current.programId) ?? next);
      const after = wordingFor(next);
      // Wording the chair has not changed follows the type; wording they wrote is kept.
      const follow = <K extends keyof typeof after>(key: K) => (current[key] === before[key] || current[key] === "" ? after[key] : current[key]);
      // The page moves to the first group of its new type, and its requests to that group's chairs.
      const group = props.groups.find((candidate) => candidate.programId === next.id) ?? null;
      const was = programs.find((candidate) => candidate.id === current.programId)?.guestForm.ask;
      // The guest form follows the type too, unless the chair has ticked it their own way.
      const ask = !was || JSON.stringify(current.ask) === JSON.stringify(was) ? { ...next.guestForm.ask } : current.ask;
      return {
        ...current,
        ...withGroup(current, group),
        programId: next.id,
        ask,
        headline: follow("headline"),
        lead: follow("lead"),
        who: follow("who"),
        format: follow("format"),
      };
    });
  }

  function run(kind: "save" | "preview" | "publish") {
    setWorking(kind);
    startBusy(async () => {
      const sending = doc;
      const result = kind === "publish" ? await publishMeetingAction(props.slug, id, sending) : await saveMeetingAction(props.slug, id, sending);
      setWorking(null);
      setState(result);
      if (result.id) {
        // Saved, even when it could not be published yet.
        setSaved(sending);
        if (id === null) {
          setId(result.id);
          window.history.replaceState(null, "", `/dashboard/${props.slug}/meetings/${result.id}`);
        }
        if (status === "published" && kind !== "publish") setUnpublished(true);
      }
      if (!result.ok) return;
      if (kind === "publish" && result.publishedSlug) {
        // Once published, the page name is the chair's: it no longer follows the type or the date.
        const chosen = { ...sending, slugTyped: true };
        setSaved(chosen);
        setDoc((current) => (current === sending ? chosen : { ...current, slugTyped: true }));
        setStatus("published");
        setLiveSlug(result.publishedSlug);
        setUnpublished(false);
      }
      if (kind === "preview" && result.id) router.push(`/preview/${props.slug}/meetings/${result.id}`);
    });
  }

  function preview() {
    if (!dirty && id) router.push(`/preview/${props.slug}/meetings/${id}`);
    else run("preview");
  }

  const errorLine = (key: string, elementId: string) =>
    errors[key] ? (
      <p className="form-error" id={elementId}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: string, elementId: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? elementId : undefined,
  });

  const isCustom = !program.hasProgram;
  const pdf = props.pdfs.find((row) => row.programId === program.id)?.file ?? null;
  const liveUrl = `${props.siteOrigin}/meetings/${liveSlug}`;

  return (
    <div className="ms" data-dirty={dirty ? "true" : "false"} data-status={status}>
      <header className="page-head">
        <div>
          <div className="page-kicker">
            <Link href={`/dashboard/${props.slug}/meetings`}>Group meeting pages</Link>
          </div>
          <h1 className="page-title">{props.id === null ? "New group meeting page" : "Edit group meeting page"}</h1>
        </div>
        <div className="ms-head-actions">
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

      <p className="page-lead ms-state" data-testid="meeting-state">
        {status === "published" ? (
          <>
            <span className="pill pill-ok">Published</span>{" "}
            <a href={liveUrl} target="_blank" rel="noopener">
              {props.address}/meetings/{liveSlug}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {unpublished || dirty ? " You have changes visitors cannot see yet. Publish the page to show them." : ""}
          </>
        ) : (
          <>
            <span className="pill pill-warn">Draft</span> Visitors cannot see this page until you publish it.
          </>
        )}
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <div className="cols">
        <div className="col col-main">
          {/* SECTION: 1. meeting type */}
          <section className="card" aria-labelledby="t-h">
            <h2 className="h2" id="t-h">
              1. Choose the meeting type
            </h2>
            <p className="help">The type decides which program content, Explore link and PDF are added to the page.</p>
            <div role="group" aria-label="Meeting type" className="ms-types">
              {programs.map((type) => (
                <button key={type.id} type="button" className="ms-type" aria-pressed={type.id === doc.programId} onClick={() => pickType(type)}>
                  <span className="ms-type-name">{type.short}</span>
                  <span className="ms-type-label">{type.label}</span>
                </button>
              ))}
            </div>
            {errorLine("programId", "m-type-error")}
            {sameType.length > 1 ? (
              <div style={{ marginTop: 14, maxWidth: 420 }}>
                <label className="lbl" htmlFor="m-group">
                  Group
                </label>
                <select
                  id="m-group"
                  className="field"
                  value={doc.groupId}
                  onChange={(event) => {
                    const group = sameType.find((candidate) => candidate.id === event.target.value) ?? null;
                    change((current) => ({ ...current, ...withGroup(current, group) }));
                  }}
                >
                  {sameType.map((group) => (
                    <option key={group.id} value={group.id}>
                      {group.label}
                    </option>
                  ))}
                </select>
                <p className="help">The page names this group&apos;s chairs.</p>
              </div>
            ) : null}
          </section>

          {/* SECTION: 2. meeting details */}
          <section className="card" aria-labelledby="d-h">
            <h2 className="h2" id="d-h">
              2. Meeting details
            </h2>
            <p className="help">These appear at the top of the page. You can change them any time.</p>
            <div className="ms-details">
              <div style={{ flex: "1 1 100%" }}>
                <label className="lbl" htmlFor="m-title">
                  Page headline
                </label>
                <input
                  id="m-title"
                  className="field"
                  type="text"
                  placeholder="Filled in from the meeting type"
                  maxLength={200}
                  value={doc.headline}
                  onChange={(event) => set("headline", event.target.value)}
                  {...invalid("headline", "m-title-error")}
                />
                {errorLine("headline", "m-title-error")}
              </div>
              <div style={{ flex: "1 1 180px" }}>
                <label className="lbl" htmlFor="m-date">
                  Date
                </label>
                <input
                  id="m-date"
                  className="field"
                  type="date"
                  value={doc.date}
                  onChange={(event) => set("date", event.target.value)}
                  {...invalid("date", "m-date-error")}
                />
                {errorLine("date", "m-date-error")}
              </div>
              <div style={{ flex: "1 1 140px" }}>
                <label className="lbl" htmlFor="m-start">
                  Start time
                </label>
                <input id="m-start" className="field" type="time" value={doc.startTime} onChange={(event) => set("startTime", event.target.value)} {...invalid("startTime", "m-start-error")} />
                {errorLine("startTime", "m-start-error")}
              </div>
              <div style={{ flex: "1 1 140px" }}>
                <label className="lbl" htmlFor="m-end">
                  End time
                </label>
                <input id="m-end" className="field" type="time" value={doc.endTime} onChange={(event) => set("endTime", event.target.value)} {...invalid("endTime", "m-end-error")} />
                {errorLine("endTime", "m-end-error")}
              </div>
              <div style={{ flex: "1 1 180px" }}>
                <label className="lbl" htmlFor="m-how">
                  How guests attend
                </label>
                <select id="m-how" className="field" value={doc.attend} onChange={(event) => set("attend", event.target.value as Attend)}>
                  {ATTENDS.map((attend) => (
                    <option key={attend} value={attend}>
                      {ATTEND_LABEL[attend]}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ flex: "2 1 300px" }}>
                <label className="lbl" htmlFor="m-where">
                  Venue address or Zoom link
                </label>
                <input id="m-where" className="field" type="text" maxLength={300} value={doc.where} onChange={(event) => set("where", event.target.value)} {...invalid("where", "m-where-error")} />
                {errorLine("where", "m-where-error")}
              </div>
              <div style={{ flex: "1 1 120px" }}>
                <label className="lbl" htmlFor="m-seats">
                  Guest seats
                </label>
                <input
                  id="m-seats"
                  className="field"
                  type="number"
                  min={0}
                  max={500}
                  step={1}
                  inputMode="numeric"
                  value={doc.guestSeats ?? ""}
                  onChange={(event) => {
                    const typed = event.target.value.trim();
                    set("guestSeats", typed === "" || Number.isNaN(Number(typed)) ? null : Number(typed));
                  }}
                  {...invalid("guestSeats", "m-seats-error")}
                />
                {errorLine("guestSeats", "m-seats-error")}
              </div>
            </div>
            <p className="help" style={{ marginTop: 12 }}>
              Times are in {props.timeZoneLabel}. You can change the time zone on <Link href={`/dashboard/${props.slug}/meetings#time-zone`}>Group meeting pages</Link>.
              The venue or Zoom link shows on the page only while Location is switched on below.
            </p>
          </section>

          {/* SECTION: 3. page sections */}
          <section className="card" aria-labelledby="s-h">
            <h2 className="h2" id="s-h">
              3. Page sections
            </h2>
            <p className="help">Turn sections on or off. Every section can be edited after the page is created.</p>
            <div className="ms-sections">
              {SECTIONS.map((section) => {
                const locked = section.id === "details";
                const unavailable = section.id === "program" && isCustom;
                const on = locked ? true : doc.sections[section.id as SectionId] && !unavailable;
                return (
                  <div className="ms-section" key={section.id}>
                    <div className="ms-section-text">
                      <div className="ms-section-name">{section.name}</div>
                      <div className="ms-section-desc">{section.desc}</div>
                    </div>
                    <span className="ms-section-status">{locked ? "Always on" : unavailable ? "Not used for custom events" : on ? "Showing" : "Hidden"}</span>
                    {locked || unavailable ? (
                      <span className="ms-section-gap" />
                    ) : (
                      <button
                        type="button"
                        role="switch"
                        className="sw"
                        aria-checked={on}
                        aria-label={`Show ${section.name}`}
                        onClick={() => set("sections", { ...doc.sections, [section.id]: !doc.sections[section.id as SectionId] })}
                      >
                        <span className="sw-track">
                          <span className="sw-knob" />
                        </span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* SECTION: 4. wording and agenda. Not drawn: "Every section can be edited after the page is created." */}
          <section className="card" aria-labelledby="w-h">
            <h2 className="h2" id="w-h">
              4. Wording and agenda
            </h2>
            <p className="help">Filled in from the meeting type. Change any of it for this meeting.</p>
            <div className="ms-wording">
              <div>
                <label className="lbl" htmlFor="m-lead">
                  Opening lines under the headline
                </label>
                <textarea
                  id="m-lead"
                  className="field"
                  rows={3}
                  maxLength={600}
                  placeholder={isCustom ? CUSTOM_HINTS.lead : undefined}
                  value={doc.lead}
                  onChange={(event) => set("lead", event.target.value)}
                  {...invalid("lead", "m-lead-error")}
                />
                {errorLine("lead", "m-lead-error")}
              </div>
              <div>
                <label className="lbl" htmlFor="m-who">
                  Who it is for
                </label>
                <textarea
                  id="m-who"
                  className="field"
                  rows={2}
                  maxLength={400}
                  placeholder={isCustom ? CUSTOM_HINTS.who : undefined}
                  value={doc.who}
                  onChange={(event) => set("who", event.target.value)}
                  {...invalid("who", "m-who-error")}
                />
                {errorLine("who", "m-who-error")}
              </div>
              <div>
                <label className="lbl" htmlFor="m-format">
                  How the group works
                </label>
                <textarea
                  id="m-format"
                  className="field"
                  rows={2}
                  maxLength={400}
                  placeholder={isCustom ? CUSTOM_HINTS.format : undefined}
                  value={doc.format}
                  onChange={(event) => set("format", event.target.value)}
                  {...invalid("format", "m-format-error")}
                />
                {errorLine("format", "m-format-error")}
              </div>
            </div>
            <fieldset className="ms-agenda">
              <legend className="lbl">Agenda</legend>
              <p className="help" style={{ marginTop: 0 }}>
                A line with no time shows without one. The first line starts at the meeting&apos;s start time and the last at its end time unless you give them times.
              </p>
              <div className="ms-agenda-rows">
                {doc.agenda.map((item, index) => (
                  <div className="ms-agenda-row" key={index}>
                    <input
                      aria-label={`Agenda line ${index + 1} time`}
                      className="field ms-agenda-time"
                      type="time"
                      value={item.time}
                      onChange={(event) => set("agenda", doc.agenda.map((row, at) => (at === index ? { ...row, time: event.target.value } : row)))}
                    />
                    <input
                      aria-label={`Agenda line ${index + 1}`}
                      className="field"
                      type="text"
                      maxLength={200}
                      value={item.text}
                      onChange={(event) => set("agenda", doc.agenda.map((row, at) => (at === index ? { ...row, text: event.target.value } : row)))}
                    />
                    <button type="button" className="iconbtn" aria-label={`Remove agenda line ${index + 1}`} onClick={() => set("agenda", doc.agenda.filter((_, at) => at !== index))}>
                      <Cross />
                    </button>
                  </div>
                ))}
              </div>
              {Object.entries(errors)
                .filter(([key]) => key === "agenda" || key.startsWith("agenda."))
                .map(([key, message]) => (
                  <p key={key} className="form-error">
                    {message}
                  </p>
                ))}
              <div style={{ marginTop: 12 }}>
                <button type="button" className="btn" disabled={doc.agenda.length >= MAX_AGENDA} onClick={() => set("agenda", [...doc.agenda, { time: "", text: "" }])}>
                  <Plus /> Add a line
                </button>
              </div>
            </fieldset>
          </section>
        </div>

        <div className="col ms-side">
          {/* SECTION: added automatically */}
          <section className="card ms-auto" aria-labelledby="a-h">
            <h2 className="h2" id="a-h">
              Added automatically
            </h2>
            <p className="help">Based on the meeting type you chose.</p>
            {isCustom ? (
              <p className="ms-custom-note">
                A custom event starts with the meeting details, agenda and guest request form only. No program content, Explore link or PDF is added. Write your own
                description on the page.
              </p>
            ) : (
              <dl className="ms-auto-list">
                <div>
                  <dt className="lbl">Program</dt>
                  <dd className="ms-auto-name">{program.name}</dd>
                </div>
                <div>
                  <dt className="lbl">Who it is for</dt>
                  <dd>{program.who}</dd>
                </div>
                <div>
                  <dt className="lbl">How the group works</dt>
                  <dd>{program.format}</dd>
                </div>
                <div>
                  <dt className="lbl">Explore link</dt>
                  <dd className="break-all">
                    <a href={program.exploreUrl} target="_blank" rel="noopener">
                      {program.exploreUrl}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </dd>
                </div>
                <div>
                  <dt className="lbl">Program overview PDF</dt>
                  <dd className="break-all">{pdf ? (pdf.isLink ? "Linked file" : pdf.name) : "None yet. The download button is left off the page."}</dd>
                </div>
              </dl>
            )}
          </section>

          {/* SECTION: guest requests */}
          <section className="card" aria-labelledby="g-h">
            <h2 className="h2" id="g-h">
              Guest requests
            </h2>
            <p className="help">Each request is saved to your guest list and emailed to you, so you can RSVP the guest for the meeting.</p>
            <fieldset className="ms-fieldset" style={{ marginTop: 14 }} aria-describedby={errors.sendTo ? "m-send-error" : undefined}>
              <legend className="lbl">Send requests to</legend>
              {props.recipients.map((person) => (
                <label className="ms-check" key={person.memberId}>
                  <input
                    type="checkbox"
                    checked={doc.sendTo.includes(person.memberId)}
                    onChange={(event) =>
                      set("sendTo", event.target.checked ? [...doc.sendTo, person.memberId] : doc.sendTo.filter((memberId) => memberId !== person.memberId))
                    }
                  />{" "}
                  <span>
                    <span className="ms-check-name">{person.name}</span> · {RECIPIENT_ROLE[person.role]}
                  </span>
                </label>
              ))}
              {props.recipients.length === 0 ? <p className="help">The chair has not signed in yet. You can publish this page once they have.</p> : null}
            </fieldset>
            {errorLine("sendTo", "m-send-error")}
            {goesToLine(props.recipients, doc.sendTo) ? (
              <p className="help" aria-live="polite">
                {goesToLine(props.recipients, doc.sendTo)}
              </p>
            ) : null}
            <p className="help">
              Everyone checked gets the email and can RSVP the guest. Add or remove people in{" "}
              {props.canOpenTeam ? <Link href={`/dashboard/${props.slug}/team`}>Team &amp; access</Link> : "Team & access"}.
            </p>
            <fieldset className="ms-fieldset" style={{ marginTop: 16 }}>
              <legend className="lbl">Ask guests for</legend>
              <div className="ms-ask">
                {askList(program.guestForm.firm).map((item) => {
                  const always = item.id === "name" || item.id === "email";
                  return (
                    <label className="ms-check ms-check-small" key={item.id}>
                      <input
                        type="checkbox"
                        checked={always ? true : doc.ask[item.id as AskField]}
                        disabled={always}
                        onChange={(event) => set("ask", { ...doc.ask, [item.id]: event.target.checked })}
                      />{" "}
                      {item.label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
            {doc.ask.revenue && !program.askRevenue ? (
              <p className="help">Annual revenue is not asked on {program.hasProgram ? `${program.short} pages` : "custom events"}, so it is left off this one.</p>
            ) : null}
            {doc.ask.profession ? (
              <p className="help">Profession offers the professions on your Trusted Advisors page, and Other.</p>
            ) : null}
          </section>

          {/* SECTION: page address */}
          <section className="card" aria-labelledby="u-h">
            <h2 className="h2" id="u-h">
              Page address
            </h2>
            <label className="lbl" htmlFor="u-slug" style={{ marginTop: 12 }}>
              {props.address}/meetings/
            </label>
            <input
              id="u-slug"
              className="field"
              type="text"
              placeholder="short-page-name"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              value={doc.slug}
              onChange={(event) => {
                const slug = event.target.value.toLowerCase();
                setDoc((current) => ({ ...current, slug, slugTyped: true }));
              }}
              {...invalid("slug", "u-slug-error")}
              aria-describedby={errors.slug ? "u-slug-error" : addressWarningId({ id: "u-slug-warning", slug: doc.slug, marked: false })}
            />
            {errorLine("slug", "u-slug-error")}
            <AddressNotes
              id="u-slug-warning"
              slug={doc.slug}
              liveSlug={status === "published" ? liveSlug : ""}
              address={props.address}
              folder="meetings"
              marked={Boolean(errors.slug)}
            />
          </section>

          <ProgramPdfs slug={props.slug} rows={props.pdfs} />
        </div>
      </div>
    </div>
  );
}

/**
 * Program PDFs: one overview per program, used by the download button on
 * group meeting pages. "Replace a PDF" gives this site its own for one program.
 */
export function ProgramPdfs({ slug, rows }: { slug: string; rows: PdfRow[] }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const titleId = useId();
  const [programId, setProgramId] = useState(rows[0]?.programId ?? "");
  const [state, action, pending] = useActionState(async (previous: MeetingState, formData: FormData) => {
    const result = await replaceProgramPdfAction(slug, previous, formData);
    if (result.ok) {
      form.current?.reset();
      dialog.current?.close();
      router.refresh();
    }
    return result;
  }, { ok: true });
  const [restoring, startRestore] = useTransition();
  const [restored, setRestored] = useState<MeetingState>({ ok: true });
  const chosen = rows.find((row) => row.programId === programId);
  const message = restored.message ?? (state.ok ? state.message : undefined);

  return (
    <section className="card" aria-labelledby="p-h">
      <h2 className="h2" id="p-h">
        Program PDFs
      </h2>
      <p className="help">One overview per program, used by the download button on group meeting pages.</p>
      <div className="t-scroll">
        <table className="t ms-pdfs">
          <thead>
            <tr>
              <th scope="col" style={{ width: "40%" }}>
                Program
              </th>
              <th scope="col" style={{ width: "42%" }}>
                File
              </th>
              <th scope="col" style={{ width: "18%", textAlign: "right" }}>
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.programId}>
                <th scope="row">
                  <div className="row-title">{row.programName}</div>
                </th>
                <td>
                  <div className="ms-pdf-file">
                    {row.file ? (
                      <a href={row.file.href} target="_blank" rel="noopener">
                        {row.file.isLink ? "Linked file" : row.file.name}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : (
                      "None yet"
                    )}
                    {row.file?.own ? <span className="ms-pdf-own"> · Yours</span> : null}
                  </div>
                </td>
                <td>
                  <div className="ms-pdf-status">
                    <span className={row.file ? "pill pill-ok" : "pill pill-warn"}>{row.file ? "Ready" : "Missing"}</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="btn" style={{ marginTop: 14 }} onClick={() => dialog.current?.showModal()}>
        Replace a PDF
      </button>
      <p role="status" className={message ? "help" : "sr-only"}>
        {message ?? ""}
      </p>

      <dialog ref={dialog} className="sheet" aria-labelledby={titleId}>
        <form ref={form} className="sheet-body" action={action}>
          <h2 className="h2" id={titleId}>
            Replace a PDF
          </h2>
          <p className="help">Use your own overview for one program. It replaces the standard file on your site only.</p>
          <div className="form-grid" style={{ marginTop: 18 }}>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-program`}>
                Program
              </label>
              <select id={`${titleId}-program`} name="programId" className="field" value={programId} onChange={(event) => setProgramId(event.target.value)}>
                {rows.map((row) => (
                  <option key={row.programId} value={row.programId}>
                    {row.programName}
                  </option>
                ))}
              </select>
            </div>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-file`}>
                PDF file
              </label>
              <input id={`${titleId}-file`} name="file" type="file" accept="application/pdf" className="ms-file" />
              <p className="help">A PDF of 10 MB or less.</p>
            </div>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-link`}>
                Or a link to the PDF
              </label>
              <input id={`${titleId}-link`} name="link" type="url" className="field" placeholder="https://" />
              <p className="help">For a file that already lives somewhere else, such as Google Drive.</p>
            </div>
          </div>
          <p role="alert" className={state.message && !state.ok ? "form-error" : "sr-only"}>
            {state.message && !state.ok ? state.message : ""}
          </p>
          <div className="sheet-actions">
            {chosen?.file?.own ? (
              <button
                type="button"
                className="btn"
                disabled={restoring || pending}
                onClick={() =>
                  startRestore(async () => {
                    const result = await restoreProgramPdfAction(slug, programId);
                    setRestored(result);
                    if (result.ok) {
                      dialog.current?.close();
                      router.refresh();
                    }
                  })
                }
              >
                Use the standard file again
              </button>
            ) : null}
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Saving" : "Save"}
            </button>
          </div>
        </form>
      </dialog>
    </section>
  );
}
