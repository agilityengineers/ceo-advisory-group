"use client";

import { useRef, useState, useTransition } from "react";
import { MoreIcon, PlusIcon, UploadIcon } from "@/features/add-ons/icons";
import { addChairAction, importChairsAction, removeChairAction, setStageAction, unsubscribeChairAction } from "./actions";
import { NEXT_STEP, STAGE_LABEL, STAGE_ORDER, type OutreachKind } from "./rules";
import { Sheet } from "./Sheet";
import type { ChairRowView } from "./types";
import type { ImportReport } from "./store";

function StagePill({ stage }: { stage: ChairRowView["stage"] }) {
  return <span className={stage === "invited" ? "pill pill-warn" : "pill co-pill-blue"}>{STAGE_LABEL[stage]}</span>;
}

function AddChair({ onDone }: { onDone: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const field = (name: string, label: string, type = "text", extra: Record<string, unknown> = {}) => (
    <div className={name === "name" || name === "email" ? "wide" : undefined}>
      <label className="lbl" htmlFor={`co-add-${name}`}>
        {label}
      </label>
      <input
        id={`co-add-${name}`}
        name={name}
        type={type}
        className="field"
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `co-add-${name}-error` : undefined}
        {...extra}
      />
      {errors[name] ? (
        <p className="form-error" id={`co-add-${name}-error`}>
          {errors[name]}
        </p>
      ) : null}
    </div>
  );
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <PlusIcon /> Add a chair
      </button>
      <Sheet open={open} title="Add a chair" onClose={() => setOpen(false)}>
        <p className="help">They join your list at Invited. Send them an invitation from Send a message.</p>
        <form
          ref={form}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            startTransition(async () => {
              const result = await addChairAction(data);
              if (result.ok) {
                setErrors({});
                setMessage("");
                form.current?.reset();
                setOpen(false);
                onDone(result.message ?? "Added.");
              } else {
                setErrors(result.errors ?? {});
                setMessage(result.errors ? "" : result.message);
              }
            });
          }}
        >
          <div className="form-grid" style={{ marginTop: 16 }}>
            {field("name", "Name", "text", { maxLength: 120, autoComplete: "off", required: true })}
            {field("email", "Email address", "email", { maxLength: 254, autoComplete: "off", required: true, placeholder: "name@company.com" })}
            {field("city", "City", "text", { maxLength: 80, autoComplete: "off" })}
            {field("state", "State", "text", { maxLength: 80, autoComplete: "off" })}
          </div>
          {message ? (
            <div role="alert" className="notice notice-error">
              {message}
            </div>
          ) : null}
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Adding" : "Add chair"}
            </button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

function ImportList({ onDone }: { onDone: (message: string) => void }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState("");
  const [report, setReport] = useState<ImportReport | null>(null);
  const close = () => {
    setOpen(false);
    setReport(null);
    setProblem("");
  };
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        <UploadIcon /> Import a list
      </button>
      <Sheet open={open} title="Import a list" onClose={close}>
        <p className="help">
          A CSV file with each chair&apos;s name, email address, city and state, one chair a line. A header row is optional. Up to 2,000 chairs
          and 1 MB. Chairs already on your list are left as they are.
        </p>
        {report ? (
          <div role="status">
            <p className="notice">
              {report.added === 1 ? "Added 1 chair." : `Added ${report.added} chairs.`}
              {report.skipped.length > 0 ? ` Skipped ${report.skipped.length}.` : ""}
            </p>
            {report.skipped.length > 0 ? (
              <ul className="co-skipped" aria-label="Lines skipped">
                {report.skipped.slice(0, 50).map((line) => (
                  <li key={`${line.line}-${line.reason}`}>
                    Line {line.line} {line.reason}.
                  </li>
                ))}
                {report.skipped.length > 50 ? <li>And {report.skipped.length - 50} more.</li> : null}
              </ul>
            ) : null}
            <div className="sheet-actions">
              <button type="button" className="btn btn-primary" onClick={close}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              startTransition(async () => {
                const result = await importChairsAction(data);
                if (result.ok && result.data) {
                  setProblem("");
                  setReport(result.data);
                  onDone(`Imported a list: ${result.data.added} added, ${result.data.skipped.length} skipped.`);
                } else setProblem(result.ok ? "" : result.message);
              });
            }}
          >
            <div style={{ marginTop: 16 }}>
              <label className="lbl" htmlFor="co-import-file">
                CSV file
              </label>
              <input id="co-import-file" name="file" type="file" accept=".csv,text/csv" required className="co-file" />
            </div>
            {problem ? (
              <div role="alert" className="notice notice-error">
                {problem}
              </div>
            ) : null}
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {pending ? "Importing" : "Import"}
              </button>
            </div>
          </form>
        )}
      </Sheet>
    </>
  );
}

