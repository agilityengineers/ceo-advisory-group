"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { addSpeakerAction, removeSpeakerAction, setShowPastAction, type SpeakerState } from "./actions";
import { Cross, Pencil, Plus, Sheet, SwitchRow } from "./parts";
import { STATUS_LABEL, type SpeakerStatus } from "./rules";
import type { SpeakerListItem } from "./store";
import "./speaker-setup.css";

const PILL: Record<SpeakerStatus, string> = { published: "pill pill-ok", draft: "pill pill-warn", waiting: "pill ss-pill-wait" };

/**
 * Dashboard, Speakers. Design file: SpeakerSetup.dc.html.
 *
 * The site's speakers, and beneath them the speaker being edited. "Add a
 * speaker" asks only for the name, then opens the new page for editing.
 */
export function SpeakersScreen(props: {
  slug: string;
  /** The site's address, shown above the title. */
  address: string;
  /** The site's own Speakers page, for a link to it. */
  listUrl: string;
  speakers: SpeakerListItem[];
  showPast: boolean;
  /** The speaker being edited. */
  editingId: string | null;
  children?: ReactNode;
}) {
  const router = useRouter();
  const [state, setState] = useState<SpeakerState>({ ok: true });
  const [pending, start] = useTransition();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState("");
  const base = `/dashboard/${props.slug}/speakers`;

  const run = (work: () => Promise<SpeakerState>, after?: (result: SpeakerState) => void) =>
    start(async () => {
      const result = await work();
      setState(result);
      if (result.ok) {
        after?.(result);
        router.refresh();
      }
    });

  return (
    <div className="ss">
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Speakers</h1>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
          <Plus /> Add a speaker
        </button>
      </header>
      <p className="page-lead ss-lead">
        Give each speaker one page: who they are, the talks they give, an optional video and the resources they share with the group. Attach the page to any
        meeting or event. A meeting or event never needs one.
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      {/* SECTION: your speakers */}
      <section className="card ss-first" aria-labelledby="ys-h">
        <h2 className="h2" id="ys-h">
          Your speakers
        </h2>
        {props.speakers.length === 0 ? (
          <div className="note">No speakers yet. Choose Add a speaker to make the first page.</div>
        ) : (
          <div className="t-scroll">
            <table className="t" style={{ minWidth: 760 }}>
              <thead>
                <tr>
                  <th scope="col" style={{ width: "32%" }}>
                    Speaker
                  </th>
                  <th scope="col" style={{ width: "12%" }}>
                    Talks
                  </th>
                  <th scope="col" style={{ width: "28%" }}>
                    Next date
                  </th>
                  <th scope="col" style={{ width: "16%" }}>
                    Page
                  </th>
                  <th scope="col" style={{ width: "12%", textAlign: "right" }}>
                    Edit
                  </th>
                </tr>
              </thead>
              <tbody>
                {props.speakers.map((speaker) => {
                  const name = speaker.name || "Unnamed speaker";
                  return (
                    <tr key={speaker.id} aria-current={speaker.id === props.editingId ? "true" : undefined}>
                      <th scope="row">
                        <div>
                          <div className="row-title">{name}</div>
                          {speaker.role ? <div className="ss-cell">{speaker.role}</div> : null}
                        </div>
                      </th>
                      <td>
                        <div className="ss-cell">
                          {speaker.talks} {speaker.talks === 1 ? "talk" : "talks"}
                        </div>
                      </td>
                      <td>
                        <div className="cell-text">{speaker.next}</div>
                      </td>
                      <td>
                        <span className={PILL[speaker.status]}>{STATUS_LABEL[speaker.status]}</span>
                        {speaker.waitingForYou ? <div className="row-note">The speaker sent details</div> : null}
                      </td>
                      <td>
                        <div className="ss-actions">
                          <Link href={`${base}/${speaker.id}`} className="iconbtn" aria-label={`Edit ${name}`}>
                            <Pencil />
                          </Link>
                          <button
                            type="button"
                            className="iconbtn"
                            disabled={pending}
                            aria-label={`Remove ${name}`}
                            onClick={() => {
                              if (!window.confirm(`Remove ${name}? Their page is taken down and they are detached from every meeting. People who asked through the page stay on your board.`)) return;
                              run(
                                () => removeSpeakerAction(props.slug, speaker.id),
                                () => {
                                  if (speaker.id === props.editingId) router.push(base);
                                },
                              );
                            }}
                          >
                            <Cross />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="ss-past">
          <SwitchRow
            last
            label="Show past speakers"
            note="Your Speakers page includes a button below those coming up so visitors can open past speakers. Turn it off to show only the speakers coming up."
            checked={props.showPast}
            onChange={async (next) => {
              const result = await setShowPastAction(props.slug, next);
              if (result.ok) router.refresh();
              return result.ok ? { ok: true } : { ok: false, message: result.message ?? "That could not be saved. Try again." };
            }}
          />
          <a className="ss-link" href={props.listUrl} target="_blank" rel="noopener">
            See your Speakers page<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </div>
      </section>

      {props.children}

      <Sheet
        open={adding}
        title="Add a speaker"
        onClose={() => {
          setAdding(false);
          setNameError("");
        }}
      >
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim()) {
              setNameError("Enter the speaker's name.");
              return;
            }
            start(async () => {
              const result = await addSpeakerAction(props.slug, name);
              if (!result.ok || !result.id) {
                setNameError(result.errors?.name ?? result.message ?? "That could not be saved. Try again.");
                return;
              }
              setAdding(false);
              setName("");
              router.push(`${base}/${result.id}`);
            });
          }}
        >
          <p className="help">Start with the name. You fill in the rest of the page next.</p>
          <div className="ss-gap">
            <label className="lbl" htmlFor="add-name">
              Speaker name
            </label>
            <input
              id="add-name"
              className="field"
              type="text"
              maxLength={160}
              autoComplete="off"
              value={name}
              onChange={(event) => setName(event.target.value)}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? "add-name-error" : undefined}
            />
            {nameError ? (
              <p className="form-error" id="add-name-error">
                {nameError}
              </p>
            ) : null}
          </div>
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Adding" : "Add a speaker"}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
