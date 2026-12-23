"use client";

import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState, useTransition, type PointerEvent as ReactPointerEvent } from "react";
import { sendToChairAction } from "@/features/admin/main-site/actions";
import type { ChairChoice } from "@/features/admin/main-site/store";
import { SlackBoardCard, type SlackBoardView } from "@/features/slack/SlackBoardCard";
import { formatDay, formatStamp } from "@/features/time/zones";
import {
  addNoteAction,
  addPersonAction,
  addStageAction,
  bringBackAction,
  loadPersonAction,
  moveLeadAction,
  removeStageAction,
  renameStageAction,
  reorderStagesAction,
  setDaysAction,
  setNotifyAction,
  setSeatAction,
  type BoardResult,
} from "./actions";
import {
  EMPLOYEE_RANGES,
  KIND_LABEL,
  KINDS,
  leavingNote,
  MAX_STAGES,
  REVENUE_RANGES,
  sizeLine,
  SOURCE_FILTERS,
  stateName,
  STAGE_NAME_MAX,
  type Kind,
  type Source,
} from "./rules";
import type { Board, Card, Person, StageView } from "./store";
import { industriesText, servesLine } from "@/features/industries/rules";
import "./leads.css";

const Dots = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="9" cy="6" r="1.3" />
    <circle cx="15" cy="6" r="1.3" />
    <circle cx="9" cy="12" r="1.3" />
    <circle cx="15" cy="12" r="1.3" />
    <circle cx="9" cy="18" r="1.3" />
    <circle cx="15" cy="18" r="1.3" />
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

const ROLE: Record<string, string> = { chair: "Chair", co_chair: "Co-chair", assistant: "Assistant" };

type Drag = { id: string; x0: number; y0: number; s0: number; dx: number; dy: number; on: boolean; over: string | null };

type Props = {
  slug: string;
  /** The site's address, shown above the title. */
  address: string;
  board: Board;
  /** The site's time zone, for every date shown here. */
  timeZone: string;
  /** The person to open at once, from a link such as the one in the new-person email. */
  openPerson: Person | null;
  /** The viewer can open Team & access, so its name is a link. */
  canOpenTeam: boolean;
  /** The viewer can edit meeting pages, so a guest's meeting is a link. */
  canEditMeetings: boolean;
  /** "Also post to Slack", while Slack is switched on for the site. Null shows nothing of Slack. */
  slack?: SlackBoardView | null;
  /**
   * Set on the platform's own board only. People arrive there with no
   * chair, and the super admin follows each one up. `sendTo` is the chairs
   * a person can be sent on to from here, or null while Send to a chair is
   * switched off (as it starts) or the viewer is not the super admin.
   */
  mainSite?: { sendTo: ChairChoice[] | null } | null;
  /**
   * Set on the home site's board only: the name of the platform's own
   * site. Its board keeps three kinds of people apart, on three tabs.
   */
  home?: { mainName: string } | null;
};

/** The home site's three tabs, by how a person reached the board. */
const THROUGH: { value: Card["cameThrough"]; label: string }[] = [
  { value: "own", label: "Our group" },
  { value: "general", label: "General site" },
  { value: "other_chair", label: "Other chairs' pages" },
];

/**
 * Dashboard, Guests & leads. Design file: GuestsLeads.dc.html.
 *
 * Cards move by dragging, with a mouse or a finger, and by the "Move to"
 * control on each card for the keyboard and screen readers. A move shows
 * at once and is saved on the server, which answers with the board as it
 * now stands.
 */