function MoreSheet({ chair, onClose, onDone }: { chair: ChairRowView | null; onClose: () => void; onDone: (message: string) => void }) {
  const [pending, startTransition] = useTransition();
  const [problem, setProblem] = useState("");
  const run = (work: () => Promise<{ ok: boolean; message?: string }>, done: string) =>
    startTransition(async () => {
      const result = await work();
      if (result.ok) {
        setProblem("");
        onClose();
        onDone(done);
      } else setProblem(result.message ?? "Something went wrong.");
    });
  return (
    <Sheet open={chair !== null} title={chair ? `More for ${chair.title}` : "More"} onClose={onClose}>
      {chair ? (
        <>
          <fieldset className="co-fieldset">
            <legend className="lbl">Change the stage by hand</legend>
            <p className="help" style={{ marginTop: 0 }}>
              It stays at the stage you choose until they move on past it themselves.
            </p>
            <div className="co-stage-choices">
              {STAGE_ORDER.map((stage) => (
                <button
                  key={stage}
                  type="button"
                  className="btn"
                  aria-pressed={chair.stage === stage}
                  disabled={pending}
                  onClick={() => run(() => setStageAction(chair.id, stage), `${chair.title} is now at ${STAGE_LABEL[stage]}.`)}
                >
                  {STAGE_LABEL[stage]}
                </button>
              ))}
            </div>
          </fieldset>
          <div className="co-more-row">
            {chair.unsubscribed ? (
              <p className="help" style={{ margin: 0 }}>
                Unsubscribed. They get no more outreach.
              </p>
            ) : (
              <button type="button" className="btn" disabled={pending} onClick={() => run(() => unsubscribeChairAction(chair.id), `${chair.title} is unsubscribed.`)}>
                Unsubscribe
              </button>
            )}
            <button
              type="button"
              className="btn co-danger"
              disabled={pending}
              onClick={() => {
                if (!window.confirm(`Remove ${chair.title} from your list? Their messages and links go with them.`)) return;
                run(() => removeChairAction(chair.id), `${chair.title} was removed from your list.`);
              }}
            >
              Remove from list
            </button>
          </div>
          {problem ? (
            <div role="alert" className="notice notice-error">
              {problem}
            </div>
          ) : null}
          <div className="sheet-actions">
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        </>
      ) : null}
    </Sheet>
  );
}

/** The Chairs card: the list, where each chair stands, and the next step for each. */
export function ChairsCard(props: { chairs: ChairRowView[]; onNextStep: (kind: OutreachKind, chairId: string) => void }) {
  const [said, setSaid] = useState("");
  const [more, setMore] = useState<string | null>(null);
  const moreChair = props.chairs.find((chair) => chair.id === more) ?? null;
  return (
    <section className="card co-chairs" aria-labelledby="ch-h">
      <div className="co-card-head">
        <div style={{ minWidth: 0 }}>
          <h2 className="h2" id="ch-h">
            Chairs
          </h2>
          <p className="help">
            A chair moves to the next stage on their own: when they sign in, or when they answer your questions. Use the More button to change a stage by hand.
          </p>
        </div>
        <div className="co-buttons">
          <ImportList onDone={setSaid} />
          <AddChair onDone={setSaid} />
        </div>
      </div>
      <p role="status" className={said ? "notice" : "sr-only"}>
        {said}
      </p>
      <div className="t-scroll">
        <table className="t" style={{ minWidth: 860 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "27%" }}>
                Chair
              </th>
              <th scope="col" style={{ width: "14%" }}>
                Stage
              </th>
              <th scope="col" style={{ width: "20%" }}>
                Last message
              </th>
              <th scope="col" style={{ width: "17%" }}>
                Add-ons introduced
              </th>
              <th scope="col" style={{ width: "22%", textAlign: "right" }}>
                Next step
              </th>
            </tr>
          </thead>
          <tbody>
            {props.chairs.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <p className="cell-text" style={{ margin: 0 }}>
                    No chairs on your list yet. Add a chair, import a list, or type addresses into Chairs to invite below.
                  </p>
                </td>
              </tr>
            ) : null}
            {props.chairs.map((chair) => {
              const step = NEXT_STEP[chair.stage];
              return (
                <tr key={chair.id} data-chair={chair.title}>
                  <th scope="row">
                    <div className="row-title">{chair.title}</div>
                    {chair.sub ? <div className="co-sub">{chair.sub}</div> : null}
                  </th>
                  <td>
                    <div className="co-pills">
                      <StagePill stage={chair.stage} />
                      {chair.unsubscribed ? <span className="pill">Unsubscribed</span> : null}
                    </div>
                  </td>
                  <td>
                    <div className="cell-text">{chair.lastMessage ?? "None yet"}</div>
                  </td>
                  <td>
                    <div className="cell-text">{chair.addOns.length > 0 ? chair.addOns.join(", ") : "None yet"}</div>
                  </td>
                  <td>
                    <div className="co-next">
                      {chair.unsubscribed ? null : (
                        <a href="#message" className="btn co-step" onClick={() => props.onNextStep(step.kind, chair.id)} aria-describedby={undefined}>
                          {step.label}
                          <span className="sr-only"> to {chair.title}</span>
                        </a>
                      )}
                      <button type="button" className="iconbtn" aria-label={`More for ${chair.title}`} onClick={() => setMore(chair.id)}>
                        <MoreIcon />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <MoreSheet chair={moreChair} onClose={() => setMore(null)} onDone={setSaid} />
    </section>
  );
}
