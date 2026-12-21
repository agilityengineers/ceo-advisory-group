"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AddressNotes, addressWarningId } from "@/features/addresses/AddressNotes";
import { Cross, Eye, Plus, Sheet, Upload } from "@/features/speakers/parts";
import { formatClock } from "@/features/time/zones";
import {
  inviteCoHostAction,
  leaveEventAction,
  publishEventAction,
  removeCoHostAction,
  saveEventAction,
  uploadEventPictureAction,
  type EventState,
} from "./actions";
import {
  ATTEND_LABEL,
  ATTENDS,
  dayCount,
  LEVEL_LABEL,
  MAX_PARTNERS,
  MAX_RECAP_PHOTOS,
  MAX_SESSIONS,
  newItemId,
  PARTNER_LEVELS,
  PARTNER_ROLE_LABEL,
  PARTNER_ROLES,
  SECTIONS,
  suggestSlug,
  type Attend,
  type EventDoc,
  type Partner,
  type PartnerLevel,
  type PartnerRole,
  type SectionId,
  type Session,
  type SessionSpeaker,
} from "./rules";
import type { AssistantChoice, ChairChoice, CoHostRow, GroupChoice, SignupCounts, SpeakerChoice } from "./store";
import "./event-setup.css";

type Props = {
  /** The host site's dashboard name. */
  slug: string;
  /** The site's address, shown before the page name. */
  address: string;
  /** The site's address with its scheme, for a link to the published page. */
  siteOrigin: string;
  /** Where this screen lives: the site's dashboard, or the co-host's own frame. */
  base: string;
  /** "member": the site's own people. "cohost": a chair from another group. */
  mode: "member" | "cohost";
  /** May invite and remove co-hosts. */
  isChair: boolean;
  id: string | null;
  status: "draft" | "published";
  liveSlug: string;
  hasChanges: boolean;
  doc: EventDoc;
  chairs: ChairChoice[];
  /** The site's assistants who can use Guests & leads. Empty for a co-host, who never sees the site's team. */
  assistants: AssistantChoice[];
  groups: GroupChoice[];
  speakers: SpeakerChoice[];
  coHosts: CoHostRow[];
  /** The co-host's own row, for a co-host. */
  ownHostId: string | null;
  counts: SignupCounts;
  partnersOn: boolean;
  /** "Eastern Time": the zone the times are written in. */
  timeZoneLabel: string;
};

const ROLE: Record<ChairChoice["role"], string> = { chair: "Chair", co_chair: "Co-chair" };

/** The speaker select's value for a session's speaker. */
function speakerValue(speaker: SessionSpeaker): string {
  switch (speaker.kind) {
    case "chair":
      return `chair:${speaker.memberId}`;
    case "page":
      return `page:${speaker.speakerId}`;
    case "partner":
      return `partner:${speaker.partnerId}`;
    default:
      return speaker.kind;
  }
}

/**
 * Dashboard, new or edited event. Design file: EventSetup.dc.html.
 *
 * Nothing here reaches visitors until "Publish event". "Save draft" keeps
 * the work; "Preview page" saves it and shows it as visitors would see it.
 * Co-hosts and pictures are kept as they are changed.
 */