export function BoardScreen(props: Props) {
  const { slug } = props;
  const [board, setBoard] = useState(props.board);
  const [find, setFind] = useState("");
  const [source, setSource] = useState<"" | Source>("");
  const [group, setGroup] = useState("");
  const [profession, setProfession] = useState("");
  // Which of the home site's three tabs is open. Every other board has only its own people.
  const [through, setThrough] = useState<Card["cameThrough"]>("own");
  const tabs = Boolean(props.home) || props.board.cards.some((card) => card.cameThrough !== "own");
  const [drag, setDrag] = useState<Drag | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [person, setPerson] = useState<Person | null>(props.openPerson);
  const [adding, setAdding] = useState(false);
  const [showLeft, setShowLeft] = useState(false);
  const [, startWork] = useTransition();
  // Moves shown on the screen that the server has not answered yet.
  const [saving, setSaving] = useState(0);
  const focusAfter = useRef<string | null>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);

  const stageName = useCallback((id: string) => board.stages.find((stage) => stage.id === id)?.name ?? "", [board.stages]);
  const notAFit = board.stages.find((stage) => stage.isNotAFit);

  /** Shows what the server answered: its message and, when it sent one, the board as stored. */
  const apply = useCallback((result: BoardResult, quiet = false) => {
    if (result.board) setBoard(result.board);
    if (result.person !== undefined) setPerson((current) => (current && result.person && current.id === result.person.id ? result.person : current));
    if (result.message && (!quiet || !result.ok)) setNotice({ ok: result.ok, text: result.message });
    return result;
  }, []);

  /* ---------------------------------------------------------------- moving a card */

  const move = useCallback(
    (card: Card, stageId: string, from: "drag" | "control") => {
      if (card.stageId === stageId) return;
      const before = board;
      // Shown at once; the server's answer then replaces it.
      setBoard((current) => ({
        ...current,
        cards: current.cards.map((item) => (item.id === card.id ? { ...item, stageId, leavesInDays: stageId === notAFit?.id ? current.notAFitDays : null } : item)),
      }));
      if (from === "control") focusAfter.current = card.id;
      setNotice({ ok: true, text: `Moved ${card.name} to ${stageName(stageId)}.` });
      setSaving((moves) => moves + 1);
      startWork(async () => {
        const result = await moveLeadAction(slug, card.id, stageId).finally(() => setSaving((moves) => moves - 1));
        if (!result.ok) {
          setBoard(result.board ?? before);
          setNotice({ ok: false, text: result.message ?? "That move was not saved. Try again." });
          return;
        }
        apply(result, true);
      });
    },
    [apply, board, notAFit?.id, slug, stageName],
  );

  // A move shows before it is saved, so leaving in that moment asks first.
  useEffect(() => {
    if (saving === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [saving]);

  // A card moved with its "Move to" control keeps the keyboard's place.
  useEffect(() => {
    const id = focusAfter.current;
    if (!id) return;
    focusAfter.current = null;
    boardRef.current?.querySelector<HTMLSelectElement>(`[data-card="${id}"] select`)?.focus();
  });

  const stageAt = (x: number, y: number): string | null => {
    const columns = boardRef.current?.querySelectorAll<HTMLElement>("[data-stage]") ?? [];
    for (const column of columns) {
      const box = column.getBoundingClientRect();
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return column.getAttribute("data-stage");
    }
    return null;
  };

  // While a card is held near the top or bottom edge, the page scrolls so every stage can be reached.
  const dragging = drag?.on ?? false;
  useEffect(() => {
    if (!dragging) return;
    const timer = window.setInterval(() => {
      const at = pointer.current;
      if (!at) return;
      const edge = 70;
      const step = at.y < edge ? -14 : at.y > window.innerHeight - edge ? 14 : 0;
      if (step === 0) return;
      const before = window.scrollY;
      window.scrollBy(0, step);
      if (window.scrollY === before) return;
      setDrag((current) => (current ? { ...current, dy: at.y - current.y0 + (window.scrollY - current.s0), over: stageAt(at.x, at.y) } : current));
    }, 16);
    return () => window.clearInterval(timer);
  }, [dragging]);

  const down = (card: Card) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button > 0) return;
    const target = event.target as Element | null;
    if (target?.closest?.("a,button,input,select")) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // The pointer is already gone; the drag simply does not start.
    }
    pointer.current = { x: event.clientX, y: event.clientY };
    setDrag({ id: card.id, x0: event.clientX, y0: event.clientY, s0: window.scrollY, dx: 0, dy: 0, on: false, over: null });
  };
  const moved = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    const dx = event.clientX - drag.x0;
    const dy = event.clientY - drag.y0 + (window.scrollY - drag.s0);
    const on = drag.on || Math.abs(dx) + Math.abs(dy) > 5;
    setDrag({ ...drag, dx, dy, on, over: on ? stageAt(event.clientX, event.clientY) : null });
  };
  const up = (card: Card) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Nothing was captured.
    }
    const target = drag.on ? drag.over : null;
    setDrag(null);
    pointer.current = null;
    if (target) move(card, target, "drag");
  };
  const cancel = () => {
    setDrag(null);
    pointer.current = null;
  };

  /* ---------------------------------------------------------------- filters */

  const shown = useMemo(() => {
    const words = find.trim().toLowerCase();
    return board.cards.filter(
      (card) =>
        (!tabs || card.cameThrough === through) &&
        (!words || card.name.toLowerCase().includes(words) || card.company.toLowerCase().includes(words) || card.place.toLowerCase().includes(words)) &&
        (!source || card.source === source) &&
        (!group || card.programId === group) &&
        (!profession || card.profession.toLowerCase() === profession.toLowerCase()),
    );
  }, [board.cards, find, source, group, profession, tabs, through]);
  const filtering = Boolean(find.trim() || source || group || profession);

  /* ---------------------------------------------------------------- the person view */

  const open = (id: string) =>
    startWork(async () => {
      const result = await loadPersonAction(slug, id);
      if (result.ok && result.person) {
        // What the last change said belongs to the board, not to this person.
        setNotice(null);
        setPerson(result.person);
        window.history.replaceState(null, "", `?person=${id}`);
      } else {
        setNotice({ ok: false, text: result.message ?? "That person could not be opened." });
      }
    });
  const closePerson = () => {
    setPerson(null);
    window.history.replaceState(null, "", window.location.pathname);
  };

  const draggedCard = drag?.on ? board.cards.find((card) => card.id === drag.id) : undefined;

  return (
    <div className="gl" data-dragging={drag?.on ? "true" : undefined} data-saving={saving > 0 ? "true" : "false"}>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Guests &amp; leads</h1>
        </div>
        <div className="gl-head-actions">
          <a href="#stages" className="btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19 12a7 7 0 0 0-.1-1.3l2-1.5-2-3.4-2.3.9a7 7 0 0 0-2.2-1.3L14 3h-4l-.4 2.4a7 7 0 0 0-2.2 1.3l-2.3-.9-2 3.4 2 1.5A7 7 0 0 0 5 12c0 .4 0 .9.1 1.3l-2 1.5 2 3.4 2.3-.9a7 7 0 0 0 2.2 1.3L10 21h4l.4-2.4a7 7 0 0 0 2.2-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3z" />
            </svg>{" "}
            Edit stages
          </a>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
            <Plus /> Add a person
          </button>
        </div>
      </header>
      {props.mainSite?.sendTo ? (
        <p className="page-lead gl-lead">
          Everyone who asks for a CEO interview on the main site lands here, with the city and state they are in. The main site names no chair, so nobody is theirs
          yet. Get in touch with each person yourself. To pass one on to a chair on this platform, open them and choose the chair under Send to a chair.
        </p>
      ) : props.mainSite ? (
        <p className="page-lead gl-lead">
          Everyone who asks for a CEO interview on the main site lands here, with the city and state they are in. The main site names no chair, so nobody is theirs
          yet. Get in touch with each person yourself and introduce them to a chair in their area. Nothing here is sent to a chair: use the stages and notes to
          keep track of what you did.
        </p>
      ) : (
        <p className="page-lead gl-lead">
          Everyone who asks for a guest seat, a CEO interview, an event place or an introduction lands here, whichever page they came from. Drag a card from stage to
          stage as you work with them.
        </p>
      )}

      {tabs ? (
        <>
          <div className="gl-tabs" role="group" aria-label="Whose people to show">
            {THROUGH.map((tab) => (
              <button key={tab.value} type="button" className="gl-tab" aria-pressed={through === tab.value} onClick={() => setThrough(tab.value)}>
                {tab.label} <span className="gl-tab-count">{board.cards.filter((card) => card.cameThrough === tab.value).length}</span>
              </button>
            ))}
          </div>
          <p className="help gl-tab-note">
            {through === "own"
              ? "People who asked on your own pages, and people you added."
              : through === "general"
                ? `People who asked on ${props.home?.mainName ?? "the general site"}, where no chair is named. They gave their city and state. Work with them here like anyone else.`
                : "A copy of each request sent from a free chair's page. The chair has the request on their own board and follows it up: these are for you to read."}
          </p>
        </>
      ) : null}

      <div className="gl-filters">
        <div style={{ flex: "1 1 220px" }}>
          <label className="lbl" htmlFor="gl-find">
            Find a person
          </label>
          <input id="gl-find" className="field" type="search" placeholder={props.mainSite ? "Name, company, city or state" : "Name or company"} value={find} onChange={(event) => setFind(event.target.value)} />
        </div>
        <div style={{ flex: "0 1 220px" }}>
          <label className="lbl" htmlFor="gl-src">
            Came from
          </label>
          <select id="gl-src" className="field" value={source} onChange={(event) => setSource(event.target.value as "" | Source)}>
            <option value="">Every page</option>
            {SOURCE_FILTERS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
        <div style={{ flex: "0 1 220px" }}>
          <label className="lbl" htmlFor="gl-grp">
            Group
          </label>
          <select id="gl-grp" className="field" value={group} onChange={(event) => setGroup(event.target.value)}>
            <option value="">Every group</option>
            {board.groups.map((option) => (
              <option key={option.id} value={option.id}>
                {option.short}
              </option>
            ))}
          </select>
        </div>
        {/* Shown once somebody on the board has a profession, as Trusted Advisor guests do. */}
        {board.professions.length > 0 || profession ? (
          <div style={{ flex: "0 1 220px" }}>
            <label className="lbl" htmlFor="gl-prof">
              Profession
            </label>
            <select id="gl-prof" className="field" value={profession} onChange={(event) => setProfession(event.target.value)}>
              <option value="">Every profession</option>
              {board.professions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>

      <div role={notice && !notice.ok ? "alert" : "status"} className={notice ? (notice.ok ? "notice gl-notice" : "notice notice-error gl-notice") : "sr-only"}>
        {notice?.text ?? ""}
      </div>

      {tabs && through === "other_chair" ? (
        <section className="card" aria-labelledby="oc-h" style={{ marginTop: 18 }}>
          <h2 className="h2" id="oc-h">
            Requests to other chairs
          </h2>
          {shown.length === 0 ? (
            <p className="help">{filtering ? "Nobody matches what you are looking for." : "Nothing yet. A request sent from a free chair's page shows here."}</p>
          ) : (
            <div className="t-scroll">
              <table className="t" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th scope="col">Person</th>
                    <th scope="col">Chair they asked</th>
                    <th scope="col">Where the group meets</th>
                    <th scope="col">Asked</th>
                    <th scope="col">
                      <span className="sr-only">Open</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((card) => (
                    <tr key={card.id}>
                      <th scope="row">
                        <div className="row-title">{card.name}</div>
                        {card.company ? <div className="row-note">{card.company}</div> : null}
                      </th>
                      <td>
                        <div className="cell-text">{card.viaChair}</div>
                      </td>
                      <td>
                        <div className="cell-text">{card.place}</div>
                      </td>
                      <td>
                        <div className="cell-text">{formatStamp(card.arrivedAt, props.timeZone)}</div>
                      </td>
                      <td>
                        <button type="button" className="btn btn-small" aria-label={`Open ${card.name}`} onClick={() => open(card.id)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* SECTION: the board. One column per stage; the chair sets the stages below */}
      <div className="gl-board" ref={boardRef} hidden={tabs && through === "other_chair"}>
        {board.stages.map((stage, index) => {
          const cards = shown.filter((card) => card.stageId === stage.id);
          const hot = Boolean(draggedCard && drag?.over === stage.id && draggedCard.stageId !== stage.id);
          return (
            <section key={stage.id} className="gl-col" data-stage={stage.id} data-hot={hot ? "true" : undefined} aria-labelledby={`st${index}-h`}>
              <div className="gl-col-head">
                <h2 id={`st${index}-h`}>{stage.name}</h2>
                <span className="gl-count" aria-label={`${cards.length} ${cards.length === 1 ? "person" : "people"}`}>
                  {cards.length}
                </span>
              </div>
              <div className="gl-cards">
                {cards.map((card) => {
                  const lifted = Boolean(drag?.on && drag.id === card.id);
                  const size = sizeLine(card.employees, card.revenue);
                  return (
                    <div
                      key={card.id}
                      className="gl-card"
                      data-card={card.id}
                      data-lifted={lifted ? "true" : undefined}
                      style={lifted && drag ? { transform: `translate(${drag.dx}px,${drag.dy}px) rotate(2deg)` } : undefined}
                      onPointerDown={down(card)}
                      onPointerMove={moved}
                      onPointerUp={up(card)}
                      onPointerCancel={cancel}
                    >
                      <div className="gl-card-top">
                        <span className="gl-kind" data-kind={card.kind}>
                          {KIND_LABEL[card.kind]}
                        </span>
                        <span className="gl-handle" title="Drag to move">
                          <Dots />
                        </span>
                      </div>
                      <div className="gl-name">{card.name}</div>
                      {card.company ? <div className="gl-company">{card.company}</div> : null}
                      <div className="gl-source">{card.sourceLabel}</div>
                      {card.profession ? <div className="gl-size">{card.profession}</div> : null}
                      {card.industries.length > 0 ? <div className="gl-size">{servesLine(card.industries)}</div> : null}
                      {size ? <div className="gl-size">{size}</div> : null}
                      {card.place ? <div className="gl-size">{card.place}</div> : null}
                      {card.leavesInDays !== null ? <div className="gl-leaving">{leavingNote(card.leavesInDays)}</div> : null}
                      <div className="gl-card-foot">
                        <a
                          href={`?person=${card.id}`}
                          className="gl-open"
                          aria-label={`Open ${card.name}`}
                          onClick={(event) => {
                            event.preventDefault();
                            open(card.id);
                          }}
                        >
                          Open
                        </a>
                        {/* Moving without dragging: for the keyboard, screen readers, and anyone who prefers it. */}
                        <select
                          className="gl-move"
                          aria-label={`Move ${card.name} to stage`}
                          value={card.stageId}
                          onChange={(event) => move(card, event.target.value, "control")}
                        >
                          {board.stages.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.id === card.stageId ? "Move to" : option.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
                {cards.length === 0 ? (
                  <div className="gl-empty">{filtering ? "No one at this stage matches." : "No one at this stage. Drag a card here."}</div>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
      {notAFit ? (
        <p className="help" style={{ marginTop: 12 }}>
          Anyone placed in {notAFit.name} leaves the board {board.notAFitDays} {board.notAFitDays === 1 ? "day" : "days"} later and stays in your records.{" "}
          <button type="button" className="gl-linkbtn" aria-expanded={showLeft} aria-controls="gl-left" onClick={() => setShowLeft((current) => !current)}>
            {showLeft ? "Hide" : "See"} people who have left the board ({board.left.length})
          </button>
        </p>
      ) : null}

      {/* SECTION: people who have left the board. Not drawn: they are hidden, never deleted. */}
      {showLeft ? (
        <section className="card gl-left" id="gl-left" aria-labelledby="lf-h">
          <h2 className="h2" id="lf-h">
            People who have left the board
          </h2>
          <p className="help">They are kept in your records. Bring someone back and they return to your first stage.</p>
          {board.left.length === 0 ? (
            <div className="note">Nobody has left the board.</div>
          ) : (
            <div className="t-scroll">
              <table className="t gl-left-table" aria-labelledby="lf-h" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "34%" }}>
                      Person
                    </th>
                    <th scope="col" style={{ width: "30%" }}>
                      Came from
                    </th>
                    <th scope="col" style={{ width: "18%" }}>
                      Left the board
                    </th>
                    <th scope="col" style={{ width: "18%", textAlign: "right" }}>
                      Bring back
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {board.left.map((gone) => (
                    <tr key={gone.id}>
                      <th scope="row">
                        <div className="row-title">
                          <span className="gl-kind" data-kind={gone.kind}>
                            {KIND_LABEL[gone.kind]}
                          </span>{" "}
                          {gone.name}
                        </div>
                        {gone.company ? <div className="row-note">{gone.company}</div> : null}
                      </th>
                      <td>
                        <div className="cell-text">{gone.sourceLabel}</div>
                      </td>
                      <td>
                        <div className="cell-text">{formatStamp(gone.leftAt, props.timeZone)}</div>
                      </td>
                      <td>
                        <div className="gl-left-actions">
                          <button type="button" className="btn btn-small" aria-label={`Open ${gone.name}`} onClick={() => open(gone.id)}>
                            Open
                          </button>
                          <button
                            type="button"
                            className="btn btn-small"
                            aria-label={`Bring back ${gone.name}`}
                            onClick={() => startWork(async () => void apply(await bringBackAction(slug, gone.id)))}
                          >
                            Bring back
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {/* SECTION: people sent on to a chair. Only the platform's own board has this, and only while Send to a chair is on or somebody has been sent. */}
      {props.mainSite && (props.mainSite.sendTo || board.sent.length > 0) ? (
        <section className="card gl-left" id="gl-sent" aria-labelledby="sn-h">
          <h2 className="h2" id="sn-h">
            Sent to a chair
          </h2>
          <p className="help">Each of these people is on a chair&apos;s own board now. This is the record of where they went.</p>
          {board.sent.length === 0 ? (
            <div className="note">Nobody has been sent to a chair yet.</div>
          ) : (
            <div className="t-scroll">
              <table className="t gl-left-table" aria-labelledby="sn-h" style={{ minWidth: 640 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ width: "34%" }}>
                      Person
                    </th>
                    <th scope="col" style={{ width: "34%" }}>
                      Sent to
                    </th>
                    <th scope="col" style={{ width: "20%" }}>
                      When
                    </th>
                    <th scope="col" style={{ width: "12%", textAlign: "right" }}>
                      Open
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {board.sent.map((gone) => (
                    <tr key={gone.id}>
                      <th scope="row">
                        <div className="row-title">{gone.name}</div>
                        {gone.company ? <div className="row-note">{gone.company}</div> : null}
                      </th>
                      <td>
                        <div className="cell-text">{gone.sentTo.chairs}</div>
                        <div className="row-note">{gone.sentTo.address}</div>
                      </td>
                      <td>
                        <div className="cell-text">{formatStamp(gone.sentTo.at, props.timeZone)}</div>
                      </td>
                      <td>
                        <div className="gl-left-actions">
                          <button type="button" className="btn btn-small" aria-label={`Open ${gone.name}`} onClick={() => open(gone.id)}>
                            Open
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <div className="gl-lower">
        {/* SECTION: the chair's own stages */}
        <StageEditor slug={slug} board={board} apply={apply} mainSite={Boolean(props.mainSite)} />

        <div className="gl-side">
          {/* SECTION: where people come from */}
          <section className="card" aria-labelledby="wf-h">
            <h2 className="h2" id="wf-h">
              Who lands here
            </h2>
            {props.mainSite ? (
              <ul className="gl-who">
                <li>
                  <strong>Leads:</strong> a CEO interview request from the main site.
                </li>
              </ul>
            ) : (
              <ul className="gl-who">
                <li>
                  <strong>Guests:</strong> a guest seat request from a group meeting page or a speaker page.
                </li>
                <li>
                  <strong>Leads:</strong> a CEO interview request from a landing page, your chair page or your front page.
                </li>
                <li>
                  <strong>Event sign-ups:</strong> anyone who signs up for one of your events.
                </li>
                <li>
                  <strong>Introductions:</strong> a request to be introduced to one of your Trusted Advisors.
                </li>
              </ul>
            )}
            <p className="help" style={{ marginTop: 10 }}>
              Each new person starts in your first stage.
            </p>
          </section>

          {/* SECTION: email when someone new arrives */}
          <section className="card" aria-labelledby="em-h">
            <h2 className="h2" id="em-h">
              Email when someone new arrives
            </h2>
            <div className="gl-notify" role="group" aria-labelledby="em-h">
              {board.team.map((member) => (
                <label className="gl-check" key={member.memberId}>
                  <input
                    type="checkbox"
                    checked={member.notify}
                    disabled={!member.canUseBoard}
                    onChange={(event) => {
                      const on = event.target.checked;
                      setBoard((current) => ({ ...current, team: current.team.map((item) => (item.memberId === member.memberId ? { ...item, notify: on } : item)) }));
                      startWork(async () => void apply(await setNotifyAction(slug, member.memberId, on)));
                    }}
                  />{" "}
                  <span>
                    {member.name} · {ROLE[member.role] ?? member.role}
                    {member.canUseBoard ? "" : " (cannot use this board)"}
                  </span>
                </label>
              ))}
              {props.mainSite ? (
                <p className="help">The super admin is always emailed when someone asks on the main site.</p>
              ) : board.team.length === 0 ? (
                <p className="help">The chair has not signed in yet. They are emailed at the address they were invited with.</p>
              ) : null}
            </div>
          </section>

          {/* SECTION: also post to Slack (the owner's addition, while Slack is switched on) */}
          {props.slack ? <SlackBoardCard slug={slug} view={props.slack} /> : null}

          {/* SECTION: who can work the board */}
          <section className="card" aria-labelledby="wb-h">
            <h2 className="h2" id="wb-h">
              Who can update the board
            </h2>
            <p className="gl-who-can">
              {props.mainSite ? "The super admin, and any assistant added under " : "You, your co-chair and any assistant you added under "}
              {props.canOpenTeam ? <Link href={`/dashboard/${slug}/team`}>Team &amp; access</Link> : "Team & access"}.
              {props.mainSite?.sendTo ? " Only the super admin can send a person to a chair." : ""}
            </p>
          </section>
        </div>
      </div>

      {person ? (
        <PersonSheet
          key={person.id}
          slug={slug}
          person={person}
          stages={board.stages}
          timeZone={props.timeZone}
          canEditMeetings={props.canEditMeetings}
          sendTo={props.mainSite?.sendTo ?? undefined}
          notice={notice}
          onClose={closePerson}
          run={(work) => startWork(async () => void apply(await work()))}
        />
      ) : null}
      {adding ? <AddPersonSheet slug={slug} board={board} onClose={() => setAdding(false)} apply={apply} /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ your stages */

function StageEditor(props: { slug: string; board: Board; apply: (result: BoardResult, quiet?: boolean) => BoardResult; mainSite?: boolean }) {
  const { slug, board, apply } = props;
  const [names, setNames] = useState<Record<string, string>>({});
  const [order, setOrder] = useState<string[] | null>(null);
  // What is being typed, until it is saved; otherwise the stored number.
  const [typedDays, setDays] = useState<string | null>(null);
  const days = typedDays ?? String(board.notAFitDays);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startWork] = useTransition();
  const list = useRef<HTMLDivElement>(null);
  const dragging = useRef<{ id: string; moved: boolean } | null>(null);
  const focusHandle = useRef<string | null>(null);
  const focusNew = useRef(false);
  const known = useRef(new Set(board.stages.map((stage) => stage.id)));

  const stages = useMemo(() => {
    if (!order) return board.stages;
    const byId = new Map(board.stages.map((stage) => [stage.id, stage]));
    const sorted = order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : []));
    return sorted.length === board.stages.length ? sorted : board.stages;
  }, [board.stages, order]);
  const notAFit = board.stages.find((stage) => stage.isNotAFit);

  // After a keyboard move the handle keeps focus; a new stage's name is ready to type over.
  useEffect(() => {
    if (focusHandle.current) {
      list.current?.querySelector<HTMLButtonElement>(`[data-stage-row="${focusHandle.current}"] .gl-stage-handle`)?.focus();
      focusHandle.current = null;
    }
    if (focusNew.current) {
      const added = board.stages.find((stage) => !known.current.has(stage.id));
      if (added) {
        focusNew.current = false;
        const input = list.current?.querySelector<HTMLInputElement>(`[data-stage-row="${added.id}"] input`);
        input?.focus();
        input?.select();
      }
    }
    known.current = new Set(board.stages.map((stage) => stage.id));
  });

  const finish = (result: BoardResult) => {
    apply(result, true);
    setOrder(null);
    if (result.message) setMessage({ ok: result.ok, text: result.message });
    return result;
  };
  const run = (work: () => Promise<BoardResult>) => startWork(async () => void finish(await work()));

  const saveOrder = (next: string[]) => {
    if (next.join() === board.stages.map((stage) => stage.id).join()) {
      setOrder(null);
      return;
    }
    setOrder(next);
    run(() => reorderStagesAction(slug, next));
  };
  const shift = (id: string, by: number) => {
    const ids = stages.map((stage) => stage.id);
    const from = ids.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= ids.length) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    focusHandle.current = id;
    saveOrder(ids);
  };

  const rename = (stage: StageView) => {
    const typed = names[stage.id];
    if (typed === undefined) return;
    const next = typed.replace(/\s+/g, " ").trim();
    setNames((current) => {
      const rest = { ...current };
      delete rest[stage.id];
      return rest;
    });
    if (!next || next === stage.name) return;
    run(() => renameStageAction(slug, stage.id, next));
  };

  const saveDays = () => {
    const typed = days.trim();
    setDays(null);
    if (typed === String(board.notAFitDays)) return;
    run(() => setDaysAction(slug, typed));
  };

  // Dragging a handle reorders the list as it goes; letting go saves the order.
  const dragMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const held = dragging.current;
    if (!held) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-stage-row]") ?? [])];
    const over = rows.findIndex((row) => {
      const box = row.getBoundingClientRect();
      return event.clientY >= box.top && event.clientY <= box.bottom;
    });
    const ids = stages.map((stage) => stage.id);
    const from = ids.indexOf(held.id);
    if (over < 0 || from < 0 || over === from) return;
    ids.splice(over, 0, ...ids.splice(from, 1));
    held.moved = true;
    setOrder(ids);
  };

  return (
    <section className="card gl-stages" id="stages" aria-labelledby="sg-h">
      <h2 className="h2" id="sg-h">
        Your stages
      </h2>
      <p className="help">
        {props.mainSite
          ? "The steps you take with each person. Rename, reorder, add or remove stages to match how you follow people up. This changes only this board."
          : "Every chair has their own process. Rename, reorder, add or remove stages to match yours. This changes only your board."}
      </p>
      <div className="gl-stage-list" ref={list}>
        {stages.map((stage, index) => (
          <div className="gl-stage-row" key={stage.id} data-stage-row={stage.id}>
            <button
              type="button"
              className="gl-stage-handle"
              title="Drag to reorder"
              aria-label={`Reorder stage ${index + 1}, ${stage.name}. Press the up or down arrow key to move it.`}
              onKeyDown={(event) => {
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  shift(stage.id, -1);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  shift(stage.id, 1);
                }
              }}
              onPointerDown={(event) => {
                if (event.button > 0) return;
                try {
                  event.currentTarget.setPointerCapture(event.pointerId);
                } catch {
                  return;
                }
                dragging.current = { id: stage.id, moved: false };
              }}
              onPointerMove={dragMove}
              onPointerUp={() => {
                const held = dragging.current;
                dragging.current = null;
                if (held?.moved) saveOrder(stages.map((item) => item.id));
              }}
              onPointerCancel={() => {
                dragging.current = null;
                setOrder(null);
              }}
            >
              <Dots />
            </button>
            <input
              aria-label={`Stage ${index + 1} name`}
              className="field"
              type="text"
              maxLength={STAGE_NAME_MAX}
              value={names[stage.id] ?? stage.name}
              onChange={(event) => setNames((current) => ({ ...current, [stage.id]: event.target.value }))}
              onBlur={() => rename(stage)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  rename(stage);
                }
              }}
            />
            <button type="button" className="iconbtn" aria-label={`Remove stage ${index + 1}`} onClick={() => run(() => removeStageAction(slug, stage.id))}>
              <Cross />
            </button>
          </div>
        ))}
      </div>
      <p role={message && !message.ok ? "alert" : "status"} className={message ? (message.ok ? "help gl-stage-message" : "form-error gl-stage-message") : "sr-only"}>
        {message?.text ?? ""}
      </p>
      <div style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn"
          disabled={board.stages.length >= MAX_STAGES}
          onClick={() => {
            focusNew.current = true;
            run(() => addStageAction(slug));
          }}
        >
          <Plus /> Add a stage
        </button>
      </div>
      <div className="gl-days">
        <label htmlFor="sg-days">People in {notAFit?.name ?? "Not a fit"} leave the board after</label>
        <input
          id="sg-days"
          className="field"
          type="number"
          min={1}
          max={365}
          step={1}
          inputMode="numeric"
          value={days}
          onChange={(event) => setDays(event.target.value)}
          onBlur={saveDays}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              saveDays();
            }
          }}
        />
        <span>days</span>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ the person behind "Open" */

const EVENT_TEXT = (event: Person["events"][number]): string => {
  if (event.type === "created") return event.actorName ? `Added to ${event.toStage}` : `Sent their request. Started in ${event.toStage}`;
  if (event.type === "moved") return `Moved from ${event.fromStage} to ${event.toStage}`;
  if (event.type === "seat") return event.note;
  return "Note";
};

function PersonSheet(props: {
  slug: string;
  person: Person;
  stages: StageView[];
  timeZone: string;
  canEditMeetings: boolean;
  /** On the platform's own board: the chairs this person can be sent to. */
  sendTo?: ChairChoice[];
  /** What the last change answered, repeated here because the page behind a dialog is not read out. */
  notice: { ok: boolean; text: string } | null;
  onClose: () => void;
  run: (work: () => Promise<BoardResult>) => void;
}) {
  const { slug, person, stages, run } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // The stage picked but not yet moved to; otherwise the stage the person is in.
  const [picked, setStageId] = useState<string | null>(null);
  const stageId = picked ?? person.stageId;
  const [note, setNote] = useState("");
  const [chair, setChair] = useState("");

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const facts: [string, React.ReactNode][] = [];
  if (person.email) facts.push(["Email", <a key="e" href={`mailto:${person.email}`}>{person.email}</a>]);
  if (person.phone) facts.push(["Mobile phone", <a key="p" href={`tel:${person.phone.replace(/[^0-9+]/g, "")}`}>{person.phone}</a>]);
  if (person.company) facts.push([person.firm ? "Firm" : "Company", person.company]);
  if (person.title) facts.push([person.firm ? "Title or role" : "Title", person.title]);
  if (person.profession) facts.push(["Profession", person.profession]);
  if (person.industries.length > 0) facts.push(["Industries served", industriesText(person.industries)]);
  if (person.idealClient) facts.push(["Their ideal client", person.idealClient]);
  if (person.referredBy) facts.push(["Who referred them", person.referredBy]);
  if (person.city) facts.push(["City", person.city]);
  if (person.state) facts.push(["State", stateName(person.state)]);
  if (person.employees) facts.push(["Number of employees", person.employees]);
  if (person.revenue) facts.push(["Annual revenue", person.revenue]);

  const size = sizeLine(person.employees, person.revenue);
  const stage = stages.find((candidate) => candidate.id === person.stageId);

  return (
    <dialog ref={dialog} className="sheet gl-person" aria-labelledby={titleId} onClose={props.onClose}>
      <div className="sheet-body">
        <div className="gl-person-head">
          <div style={{ minWidth: 0 }}>
            <span className="gl-kind" data-kind={person.kind}>
              {KIND_LABEL[person.kind]}
            </span>
            <h2 className="h2" id={titleId} style={{ marginTop: 8 }}>
              {person.name}
            </h2>
            <p className="help" style={{ marginTop: 2 }}>
              {[person.title, person.company].filter(Boolean).join(", ") || person.profession || size || (person.firm ? "No firm given" : "No company given")}
            </p>
          </div>
          <button type="button" className="iconbtn" aria-label="Close" onClick={() => dialog.current?.close()}>
            <Cross />
          </button>
        </div>

        {person.leftAt ? (
          <div className="note note-warn note-action">
            <span>Left the board on {formatStamp(person.leftAt, props.timeZone)}. Still in your records.</span>
            <button type="button" className="btn btn-small" onClick={() => run(() => bringBackAction(slug, person.id))}>
              Bring back to the board
            </button>
          </div>
        ) : person.leavesInDays !== null ? (
          <div className="note note-warn">{leavingNote(person.leavesInDays)}.</div>
        ) : null}

        {person.sentTo ? (
          <div className="note">
            Sent to {person.sentTo.chairs || "a chair"}
            {person.sentTo.address ? ` (${person.sentTo.address})` : ""} on {formatStamp(person.sentTo.at, props.timeZone)}
            {person.sentTo.by ? `, by ${person.sentTo.by}` : ""}. They are on that chair&apos;s board now.
          </div>
        ) : props.sendTo ? (
          props.sendTo.length > 0 ? (
            <div className="gl-person-move">
              <div>
                <label className="lbl" htmlFor={`${titleId}-chair`}>
                  Send to a chair
                </label>
                <select id={`${titleId}-chair`} className="field" value={chair} onChange={(event) => setChair(event.target.value)}>
                  <option value="">Choose a chair</option>
                  {props.sendTo.map((option) => (
                    <option key={option.siteId} value={option.siteId}>
                      {option.chairs} · {option.address}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="btn btn-primary" disabled={!chair} onClick={() => run(() => sendToChairAction(person.id, chair))}>
                Send
              </button>
            </div>
          ) : (
            <div className="note">There is no chair site to send this person to yet. Add one under All chair sites.</div>
          )
        ) : null}

        {person.sentTo ? null : (
          <div className="gl-person-move">
            <div>
              <label className="lbl" htmlFor={`${titleId}-stage`}>
                Move to stage
              </label>
              <select id={`${titleId}-stage`} className="field" value={stageId} onChange={(event) => setStageId(event.target.value)}>
                {stages.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                    {option.id === person.stageId ? " (now)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <button type="button" className="btn" disabled={stageId === person.stageId}
              onClick={() => {
                setStageId(null);
                run(() => moveLeadAction(slug, person.id, stageId));
              }}
            >
              Move
            </button>
          </div>
        )}

        <p role={props.notice && !props.notice.ok ? "alert" : "status"} className={props.notice ? (props.notice.ok ? "help" : "form-error") : "sr-only"}>
          {props.notice?.text ?? ""}
        </p>

        <h3 className="gl-h3">Their answers</h3>
        {facts.length > 0 ? (
          <dl className="gl-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="prose">Only their name was given.</p>
        )}
        {person.message ? (
          <>
            <div className="gl-fact-label">Their message</div>
            <p className="gl-message">{person.message}</p>
          </>
        ) : null}

        <h3 className="gl-h3">Where they came from</h3>
        <dl className="gl-facts">
          <div>
            <dt>Came from</dt>
            <dd>{person.sourceLabel}</dd>
          </div>
          {person.arrivedOn ? (
            <div>
              <dt>Address they used</dt>
              <dd>{person.arrivedOn}</dd>
            </div>
          ) : null}
          <div>
            <dt>Arrived</dt>
            <dd>{formatStamp(person.createdAt, props.timeZone)}</dd>
          </div>
          {stage ? (
            <div>
              <dt>Stage</dt>
              <dd>{stage.name}</dd>
            </div>
          ) : null}
          {person.group ? (
            <div>
              <dt>Group</dt>
              <dd>{person.group}</dd>
            </div>
          ) : null}
        </dl>

        {person.kind === "guest" && person.meeting ? (
          <>
            <h3 className="gl-h3">The meeting they asked about</h3>
            <p className="prose" style={{ marginTop: 6 }}>
              {props.canEditMeetings ? (
                <Link href={`/dashboard/${slug}/meetings/${person.meeting.id}`}>{person.meeting.headline || "Untitled page"}</Link>
              ) : (
                person.meeting.headline || "Untitled page"
              )}
              {person.meeting.date ? `, ${formatDay(person.meeting.date)}` : ""}
            </p>
            <div className="gl-seat">
              <button
                type="button"
                role="switch"
                className="sw"
                aria-checked={person.seatConfirmed}
                aria-label="Seat confirmed for this meeting"
                onClick={() => run(() => setSeatAction(slug, person.id, !person.seatConfirmed))}
              >
                <span className="sw-track">
                  <span className="sw-knob" />
                </span>
              </button>
              <div>
                <div className="row-title">Seat confirmed for this meeting</div>
                <div className="row-note">A confirmed seat takes one off the guest seats shown on the meeting page.</div>
              </div>
            </div>
          </>
        ) : null}

        <h3 className="gl-h3">Notes</h3>
        <label className="sr-only" htmlFor={`${titleId}-note`}>
          Add a note
        </label>
        <textarea id={`${titleId}-note`} className="field" rows={2} maxLength={2000} placeholder="What was said, what comes next" value={note} onChange={(event) => setNote(event.target.value)} />
        <div style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={!note.trim()}
            onClick={() => {
              const text = note;
              setNote("");
              run(() => addNoteAction(slug, person.id, text));
            }}
          >
            Add note
          </button>
        </div>

        <h3 className="gl-h3">History</h3>
        <ol className="gl-history">
          {person.events.map((event) => (
            <li key={event.id} data-type={event.type}>
              <div className="gl-history-what">{EVENT_TEXT(event)}</div>
              {event.type === "note" ? <p className="gl-message">{event.note}</p> : null}
              <div className="gl-history-when">
                {formatStamp(event.at, props.timeZone)}
                {event.actorName ? ` · ${event.actorName}` : ""}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </dialog>
  );
}

/* ------------------------------------------------------------------ add a person */

function AddPersonSheet(props: { slug: string; board: Board; onClose: () => void; apply: (result: BoardResult, quiet?: boolean) => BoardResult }) {
  const { board } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const first = board.stages.find((stage) => !stage.isNotAFit) ?? board.stages[0];
  const [values, setValues] = useState({
    kind: "lead" as Kind,
    name: "",
    email: "",
    phone: "",
    company: "",
    title: "",
    employees: "",
    revenue: "",
    programId: "",
    stageId: first?.id ?? "",
    note: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const set = (name: keyof typeof values, value: string) => setValues((current) => ({ ...current, [name]: value }));
  const field = (name: "name" | "email" | "phone" | "company" | "title", label: string, type = "text") => (
    <div className={name === "name" ? "wide" : undefined}>
      <label className="lbl" htmlFor={`${titleId}-${name}`}>
        {label}
      </label>
      <input
        id={`${titleId}-${name}`}
        className="field"
        type={type}
        autoComplete="off"
        required={name === "name"}
        value={values[name]}
        onChange={(event) => set(name, event.target.value)}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `${titleId}-${name}-error` : undefined}
      />
      {errors[name] ? (
        <p className="form-error" id={`${titleId}-${name}-error`}>
          {errors[name]}
        </p>
      ) : null}
    </div>
  );
  const choice = (name: "kind" | "stageId" | "employees" | "revenue" | "programId", label: string, options: { value: string; label: string }[]) => (
    <div>
      <label className="lbl" htmlFor={`${titleId}-${name}`}>
        {label}
      </label>
      <select id={`${titleId}-${name}`} className="field" value={values[name]} onChange={(event) => set(name, event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={titleId} onClose={props.onClose}>
      <form
        className="sheet-body"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          start(async () => {
            const result = await addPersonAction(props.slug, values);
            if (result.ok) {
              props.apply(result);
              dialog.current?.close();
              return;
            }
            setErrors(result.errors ?? {});
            setMessage(result.message ?? "");
          });
        }}
      >
        <h2 className="h2" id={titleId}>
          Add a person
        </h2>
        <p className="help">For someone you met another way. Only their name is needed.</p>
        <div className="form-grid" style={{ marginTop: 18 }}>
          {field("name", "Full name")}
          {field("email", "Email", "email")}
          {field("phone", "Mobile phone", "tel")}
          {field("company", "Company")}
          {field("title", "Title")}
          {choice("employees", "Number of employees", [{ value: "", label: "Not known" }, ...EMPLOYEE_RANGES.map((value) => ({ value, label: value }))])}
          {choice("revenue", "Annual revenue", [{ value: "", label: "Not known" }, ...REVENUE_RANGES.map((value) => ({ value, label: value }))])}
          {choice(
            "kind",
            "Kind",
            KINDS.map((value) => ({ value, label: KIND_LABEL[value] })),
          )}
          {choice(
            "stageId",
            "Stage",
            board.stages.map((stage) => ({ value: stage.id, label: stage.name })),
          )}
          {board.groups.length > 0
            ? choice("programId", "Group", [{ value: "", label: "No group" }, ...board.groups.map((option) => ({ value: option.id, label: option.short }))])
            : null}
          <div className="wide">
            <label className="lbl" htmlFor={`${titleId}-note`}>
              Note
            </label>
            <textarea id={`${titleId}-note`} className="field" rows={2} maxLength={2000} value={values.note} onChange={(event) => set("note", event.target.value)} />
          </div>
        </div>
        <p role="alert" className={message ? "form-error" : "sr-only"}>
          {message}
        </p>
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Adding" : "Add person"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
