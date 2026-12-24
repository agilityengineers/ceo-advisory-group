"use client";

import { useOptimistic, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { PlusIcon } from "@/features/add-ons/icons";
import {
  ALWAYS_ASKED,
  GROUP_TYPE_MAX,
  hasChoices,
  KIND_LABEL,
  QUESTION_LIMITS,
  type FormChange,
  type GroupType,
  type QuestionInput,
  type QuestionKind,
  type StoredQuestion,
} from "@/features/dashboard-landing/invitation";
import { Switch, type SwitchResult } from "@/ui/Switch";
import { changeInvitationAction, type DashboardResult } from "./actions";
import type { InvitationEdit } from "./invitation";
import { Arrows, useOrder } from "./order";
import type { DashboardView } from "./rules";

/**
 * The Invitation form tab. Design file: SuperAdminInviteForm.dc.html.
 * There is no draft here: the form asks what is saved from then on.
 */
const NO_ANSWER: DashboardResult = { ok: false, message: "That could not be saved. Check your connection and try again." };
type Said = { about: string; result: DashboardResult } | null;
type Send = (change: FormChange) => Promise<DashboardResult>;

export function InvitationFormTab({ dashboard, form }: { dashboard: DashboardView; form: InvitationEdit }) {
  const [said, setSaid] = useState<Said>(null);
  const send: Send = (change) => changeInvitationAction(dashboard.id, change).catch(() => NO_ANSWER);
  const say = (about: string, result: DashboardResult) => setSaid({ about, result });
  const note = (about: string) => (
    <div role="status">{said?.about === about ? <div className={said.result.ok ? "notice" : "notice notice-error"}>{said.result.message}</div> : null}</div>
  );
  return (
    <>
      <section className="card db-card" aria-labelledby="db-always">
        <h2 className="h2" id="db-always">
          Always asked
        </h2>
        <p className="help db-help">These four are on every dashboard&apos;s form and cannot be switched off. They are what an invitation needs.</p>
        <ul className="db-chips">
          {ALWAYS_ASKED.map((label) => (
            <li key={label}>{label}</li>
          ))}
        </ul>
      </section>
      <Questions dashboard={dashboard} form={form} send={send} say={say} note={note("questions")} />
      <GroupTypes types={form.types} send={send} say={say} note={note("types")} />
    </>
  );
}

/** A switch that says why when the server refuses, and nothing when it saved. */
const switched = async (work: Promise<DashboardResult>): Promise<SwitchResult> => {
  const result = await work;
  return result.ok ? { ok: true } : { ok: false, message: result.message };
};

/* ------------------------------------------------------------------ the questions */

function Questions({ dashboard, form, send, say, note }: { dashboard: DashboardView; form: InvitationEdit; send: Send; say: (about: string, result: DashboardResult) => void; note: ReactNode }) {
  const [questions, showOrder] = useOptimistic(form.questions, (list, ids: string[]) => ids.flatMap((id) => list.filter((one) => one.id === id)));
  const [, startTransition] = useTransition();
  /** The question open in the form below, or null while it adds a new one. */
  const [editing, setEditing] = useState<StoredQuestion | null>(null);
  /** Made afresh after each save, so its boxes are empty again. */
  const [round, setRound] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const items = questions.map(({ id, label }) => ({ id, name: label }));
  const { attach, move, spoken } = useOrder(items, (ids) =>
    startTransition(async () => {
      showOrder(ids);
      const result = await send({ kind: "order", ids });
      if (!result.ok) say("questions", result);
    }),
  );

  const close = () => {
    setEditing(null);
    setRound((n) => n + 1);
  };
  function edit(question: StoredQuestion) {
    setEditing(question);
    setRound((n) => n + 1);
    // Once the form holds the question.
    requestAnimationFrame(() => panel.current?.querySelector<HTMLInputElement>("input")?.focus());
  }

  return (
    <section className="card db-card" aria-labelledby="db-questions">
      <h2 className="h2" id="db-questions">
        Questions for {dashboard.name}
      </h2>
      <p className="help db-help">
        Asked after the four above, in this order. Each dashboard keeps its own list, so a Speaker Dashboard can ask different things. Changing a question never changes a
        request already sent.
      </p>
      <div className="t-scroll">
        <table className="t db-table" style={{ minWidth: 760 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "36%" }}>
                Question
              </th>
              <th scope="col" style={{ width: "20%" }}>
                Kind of answer
              </th>
              <th scope="col" style={{ width: "12%" }}>
                Must answer
              </th>
              <th scope="col" style={{ width: "10%" }}>
                Ask it
              </th>
              <th scope="col" style={{ width: "22%" }}>
                <span className="sr-only">Move or edit</span>
              </th>
            </tr>
          </thead>
          <tbody ref={attach}>
            {questions.map((question, index) => (
              <tr key={question.id}>
                <th scope="row">
                  <div className="row-title">{question.label}</div>
                  {question.purpose === "group_types" ? <div className="row-note">From Group types, below</div> : null}
                </th>
                <td>{KIND_LABEL[question.kind]}</td>
                <td>
                  <Switch label={`Must answer: ${question.label}`} checked={question.required} onChange={(on) => switched(send({ kind: "switch", id: question.id, what: "required", on }))} />
                </td>
                <td>
                  <Switch label={`Ask: ${question.label}`} checked={question.asked} onChange={(on) => switched(send({ kind: "switch", id: question.id, what: "asked", on }))} />
                </td>
                <td>
                  <span className="db-row-tools">
                    <Arrows item={items[index]} index={index} count={items.length} move={move} />
                    <button type="button" className="btn" aria-label={`Edit ${question.label}`} onClick={() => edit(question)}>
                      Edit
                    </button>
                  </span>
                </td>
              </tr>
            ))}
            {questions.length === 0 ? (
              <tr>
                <td colSpan={5}>The form asks only the four above.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div className="sr-only" role="status">
        {spoken}
      </div>
      <CopyQuestions others={form.others} send={send} onDone={(result) => say("questions", result)} />
      <div className="db-add" ref={panel}>
        <QuestionForm
          key={round}
          question={editing}
          send={send}
          onCancel={close}
          onSaved={(result) => {
            say("questions", result);
            close();
          }}
        />
      </div>
      {note}
    </section>
  );
}

function QuestionForm({ question, send, onCancel, onSaved }: { question: StoredQuestion | null; send: Send; onCancel: () => void; onSaved: (result: DashboardResult) => void }) {
  const [kind, setKind] = useState<QuestionKind>(question?.kind ?? "short");
  const [required, setRequired] = useState(question?.required ?? false);
  const [other, setOther] = useState(question ? question.hasOther : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const [pending, startTransition] = useTransition();
  const fromTypes = question?.purpose === "group_types";
  const listed = hasChoices(kind) && !fromTypes;

  const work = (change: FormChange) =>
    startTransition(async () => {
      const result = await send(change);
      if (result.ok) return onSaved(result);
      setErrors(result.errors ?? {});
      setProblem(result.errors ? "" : result.message);
    });
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input: QuestionInput = { label: String(data.get("label") ?? ""), kind, choices: listed ? String(data.get("choices") ?? "") : "", hasOther: listed && other, required };
    work(question ? { kind: "save", id: question.id, question: input } : { kind: "add", question: input });
  }
  const error = (name: string) =>
    errors[name] ? (
      <p className="form-error" role="alert" id={`db-q-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const marked = (name: string) => ({ "aria-invalid": errors[name] ? (true as const) : undefined, "aria-describedby": errors[name] ? `db-q-${name}-error` : undefined });

  return (
    <form noValidate onSubmit={save} aria-labelledby="db-q-title">
      <h3 className="row-title" id="db-q-title">
        {question ? "Edit the question" : "Add a question"}
      </h3>
      <div className="db-fields db-fields-close">
        <div>
          <label className="lbl" htmlFor="db-q-label">
            Question
          </label>
          <input id="db-q-label" name="label" className="field" type="text" placeholder="What visitors read" maxLength={QUESTION_LIMITS.label} defaultValue={question?.label ?? ""} {...marked("label")} />
          {error("label")}
        </div>
        <div>
          <label className="lbl" htmlFor="db-q-kind">
            Kind of answer
          </label>
          {/* The platform itself reads the answers to three questions, so their kind stays. */}
          <select id="db-q-kind" className="field" value={kind} disabled={question !== null && question.purpose !== null} onChange={(event) => setKind(event.target.value as QuestionKind)} {...marked("kind")}>
            {Object.entries(KIND_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          {error("kind")}
        </div>
      </div>
      {fromTypes ? (
        <p className="help">Its choices are the ones under Group types, below.</p>
      ) : (
        <div style={{ marginTop: 16 }}>
          <label className="lbl" htmlFor="db-q-choices">
            Choices, one on each line
          </label>
          <textarea
            id="db-q-choices"
            name="choices"
            className="field"
            rows={3}
            placeholder="Only for Choose one and Tick all that apply"
            style={{ resize: "vertical" }}
            disabled={!listed}
            defaultValue={question?.choices.join("\n") ?? ""}
            {...marked("choices")}
          />
          {error("choices")}
        </div>
      )}
      <div className="db-add-foot">
        <span className="db-switch-label">
          <Switch
            label={question ? "Must answer this question" : "Must answer the new question"}
            checked={required}
            onChange={async (on) => {
              setRequired(on);
              return { ok: true };
            }}
          />
          Must answer
        </span>
        {fromTypes ? null : (
          <span className="db-switch-label">
            <Switch
              label={question ? "Add an Other box to this question" : "Add an Other box to the new question"}
              checked={other}
              onChange={async (on) => {
                setOther(on);
                return { ok: true };
              }}
            />
            Add &quot;Other&quot; with a box for their own
          </span>
        )}
        <span className="db-add-buttons">
          {question ? (
            <button type="button" className="btn" disabled={pending} onClick={() => work({ kind: "remove", id: question.id })}>
              Remove question
            </button>
          ) : null}
          <button type="button" className="btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Saving" : "Save question"}
          </button>
        </span>
      </div>
      {problem ? (
        <div role="alert" className="notice notice-error">
          {problem}
        </div>
      ) : null}
    </form>
  );
}

function CopyQuestions({ others, send, onDone }: { others: InvitationEdit["others"]; send: Send; onDone: (result: DashboardResult) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(others[0]?.id ?? "");
  const [pending, startTransition] = useTransition();
  return (
    <div className="db-actions">
      <button type="button" className="btn" aria-expanded={open} aria-controls="db-copy" onClick={() => setOpen(!open)}>
        Copy questions from another dashboard
      </button>
      <span id="db-copy" className="db-copy" hidden={!open}>
        {others.length === 0 ? (
          "No other dashboard has questions yet."
        ) : (
          <>
            <select className="field" aria-label="Dashboard to copy from" value={from} onChange={(event) => setFrom(event.target.value)}>
              {others.map((other) => (
                <option key={other.id} value={other.id}>
                  {other.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn btn-primary"
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  const result = await send({ kind: "copy", from });
                  onDone(result);
                  if (result.ok) setOpen(false);
                })
              }
            >
              Copy them here
            </button>
          </>
        )}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ Group types */

function GroupTypes({ types, send, say, note }: { types: GroupType[]; send: Send; say: (about: string, result: DashboardResult) => void; note: ReactNode }) {
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <section className="card db-card" aria-labelledby="db-types">
      <h2 className="h2" id="db-types">
        Group types
      </h2>
      <p className="help db-help">
        The choices under &quot;What type of group do you have?&quot;. They start from the meeting types the platform already keeps, so the two lists never drift apart.
        &quot;Name visitors see&quot; is what the form prints: the page never names the organization. All are on to start with: switch one off to take it off the form. Add your
        own for a group type that is not a meeting type.
      </p>
      <div className="t-scroll">
        <table className="t db-table" style={{ minWidth: 620 }}>
          <thead>
            <tr>
              <th scope="col" style={{ width: "38%" }}>
                Meeting type on the platform
              </th>
              <th scope="col" style={{ width: "44%" }}>
                Name visitors see
              </th>
              <th scope="col" style={{ width: "18%" }}>
                Offer it
              </th>
            </tr>
          </thead>
          <tbody>
            {types.map((type) => (
              <tr key={type.key}>
                <th scope="row">
                  <div className="row-title">{type.program ?? type.name}</div>
                  {type.from === "other" ? <div className="row-note">Opens a box for their own answer.</div> : null}
                  {type.from === "own" ? <div className="row-note">Added by you. Not a meeting type.</div> : null}
                </th>
                <td>{type.from === "other" ? <span className="row-note">Other</span> : <TypeName key={type.name} type={type} send={send} onSaved={(result) => say("types", result)} />}</td>
                <td>
                  <span className="db-row-tools">
                    <Switch label={`Offer ${type.name}`} checked={type.offered} onChange={(on) => switched(send({ kind: "offer", key: type.key, on }))} />
                    {type.from === "own" ? (
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Remove ${type.name}`}
                        disabled={pending}
                        onClick={() => startTransition(async () => say("types", await send({ kind: "removeType", key: type.key })))}
                      >
                        Remove
                      </button>
                    ) : null}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {adding ? (
        <form
          className="db-type-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const name = String(new FormData(event.currentTarget).get("name") ?? "");
            startTransition(async () => {
              const result = await send({ kind: "addType", name });
              if (!result.ok) return setError(result.message);
              setError("");
              setAdding(false);
              say("types", result);
            });
          }}
        >
          <div>
            <label className="lbl" htmlFor="db-type-name">
              Name visitors see
            </label>
            <input id="db-type-name" name="name" className="field" type="text" maxLength={GROUP_TYPE_MAX} autoFocus aria-invalid={error ? true : undefined} aria-describedby={error ? "db-type-error" : undefined} />
            {error ? (
              <p className="form-error" role="alert" id="db-type-error">
                {error}
              </p>
            ) : null}
          </div>
          <span className="db-draft-buttons">
            <button
              type="button"
              className="btn"
              onClick={() => {
                setAdding(false);
                setError("");
              }}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              Save group type
            </button>
          </span>
        </form>
      ) : (
        <div className="db-actions">
          <button type="button" className="btn" onClick={() => setAdding(true)}>
            <PlusIcon /> Add a group type
          </button>
        </div>
      )}
      {note}
    </section>
  );
}

/** "Name visitors see": saved when you leave the box or press Enter. */
function TypeName({ type, send, onSaved }: { type: GroupType; send: Send; onSaved: (result: DashboardResult) => void }) {
  const [error, setError] = useState("");
  const [name, setName] = useState(type.name);
  const id = `db-type-${type.key}`;
  async function save() {
    if (name.replace(/\s+/g, " ").trim() === type.name) return setError("");
    const result = await send({ kind: "nameType", key: type.key, name });
    setError(result.ok ? "" : result.message);
    if (result.ok) onSaved(result);
  }
  return (
    <>
      <input
        id={id}
        className="field"
        type="text"
        maxLength={GROUP_TYPE_MAX}
        value={name}
        aria-label={`Name visitors see for ${type.program ?? type.name}`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onChange={(event) => setName(event.target.value)}
        onBlur={() => void save()}
        onKeyDown={(event) => {
          if (event.key === "Enter") void save();
        }}
      />
      {error ? (
        <p className="form-error" role="alert" id={`${id}-error`}>
          {error}
        </p>
      ) : null}
    </>
  );
}