export function EventScreen(props: Props) {
  const router = useRouter();
  const [doc, setDoc] = useState<EventDoc>(props.doc);
  const [saved, setSaved] = useState<EventDoc>(props.doc);
  const [id, setId] = useState<string | null>(props.id);
  const [status, setStatus] = useState(props.status);
  const [liveSlug, setLiveSlug] = useState(props.liveSlug);
  const [unpublished, setUnpublished] = useState(props.hasChanges);
  const [state, setState] = useState<EventState>({ ok: true });
  const [busy, startBusy] = useTransition();
  const [working, setWorking] = useState<"save" | "preview" | "publish" | null>(null);
  const [editingSession, setEditingSession] = useState<Session | null>(null);
  const [editingPartner, setEditingPartner] = useState<Partner | null>(null);
  const [invite, setInvite] = useState("");
  const [hostNote, setHostNote] = useState<EventState>({ ok: true });
  const [recapNote, setRecapNote] = useState<EventState>({ ok: true });
  const recapInput = useRef<HTMLInputElement>(null);

  const dirty = JSON.stringify(doc) !== JSON.stringify(saved);
  const errors = state.errors ?? {};
  const days = dayCount(doc);
  const previewHref = (eventId: string) => `/preview/${props.slug}/events/${eventId}`;
  const editHref = (eventId: string) => `${props.base}/${eventId}`;

  // Nothing typed here is kept until it is saved, so leaving with changes asks first.
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  /** Until the chair types a page name, it follows the event's name and the month and year it starts. */
  const named = (next: EventDoc): EventDoc => (next.slugTyped ? next : { ...next, slug: suggestSlug(next.name, /^\d{4}-\d{2}-\d{2}$/.test(next.startDate) ? next.startDate : "") });
  const set = <K extends keyof EventDoc>(name: K, value: EventDoc[K]) => setDoc((current) => named({ ...current, [name]: value }));
  const chairName = useMemo(() => new Map(props.chairs.map((chair) => [chair.memberId, chair.name])), [props.chairs]);
  const pageName = useMemo(() => new Map(props.speakers.map((speaker) => [speaker.id, speaker.name])), [props.speakers]);

  function run(kind: "save" | "preview" | "publish") {
    setWorking(kind);
    startBusy(async () => {
      const sending = doc;
      const result = kind === "publish" ? await publishEventAction(props.slug, id, sending) : await saveEventAction(props.slug, id, sending);
      setWorking(null);
      setState(result);
      if (result.id) {
        // Saved, even when it could not be published yet.
        setSaved(sending);
        if (id === null) {
          setId(result.id);
          window.history.replaceState(null, "", editHref(result.id));
        }
        if (status === "published" && kind !== "publish") setUnpublished(true);
      }
      if (!result.ok) return;
      if (kind === "publish" && result.publishedSlug) {
        // Once published, the page name is the chair's: it no longer follows the name or the date.
        const chosen = { ...sending, slugTyped: true };
        setSaved(chosen);
        setDoc((current) => (current === sending ? chosen : { ...current, slugTyped: true }));
        setStatus("published");
        setLiveSlug(result.publishedSlug);
        setUnpublished(false);
      }
      if (kind === "preview" && result.id) router.push(previewHref(result.id));
    });
  }

  function preview() {
    if (!dirty && id) router.push(previewHref(id));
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

  function speakerLabel(speaker: SessionSpeaker): string {
    switch (speaker.kind) {
      case "none":
        return "No speaker";
      case "hosts":
        return "Hosts";
      case "chair":
        return chairName.get(speaker.memberId) ?? "A chair";
      case "page":
        return pageName.get(speaker.speakerId) ?? speaker.name;
      case "partner": {
        const partner = doc.partners.find((candidate) => candidate.id === speaker.partnerId);
        return speaker.name || partner?.name || "A partner";
      }
      case "name":
        return speaker.name;
    }
  }

  async function uploadRecapPhoto(file: File | undefined) {
    if (!file) return;
    const data = new FormData();
    data.set("kind", "photo");
    data.set("file", file);
    setRecapNote({ ok: true, message: "Uploading." });
    const result = await uploadEventPictureAction(props.slug, id, data);
    if (!result.ok || !result.photo) {
      setRecapNote({ ok: false, message: result.message ?? "That photo could not be uploaded. Try again." });
      return;
    }
    const photo = result.photo;
    setDoc((current) => ({ ...current, recapPhotos: [...current.recapPhotos, photo].slice(0, MAX_RECAP_PHOTOS) }));
    setRecapNote({ ok: true, message: "Photo added. Save to keep it on the page." });
  }

  function hostAction(work: () => Promise<EventState>, after?: (result: EventState) => void) {
    startBusy(async () => {
      const result = await work();
      setHostNote(result);
      if (result.ok) {
        after?.(result);
        router.refresh();
      }
    });
  }

  const liveUrl = `${props.siteOrigin}/events/${liveSlug}`;
  const allGroupsTicked = doc.audience.allGroups;
  const signupsHref = id ? `${editHref(id)}/sign-ups` : null;
  const waiting = props.counts.requested;

  return (
    <div className="es" data-dirty={dirty ? "true" : "false"} data-status={status}>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.mode === "member" ? <Link href={props.base}>Events</Link> : "Co-hosting"}</div>
          <h1 className="page-title">{props.id === null ? "New event" : "Edit event"}</h1>
        </div>
        <div className="es-head-actions">
          <button type="button" className="btn" disabled={busy} onClick={preview}>
            <Eye /> {working === "preview" ? "Opening the preview" : "Preview page"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => run("save")}>
            {working === "save" ? "Saving" : "Save draft"}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run("publish")}>
            {working === "publish" ? "Publishing" : "Publish event"}
          </button>
        </div>
      </header>

      <p className="page-lead es-state" data-testid="event-state">
        {status === "published" ? (
          <>
            <span className="pill pill-ok">Published</span>{" "}
            <a href={liveUrl} target="_blank" rel="noopener">
              {props.address}/events/{liveSlug}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {unpublished || dirty ? " You have changes visitors cannot see yet. Publish the event to show them." : ""}
          </>
        ) : (
          <>
            <span className="pill pill-warn">Draft</span> Visitors cannot see this event until you publish it.
          </>
        )}
        {signupsHref ? (
          <>
            {" · "}
            <Link href={signupsHref} className="es-signups-link">
              Sign-ups: {props.counts.confirmed} confirmed{waiting > 0 ? `, ${waiting} waiting for approval` : ""}
            </Link>
          </>
        ) : null}
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      <div className="cols">
        <div className="col col-main">
          {/* SECTION: 1. event details */}
          <section className="card" aria-labelledby="b-h">
            <h2 className="h2" id="b-h">
              1. Event details
            </h2>
            <p className="help">An event can run for one day or several.</p>
            <div className="es-details">
              <div style={{ flex: "1 1 100%" }}>
                <label className="lbl" htmlFor="ev-name">
                  Event name
                </label>
                <input
                  id="ev-name"
                  className="field"
                  type="text"
                  maxLength={200}
                  value={doc.name}
                  onChange={(event) => set("name", event.target.value)}
                  {...invalid("name", "ev-name-error")}
                />
                {errorLine("name", "ev-name-error")}
              </div>
              <div style={{ flex: "1 1 100%" }}>
                <label className="lbl" htmlFor="ev-desc">
                  Short description
                </label>
                <textarea id="ev-desc" className="field" rows={2} maxLength={600} value={doc.description} onChange={(event) => set("description", event.target.value)} {...invalid("description", "ev-desc-error")} />
                {errorLine("description", "ev-desc-error")}
              </div>
              <div style={{ flex: "1 1 170px" }}>
                <label className="lbl" htmlFor="ev-start">
                  Start date
                </label>
                <input id="ev-start" className="field" type="date" value={doc.startDate} onChange={(event) => set("startDate", event.target.value)} {...invalid("startDate", "ev-start-error")} />
                {errorLine("startDate", "ev-start-error")}
              </div>
              <div style={{ flex: "1 1 170px" }}>
                <label className="lbl" htmlFor="ev-end">
                  End date
                </label>
                <input id="ev-end" className="field" type="date" min={doc.startDate || undefined} value={doc.endDate} onChange={(event) => set("endDate", event.target.value)} {...invalid("endDate", "ev-end-error")} />
                {errorLine("endDate", "ev-end-error")}
              </div>
              <div style={{ flex: "1 1 130px" }}>
                <label className="lbl" htmlFor="ev-t1">
                  Start time
                </label>
                <input id="ev-t1" className="field" type="time" value={doc.startTime} onChange={(event) => set("startTime", event.target.value)} {...invalid("startTime", "ev-t1-error")} />
                {errorLine("startTime", "ev-t1-error")}
              </div>
              <div style={{ flex: "1 1 130px" }}>
                <label className="lbl" htmlFor="ev-t2">
                  End time
                </label>
                <input id="ev-t2" className="field" type="time" value={doc.endTime} onChange={(event) => set("endTime", event.target.value)} {...invalid("endTime", "ev-t2-error")} />
                {errorLine("endTime", "ev-t2-error")}
              </div>
              <div style={{ flex: "1 1 180px" }}>
                <label className="lbl" htmlFor="ev-how">
                  How people attend
                </label>
                <select id="ev-how" className="field" value={doc.attend} onChange={(event) => set("attend", event.target.value as Attend)}>
                  {ATTENDS.map((attend) => (
                    <option key={attend} value={attend}>
                      {ATTEND_LABEL[attend]}
                    </option>
                  ))}
                </select>
              </div>
              <div style={{ flex: "2 1 300px" }}>
                <label className="lbl" htmlFor="ev-where">
                  Venue address or Zoom link
                </label>
                <input id="ev-where" className="field" type="text" maxLength={300} value={doc.where} onChange={(event) => set("where", event.target.value)} {...invalid("where", "ev-where-error")} />
                {errorLine("where", "ev-where-error")}
              </div>
            </div>
            <p className="help" style={{ marginTop: 12 }}>
              For a one-day event, leave the end date empty. Times are in {props.timeZoneLabel}. The event page always shows the venue or Zoom link.
            </p>
          </section>

          {/* SECTION: 2. who it is for */}
          <section className="card" aria-labelledby="w-h">
            <h2 className="h2" id="w-h">
              2. Who it is for
            </h2>
            <p className="help">Choose every audience this event is open to. The page shows these under &quot;Open to&quot;.</p>
            <div className="es-audience">
              <fieldset className="es-fieldset">
                <legend className="lbl">My groups</legend>
                <label className="es-check">
                  <input type="checkbox" checked={allGroupsTicked} onChange={(event) => set("audience", { ...doc.audience, allGroups: event.target.checked })} />{" "}
                  <span>
                    <span className="es-check-name">All my groups</span>
                  </span>
                </label>
                {props.groups.map((group) => {
                  const ticked = allGroupsTicked || doc.audience.groupIds.includes(group.id);
                  return (
                    <label className="es-check" key={group.id}>
                      <input
                        type="checkbox"
                        checked={ticked}
                        onChange={(event) => {
                          const others = allGroupsTicked ? props.groups.map((candidate) => candidate.id) : doc.audience.groupIds;
                          const groupIds = event.target.checked ? [...new Set([...others, group.id])] : others.filter((candidate) => candidate !== group.id);
                          set("audience", { ...doc.audience, allGroups: false, groupIds });
                        }}
                      />{" "}
                      <span>
                        <span className="es-check-name">{group.name}</span>
                        {group.type ? <span className="es-check-note"> · {group.type}</span> : null}
                        {group.internalName && group.internalName !== group.name ? <span className="es-check-note"> · {group.internalName}</span> : null}
                      </span>
                    </label>
                  );
                })}
                {props.groups.length === 0 ? (
                  <p className="help">
                    {props.mode === "member" ? "Your groups appear here once they are listed on your chair page." : "The site's groups appear here once its chairs list them."}
                  </p>
                ) : null}
              </fieldset>
              <fieldset className="es-fieldset">
                <legend className="lbl">Beyond my groups</legend>
                <label className="es-check">
                  <input type="checkbox" checked={doc.audience.otherChairs} onChange={(event) => set("audience", { ...doc.audience, otherChairs: event.target.checked })} />{" "}
                  <span>
                    <span className="es-check-name">Other chairs&apos; groups</span> <span className="es-check-note">· members of the co-hosting chairs</span>
                  </span>
                </label>
                <label className="es-check">
                  <input type="checkbox" checked={doc.audience.guests} onChange={(event) => set("audience", { ...doc.audience, guests: event.target.checked })} />{" "}
                  <span>
                    <span className="es-check-name">Guests and prospects</span> <span className="es-check-note">· people who are not members yet</span>
                  </span>
                </label>
                {props.partnersOn ? (
                  <label className="es-check">
                    <input type="checkbox" checked={doc.audience.partnerInvitees} onChange={(event) => set("audience", { ...doc.audience, partnerInvitees: event.target.checked })} />{" "}
                    <span>
                      <span className="es-check-name">Partner invitees</span> <span className="es-check-note">· people a partner invites</span>
                    </span>
                  </label>
                ) : null}
              </fieldset>
            </div>
          </section>

          {/* SECTION: 3. sessions and speakers */}
          <section className="card" aria-labelledby="se-h">
            <h2 className="h2" id="se-h">
              3. Sessions and speakers
            </h2>
            <p className="help">Add as many sessions as you need, across one or more days. A speaker who has a page under Speakers gets a Meet the speaker link.</p>
            {doc.sessions.length > 0 ? (
              <div className="t-scroll">
                <table className="t es-table" style={{ minWidth: 680 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "34%" }}>
                        Session
                      </th>
                      <th scope="col" style={{ width: "16%" }}>
                        Day
                      </th>
                      <th scope="col" style={{ width: "16%" }}>
                        Time
                      </th>
                      <th scope="col" style={{ width: "26%" }}>
                        Speaker
                      </th>
                      <th scope="col" style={{ width: "8%", textAlign: "right" }}>
                        Remove
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.sessions.map((session) => (
                      <tr key={session.id}>
                        <th scope="row">
                          <button type="button" className="es-row-title" aria-label={`Edit ${session.title}`} onClick={() => setEditingSession(session)}>
                            {session.title}
                          </button>
                        </th>
                        <td>
                          <select
                            aria-label={`Day for ${session.title}`}
                            className="es-cell-select"
                            value={Math.min(session.day, days)}
                            onChange={(event) => set("sessions", doc.sessions.map((row) => (row.id === session.id ? { ...row, day: Number(event.target.value) } : row)))}
                          >
                            {Array.from({ length: days }, (_, index) => (
                              <option key={index + 1} value={index + 1}>
                                Day {index + 1}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div className="cell-text">{formatClock(session.time) || "No time set"}</div>
                        </td>
                        <td>
                          <div className="cell-text">{speakerLabel(session.speaker)}</div>
                        </td>
                        <td>
                          <div className="es-actions">
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Remove ${session.title}`}
                              onClick={() => set("sessions", doc.sessions.filter((row) => row.id !== session.id))}
                            >
                              <Cross />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="note">No sessions yet.</div>
            )}
            {errorLine("sessions", "ev-sessions-error")}
            <button
              type="button"
              className="btn"
              style={{ marginTop: 14 }}
              disabled={doc.sessions.length >= MAX_SESSIONS}
              onClick={() => setEditingSession({ id: newItemId(), title: "", day: 1, time: "", about: "", speaker: { kind: "none" } })}
            >
              <Plus /> Add a session
            </button>
          </section>

          {/* SECTION: 4. partners, only while the super admin has them on for the site */}
          {props.partnersOn ? (
            <section className="card" aria-labelledby="pa-h">
              <div className="es-card-head">
                <h2 className="h2" id="pa-h">
                  4. Partners
                </h2>
                <span className="pill pill-ok">Turned on for your site</span>
              </div>
              <p className="help">
                Partners appear on the event page with their logo, a short description and a link. A partner can also speak or co-host. Your super admin decides whether this feature is available.
              </p>
              {doc.partners.length > 0 ? (
                <div className="t-scroll">
                  <table className="t es-table" style={{ minWidth: 620 }}>
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: "42%" }}>
                          Partner
                        </th>
                        <th scope="col" style={{ width: "25%" }}>
                          Level
                        </th>
                        <th scope="col" style={{ width: "25%" }}>
                          Role
                        </th>
                        <th scope="col" style={{ width: "8%", textAlign: "right" }}>
                          Remove
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {doc.partners.map((partner, index) => (
                        <tr key={partner.id}>
                          <th scope="row">
                            <div>
                              <button type="button" className="es-row-title" aria-label={`Edit ${partner.name}`} onClick={() => setEditingPartner(partner)}>
                                {partner.name}
                              </button>
                              <div className="es-partner-site">{partner.website || "No website yet"}</div>
                              {errors[`partners.${index}.website`] ? <p className="form-error">{errors[`partners.${index}.website`]}</p> : null}
                            </div>
                          </th>
                          <td>
                            <select
                              aria-label={`Level for ${partner.name}`}
                              className="es-cell-select"
                              value={partner.level}
                              onChange={(event) => set("partners", doc.partners.map((row) => (row.id === partner.id ? { ...row, level: event.target.value as PartnerLevel } : row)))}
                            >
                              {PARTNER_LEVELS.map((level) => (
                                <option key={level} value={level}>
                                  {LEVEL_LABEL[level]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <select
                              aria-label={`Role for ${partner.name}`}
                              className="es-cell-select"
                              value={partner.role}
                              onChange={(event) => set("partners", doc.partners.map((row) => (row.id === partner.id ? { ...row, role: event.target.value as PartnerRole } : row)))}
                            >
                              {PARTNER_ROLES.map((role) => (
                                <option key={role} value={role}>
                                  {PARTNER_ROLE_LABEL[role]}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <div className="es-actions">
                              <button
                                type="button"
                                className="iconbtn"
                                aria-label={`Remove ${partner.name}`}
                                onClick={() =>
                                  setDoc((current) => ({
                                    ...current,
                                    partners: current.partners.filter((row) => row.id !== partner.id),
                                    // A session that partner spoke at keeps its time, without the partner.
                                    sessions: current.sessions.map((session) =>
                                      session.speaker.kind === "partner" && session.speaker.partnerId === partner.id ? { ...session, speaker: { kind: "none" } } : session,
                                    ),
                                  }))
                                }
                              >
                                <Cross />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="note">No partners yet.</div>
              )}
              <button
                type="button"
                className="btn"
                style={{ marginTop: 14 }}
                disabled={doc.partners.length >= MAX_PARTNERS}
                onClick={() => setEditingPartner({ id: newItemId(), name: "", website: "", logo: null, about: "", level: "supporting", role: "sponsor" })}
              >
                <Plus /> Add a partner
              </button>
            </section>
          ) : null}

          {/* SECTION: after the event. Not drawn: the recap and photos "Recap and photos" shows. */}
          <section className="card" aria-labelledby="ra-h">
            <h2 className="h2" id="ra-h">
              After the event
            </h2>
            <p className="help">Shown on the page once the event has ended, in place of the sign-up form, while Recap and photos is on.</p>
            <div className="es-recap">
              <div>
                <label className="lbl" htmlFor="ev-recap">
                  Recap
                </label>
                <textarea
                  id="ev-recap"
                  className="field"
                  rows={4}
                  maxLength={3000}
                  placeholder="Who came, what was covered and the main takeaways"
                  value={doc.recap}
                  onChange={(event) => set("recap", event.target.value)}
                />
              </div>
              <div>
                <div className="lbl">Photos</div>
                {doc.recapPhotos.length > 0 ? (
                  <ul className="es-photos">
                    {doc.recapPhotos.map((photo, index) => (
                      <li key={photo.fileId}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={photo.url} alt={`Event photo ${index + 1}`} />
                        <button
                          type="button"
                          className="iconbtn"
                          aria-label={`Remove event photo ${index + 1}`}
                          onClick={() => set("recapPhotos", doc.recapPhotos.filter((candidate) => candidate.fileId !== photo.fileId))}
                        >
                          <Cross />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <button type="button" className="btn" disabled={doc.recapPhotos.length >= MAX_RECAP_PHOTOS} onClick={() => recapInput.current?.click()}>
                  <Upload /> Upload a photo
                </button>
                <input
                  ref={recapInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Choose an event photo"
                  onChange={(event) => {
                    void uploadRecapPhoto(event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <p role="status" className={recapNote.message ? (recapNote.ok ? "help" : "form-error") : "sr-only"}>
                  {recapNote.message ?? ""}
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="col es-side">
          {/* SECTION: hosts */}
          <section className="card" aria-labelledby="ho-h">
            <h2 className="h2" id="ho-h">
              Hosts
            </h2>
            <p className="help">Everyone checked appears under &quot;Hosted by&quot;, gets sign-up emails and can manage this event.</p>
            <div className="es-hosts">
              {props.chairs.map((chair) => (
                <label className="es-check" key={chair.memberId}>
                  <input
                    type="checkbox"
                    checked={doc.hostMemberIds.includes(chair.memberId)}
                    onChange={(event) =>
                      set("hostMemberIds", event.target.checked ? [...doc.hostMemberIds, chair.memberId] : doc.hostMemberIds.filter((memberId) => memberId !== chair.memberId))
                    }
                  />{" "}
                  <span>
                    <span className="es-check-name">{chair.name}</span> <span className="es-check-note">· {ROLE[chair.role]}</span>
                  </span>
                </label>
              ))}
              {props.coHosts.map((host) => {
                const own = host.id === props.ownHostId;
                return (
                  <label className="es-check" key={host.id}>
                    <input
                      type="checkbox"
                      checked
                      disabled={busy || !props.isChair}
                      onChange={() => {
                        const warning =
                          host.status === "accepted" ? `Remove ${host.name} as a co-host? They can no longer open this event.` : `Withdraw the invitation to ${host.email}?`;
                        if (window.confirm(warning)) hostAction(() => removeCoHostAction(props.slug, id ?? "", host.id));
                      }}
                    />{" "}
                    <span>
                      <span className="es-check-name">{host.name}</span>{" "}
                      <span className="es-check-note">
                        · {own ? "You, chair of another group" : host.status === "accepted" ? "Chair of another group" : "Chair of another group, invite sent"}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
            {props.assistants.length > 0 ? (
              <fieldset className="es-also" aria-describedby="ho-also-help">
                <legend className="lbl">Also send sign-ups to</legend>
                <div className="es-hosts">
                  {props.assistants.map((person) => (
                    <label className="es-check" key={person.memberId}>
                      <input
                        type="checkbox"
                        checked={doc.alsoSendTo.includes(person.memberId)}
                        onChange={(event) =>
                          set("alsoSendTo", event.target.checked ? [...doc.alsoSendTo, person.memberId] : doc.alsoSendTo.filter((memberId) => memberId !== person.memberId))
                        }
                      />{" "}
                      <span>
                        <span className="es-check-name">{person.name}</span> <span className="es-check-note">· Assistant</span>
                      </span>
                    </label>
                  ))}
                </div>
                <p className="help" id="ho-also-help">
                  They get each sign-up email too. Assistants are not shown on the event page.
                </p>
              </fieldset>
            ) : null}
            {errorLine("hosts", "ho-error")}
            {props.isChair && id ? (
              <>
                <label className="lbl" htmlFor="ho-add" style={{ marginTop: 10 }}>
                  Invite another chair to co-host
                </label>
                <form
                  className="es-invite"
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault();
                    hostAction(() => inviteCoHostAction(props.slug, id, invite), () => setInvite(""));
                  }}
                >
                  <input
                    id="ho-add"
                    className="field"
                    type="email"
                    placeholder="chair@email.com"
                    autoComplete="off"
                    value={invite}
                    onChange={(event) => setInvite(event.target.value)}
                    aria-invalid={hostNote.errors?.invite ? true : undefined}
                    aria-describedby={hostNote.errors?.invite ? "ho-add-error" : undefined}
                  />
                  <button type="submit" className="btn" disabled={busy || !invite.trim()}>
                    Send invite
                  </button>
                </form>
                {hostNote.errors?.invite ? (
                  <p className="form-error" id="ho-add-error">
                    {hostNote.errors.invite}
                  </p>
                ) : null}
                <p className="help">They see this event only: its page and its sign-ups.</p>
              </>
            ) : props.isChair ? (
              <p className="help">Save the event first, then invite another chair to co-host it.</p>
            ) : props.mode === "member" ? (
              <p className="help">Only the chair or co-chair can invite another chair to co-host.</p>
            ) : null}
            {props.mode === "cohost" && props.ownHostId && id ? (
              <button
                type="button"
                className="btn"
                style={{ marginTop: 12 }}
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Leave this event? You will no longer be able to open it.")) {
                    hostAction(() => leaveEventAction(props.slug, id), () => router.push("/co-host"));
                  }
                }}
              >
                Leave this event
              </button>
            ) : null}
            <p role={hostNote.message && !hostNote.ok ? "alert" : "status"} className={hostNote.message ? (hostNote.ok ? "help" : "form-error") : "sr-only"}>
              {hostNote.message ?? ""}
            </p>
          </section>

          {/* SECTION: sign-up */}
          <section className="card" aria-labelledby="su-h">
            <h2 className="h2" id="su-h">
              Sign-up
            </h2>
            <fieldset className="es-fieldset es-modes">
              <legend className="lbl">How people sign up</legend>
              <label className="es-mode">
                <input type="radio" name="signup" checked={doc.signup.mode === "instant"} onChange={() => set("signup", { ...doc.signup, mode: "instant" })} />{" "}
                <span>
                  <span className="es-mode-name">Instant confirmation</span>
                  <span className="es-mode-note">People register and get a confirmation email right away.</span>
                </span>
              </label>
              <label className="es-mode">
                <input type="radio" name="signup" checked={doc.signup.mode === "request"} onChange={() => set("signup", { ...doc.signup, mode: "request" })} />{" "}
                <span>
                  <span className="es-mode-name">Request, host approves</span>
                  <span className="es-mode-note">Each request goes to the hosts, who confirm the seat.</span>
                </span>
              </label>
            </fieldset>
            <div className="es-switch-row">
              <div className="es-min">
                <div className="es-switch-name">Limit seats</div>
                <div className="es-switch-note">Stop sign-ups when the event is full</div>
              </div>
              <button type="button" role="switch" className="sw" aria-checked={doc.signup.limitSeats} aria-label="Limit seats" onClick={() => set("signup", { ...doc.signup, limitSeats: !doc.signup.limitSeats })}>
                <span className="sw-track">
                  <span className="sw-knob" />
                </span>
              </button>
            </div>
            {doc.signup.limitSeats ? (
              <div className="es-seats">
                <label className="lbl" htmlFor="su-seats">
                  Number of seats
                </label>
                <input
                  id="su-seats"
                  className="field"
                  type="number"
                  min={1}
                  max={5000}
                  step={1}
                  inputMode="numeric"
                  value={doc.signup.seats ?? ""}
                  onChange={(event) => {
                    const typed = event.target.value.trim();
                    set("signup", { ...doc.signup, seats: typed === "" || Number.isNaN(Number(typed)) ? null : Number(typed) });
                  }}
                  {...invalid("signup.seats", "su-seats-error")}
                />
                {errorLine("signup.seats", "su-seats-error")}
                <div className="es-switch-row" style={{ marginTop: 12 }}>
                  <div className="es-min">
                    <div className="es-switch-name">Waitlist</div>
                    <div className="es-switch-note">Let people join a list when seats run out</div>
                  </div>
                  <button type="button" role="switch" className="sw" aria-checked={doc.signup.waitlist} aria-label="Waitlist" onClick={() => set("signup", { ...doc.signup, waitlist: !doc.signup.waitlist })}>
                    <span className="sw-track">
                      <span className="sw-knob" />
                    </span>
                  </button>
                </div>
              </div>
            ) : null}
            <p className="help" style={{ marginTop: 12 }}>
              Events are free. Paid tickets are not part of this version.
            </p>
          </section>

          {/* SECTION: page sections */}
          <section className="card" aria-labelledby="ps-h">
            <h2 className="h2" id="ps-h">
              Page sections
            </h2>
            <div className="es-sections">
              {SECTIONS.filter((section) => section.id !== "partners" || props.partnersOn).map((section) => (
                <div className="es-section" key={section.id}>
                  <div className="es-section-text">
                    <div className="es-section-name">{section.name}</div>
                    <div className="es-section-desc">{section.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    className="sw"
                    aria-checked={doc.sections[section.id]}
                    aria-label={`Show ${section.name}`}
                    onClick={() => set("sections", { ...doc.sections, [section.id as SectionId]: !doc.sections[section.id] })}
                  >
                    <span className="sw-track">
                      <span className="sw-knob" />
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* SECTION: page address */}
          <section className="card" aria-labelledby="ua-h">
            <h2 className="h2" id="ua-h">
              Page address
            </h2>
            <label className="lbl" htmlFor="ua-slug" style={{ marginTop: 12 }}>
              {props.address}/events/
            </label>
            <input
              id="ua-slug"
              className="field"
              type="text"
              placeholder="short-event-name"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              maxLength={60}
              value={doc.slug}
              onChange={(event) => {
                const slug = event.target.value.toLowerCase();
                setDoc((current) => ({ ...current, slug, slugTyped: true }));
              }}
              {...invalid("slug", "ua-slug-error")}
              aria-describedby={errors.slug ? "ua-slug-error" : addressWarningId({ id: "ua-slug-warning", slug: doc.slug, marked: false })}
            />
            {errorLine("slug", "ua-slug-error")}
            <AddressNotes
              id="ua-slug-warning"
              slug={doc.slug}
              liveSlug={status === "published" ? liveSlug : ""}
              address={props.address}
              folder="events"
              marked={Boolean(errors.slug)}
            />
          </section>
        </div>
      </div>

      <SessionSheet
        session={editingSession}
        days={days}
        chairs={props.chairs}
        speakers={props.speakers}
        partners={props.partnersOn ? doc.partners : []}
        onClose={() => setEditingSession(null)}
        onSave={(session) => {
          setDoc((current) => ({
            ...current,
            sessions: current.sessions.some((row) => row.id === session.id) ? current.sessions.map((row) => (row.id === session.id ? session : row)) : [...current.sessions, session],
          }));
          setEditingSession(null);
        }}
      />
      <PartnerSheet
        partner={editingPartner}
        slug={props.slug}
        eventId={id}
        onClose={() => setEditingPartner(null)}
        onSave={(partner) => {
          setDoc((current) => ({
            ...current,
            partners: current.partners.some((row) => row.id === partner.id) ? current.partners.map((row) => (row.id === partner.id ? partner : row)) : [...current.partners, partner],
          }));
          setEditingPartner(null);
        }}
      />
    </div>
  );
}

/** "Add a session", and a session's own details. */
function SessionSheet(props: {
  session: Session | null;
  days: number;
  chairs: ChairChoice[];
  speakers: SpeakerChoice[];
  partners: Partner[];
  onClose: () => void;
  onSave: (session: Session) => void;
}) {
  return (
    <Sheet open={props.session !== null} title={props.session?.title ? "Edit the session" : "Add a session"} onClose={props.onClose}>
      {props.session ? <SessionForm key={props.session.id} {...props} session={props.session} /> : null}
    </Sheet>
  );
}

function SessionForm(props: { session: Session; days: number; chairs: ChairChoice[]; speakers: SpeakerChoice[]; partners: Partner[]; onClose: () => void; onSave: (session: Session) => void }) {
  const [title, setTitle] = useState(props.session.title);
  const [day, setDay] = useState(Math.min(props.session.day, props.days));
  const [time, setTime] = useState(props.session.time);
  const [about, setAbout] = useState(props.session.about);
  const [choice, setChoice] = useState(speakerValue(props.session.speaker));
  const current = props.session.speaker;
  const [name, setName] = useState(current.kind === "name" || current.kind === "partner" ? current.name : "");
  const [detail, setDetail] = useState(current.kind === "name" || current.kind === "partner" ? current.detail : "");
  const [problem, setProblem] = useState("");
  const typed = choice === "name" || choice.startsWith("partner:");

  function chosen(): SessionSpeaker | null {
    if (choice === "none" || choice === "hosts") return { kind: choice };
    if (choice === "name") return name.trim() ? { kind: "name", name: name.trim(), detail: detail.trim() } : null;
    const [kind, value] = choice.split(":");
    if (kind === "chair") return { kind: "chair", memberId: value };
    if (kind === "page") return { kind: "page", speakerId: value, name: props.speakers.find((speaker) => speaker.id === value)?.name ?? "" };
    if (kind === "partner") return { kind: "partner", partnerId: value, name: name.trim(), detail: detail.trim() };
    return { kind: "none" };
  }

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) return setProblem("Give the session a title.");
        const speaker = chosen();
        if (!speaker) return setProblem("Enter the speaker's name.");
        props.onSave({ id: props.session.id, title: title.trim(), day, time, about: about.trim(), speaker });
      }}
    >
      <div className="form-grid" style={{ marginTop: 18 }}>
        <div className="wide">
          <label className="lbl" htmlFor="ss-title">
            Session title
          </label>
          <input id="ss-title" className="field" type="text" maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
        </div>
        <div>
          <label className="lbl" htmlFor="ss-day">
            Day
          </label>
          <select id="ss-day" className="field" value={day} onChange={(event) => setDay(Number(event.target.value))}>
            {Array.from({ length: props.days }, (_, index) => (
              <option key={index + 1} value={index + 1}>
                Day {index + 1}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="ss-time">
            Time
          </label>
          <input id="ss-time" className="field" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
        </div>
        <div className="wide">
          <label className="lbl" htmlFor="ss-about">
            What it covers <span className="es-optional">(optional)</span>
          </label>
          <input id="ss-about" className="field" type="text" maxLength={300} value={about} onChange={(event) => setAbout(event.target.value)} />
        </div>
        <div className="wide">
          <label className="lbl" htmlFor="ss-speaker">
            Speaker
          </label>
          <select id="ss-speaker" className="field" value={choice} onChange={(event) => setChoice(event.target.value)}>
            <option value="none">No speaker</option>
            <option value="hosts">Your hosts</option>
            {props.chairs.length > 0 ? (
              <optgroup label="Chairs">
                {props.chairs.map((chair) => (
                  <option key={chair.memberId} value={`chair:${chair.memberId}`}>
                    {chair.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {props.speakers.length > 0 ? (
              <optgroup label="Speaker pages">
                {props.speakers.map((speaker) => (
                  <option key={speaker.id} value={`page:${speaker.id}`}>
                    {speaker.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {current.kind === "page" && !props.speakers.some((speaker) => speaker.id === current.speakerId) ? (
              <option value={`page:${current.speakerId}`}>{current.name || "A speaker page"} (taken down)</option>
            ) : null}
            {props.partners.length > 0 ? (
              <optgroup label="Partners">
                {props.partners.map((partner) => (
                  <option key={partner.id} value={`partner:${partner.id}`}>
                    {partner.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            <option value="name">Someone else</option>
          </select>
          <p className="help">Only published speaker pages are listed. Publish one under Speakers to choose it here.</p>
        </div>
        {typed ? (
          <>
            <div>
              <label className="lbl" htmlFor="ss-name">
                Speaker name{choice !== "name" ? <span className="es-optional"> (optional)</span> : null}
              </label>
              <input id="ss-name" className="field" type="text" maxLength={160} value={name} onChange={(event) => setName(event.target.value)} />
            </div>
            <div>
              <label className="lbl" htmlFor="ss-detail">
                Title and company <span className="es-optional">(optional)</span>
              </label>
              <input id="ss-detail" className="field" type="text" maxLength={160} value={detail} onChange={(event) => setDetail(event.target.value)} />
            </div>
          </>
        ) : null}
      </div>
      <p role="alert" className={problem ? "form-error" : "sr-only"}>
        {problem}
      </p>
      <div className="sheet-actions">
        <button type="button" className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary">
          {props.session.title ? "Done" : "Add the session"}
        </button>
      </div>
    </form>
  );
}

/** "Add a partner", and a partner's own details. */
function PartnerSheet(props: { partner: Partner | null; slug: string; eventId: string | null; onClose: () => void; onSave: (partner: Partner) => void }) {
  return (
    <Sheet open={props.partner !== null} title={props.partner?.name ? "Edit the partner" : "Add a partner"} onClose={props.onClose}>
      {props.partner ? <PartnerForm key={props.partner.id} {...props} partner={props.partner} /> : null}
    </Sheet>
  );
}

function PartnerForm(props: { partner: Partner; slug: string; eventId: string | null; onClose: () => void; onSave: (partner: Partner) => void }) {
  const [partner, setPartner] = useState(props.partner);
  const [problem, setProblem] = useState("");
  const [note, setNote] = useState("");
  const [uploading, startUpload] = useTransition();
  const logoInput = useRef<HTMLInputElement>(null);
  const change = <K extends keyof Partner>(key: K, value: Partner[K]) => setPartner((current) => ({ ...current, [key]: value }));

  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (!partner.name.trim()) return setProblem("Enter the partner's name.");
        props.onSave({ ...partner, name: partner.name.trim(), website: partner.website.trim(), about: partner.about.trim() });
      }}
    >
      <div className="form-grid" style={{ marginTop: 18 }}>
        <div className="wide">
          <label className="lbl" htmlFor="pa-name">
            Partner name
          </label>
          <input id="pa-name" className="field" type="text" maxLength={160} value={partner.name} onChange={(event) => change("name", event.target.value)} />
        </div>
        <div className="wide">
          <label className="lbl" htmlFor="pa-site">
            Website
          </label>
          <input id="pa-site" className="field" type="url" placeholder="https://" maxLength={500} value={partner.website} onChange={(event) => change("website", event.target.value)} />
        </div>
        <div className="wide">
          <label className="lbl" htmlFor="pa-about">
            Short description
          </label>
          <textarea id="pa-about" className="field" rows={2} maxLength={400} value={partner.about} onChange={(event) => change("about", event.target.value)} />
        </div>
        <div>
          <label className="lbl" htmlFor="pa-level">
            Level
          </label>
          <select id="pa-level" className="field" value={partner.level} onChange={(event) => change("level", event.target.value as PartnerLevel)}>
            {PARTNER_LEVELS.map((level) => (
              <option key={level} value={level}>
                {LEVEL_LABEL[level]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="lbl" htmlFor="pa-role">
            Role
          </label>
          <select id="pa-role" className="field" value={partner.role} onChange={(event) => change("role", event.target.value as PartnerRole)}>
            {PARTNER_ROLES.map((role) => (
              <option key={role} value={role}>
                {PARTNER_ROLE_LABEL[role]}
              </option>
            ))}
          </select>
        </div>
        <div className="wide">
          <div className="lbl">Logo</div>
          {partner.logo ? (
            <div className="es-logo">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={partner.logo.url} alt={`${partner.name || "Partner"} logo`} />
              <button type="button" className="btn btn-small" onClick={() => change("logo", null)}>
                Remove the logo
              </button>
            </div>
          ) : null}
          <button type="button" className="btn" disabled={uploading} onClick={() => logoInput.current?.click()}>
            <Upload /> {partner.logo ? "Upload another logo" : "Upload a logo"}
          </button>
          <input
            ref={logoInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="sr-only"
            tabIndex={-1}
            aria-label="Choose a logo"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              startUpload(async () => {
                const data = new FormData();
                data.set("kind", "logo");
                data.set("file", file);
                setNote("Uploading.");
                const result = await uploadEventPictureAction(props.slug, props.eventId, data);
                if (result.ok && result.photo) {
                  change("logo", result.photo);
                  setNote("Logo added. Save the event to keep it.");
                } else setNote(result.message ?? "That logo could not be uploaded. Try again.");
              });
            }}
          />
          <p className="help">A PNG, JPG or WebP image of 2 MB or less.</p>
          <p role="status" className={note ? "help" : "sr-only"}>
            {note}
          </p>
        </div>
      </div>
      <p role="alert" className={problem ? "form-error" : "sr-only"}>
        {problem}
      </p>
      <div className="sheet-actions">
        <button type="button" className="btn" onClick={props.onClose}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary" disabled={uploading}>
          {props.partner.name ? "Done" : "Add the partner"}
        </button>
      </div>
    </form>
  );
}
