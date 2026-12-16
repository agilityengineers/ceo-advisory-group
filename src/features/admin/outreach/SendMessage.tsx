"use client";

import { useState, useTransition } from "react";
import { SendIcon } from "@/features/add-ons/icons";
import { previewSendAction, sendOutreachAction, sendTestAction } from "./actions";
import { AUDIENCE_CHOICES, KIND_LABEL, STAGE_LABEL, type MessageDraft, type OutreachKind } from "./rules";
import { Sheet } from "./Sheet";
import type { SendPreview } from "./store";
import type { ChairRowView } from "./types";

export type Audience = "joined" | "feedback" | "picked";

export type MessageState = {
  kind: OutreachKind;
  drafts: Record<OutreachKind, MessageDraft>;
  invite: string;
  picked: string[];
  to: { feedback: Audience; addon: Audience };
  addOnId: string | null;
};

const KINDS: OutreachKind[] = ["invitation", "feedback", "addon"];

/** Choosing chairs from the list, for "Chairs I pick from the list" and for reminders. */
function Picker(props: { chairs: ChairRowView[]; picked: string[]; onChange: (picked: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const chosen = props.chairs.filter((chair) => props.picked.includes(chair.id));
  return (
    <div className="co-picked">
      <div className="lbl" id="co-picked-label">
        Chairs you picked
      </div>
      {chosen.length === 0 ? (
        <p className="help" style={{ marginTop: 0 }}>
          None yet.
        </p>
      ) : (
        <ul className="co-chips" aria-labelledby="co-picked-label">
          {chosen.map((chair) => (
            <li key={chair.id} className="co-chip">
              <span>{chair.title}</span>
              <button
                type="button"
                className="co-chip-x"
                aria-label={`Take ${chair.title} off`}
                onClick={() => props.onChange(props.picked.filter((id) => id !== chair.id))}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn btn-small" onClick={() => setOpen(true)}>
        Pick chairs from the list
      </button>
      <Sheet open={open} title="Pick chairs from the list" onClose={() => setOpen(false)}>
        {props.chairs.length === 0 ? (
          <p className="prose">There are no chairs on your list yet.</p>
        ) : (
          <fieldset className="co-fieldset">
            <legend className="sr-only">Chairs</legend>
            <ul className="co-pick-list">
              {props.chairs.map((chair) => (
                <li key={chair.id}>
                  <label className="co-pick">
                    <input
                      type="checkbox"
                      checked={props.picked.includes(chair.id)}
                      disabled={chair.unsubscribed}
                      onChange={(event) =>
                        props.onChange(event.target.checked ? [...props.picked, chair.id] : props.picked.filter((id) => id !== chair.id))
                      }
                    />
                    <span>
                      <span className="co-pick-name">{chair.title}</span>
                      <span className="co-pick-note">
                        {STAGE_LABEL[chair.stage]}
                        {chair.unsubscribed ? ", unsubscribed" : ""}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </Sheet>
    </div>
  );
}

/** Send a message: the kind, who it goes to, the wording, then Review and send. */
export function SendMessage(props: {
  chairs: ChairRowView[];
  addOns: { id: string; name: string }[];
  state: MessageState;
  setState: (change: (current: MessageState) => MessageState) => void;
  pickKind: (kind: OutreachKind) => void;
  pickAddOn: (id: string) => void;
}) {
  const { state, setState } = props;
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  const [review, setReview] = useState<SendPreview | null>(null);
  const draft = state.drafts[state.kind];
  const to = state.kind === "invitation" ? "picked" : state.to[state.kind];

  const payload = () => ({
    kind: state.kind,
    subject: draft.subject,
    body: draft.body,
    invite: state.kind === "invitation" ? state.invite : "",
    to,
    picked: to === "picked" ? state.picked : [],
    addOnId: state.kind === "addon" ? state.addOnId : null,
  });
  const setDraft = (change: Partial<MessageDraft>) =>
    setState((current) => ({ ...current, drafts: { ...current.drafts, [current.kind]: { ...current.drafts[current.kind], ...change } } }));

  const reviewIt = () =>
    startTransition(async () => {
      setSaid(null);
      const result = await previewSendAction(payload());
      if (result.ok && result.data) setReview(result.data);
      else setSaid({ ok: false, message: result.ok ? "Something went wrong." : result.message });
    });
  const sendIt = () =>
    startTransition(async () => {
      const result = await sendOutreachAction(payload());
      setReview(null);
      if (!result.ok || !result.data) {
        setSaid({ ok: false, message: result.ok ? "Something went wrong." : result.message });
        return;
      }
      const report = result.data;
      const parts = [`Sent to ${report.sent === 1 ? "1 chair" : `${report.sent} chairs`}.`];
      if (report.skipped > 0) parts.push(`Skipped ${report.skipped} who unsubscribed.`);
      if (report.failed > 0) {
        parts.push(`${report.failed === 1 ? "1 could not be sent" : `${report.failed} could not be sent`}. ${report.problems.length > 0 ? `Reason: ${report.problems.join(" ")}` : ""} Fix that, then send to those chairs again.`.replace(/\s+/g, " "));
      }
      if (report.added > 0) parts.push(`${report.added === 1 ? "1 new chair is" : `${report.added} new chairs are`} on your list at Invited.`);
      // When nothing went at all, say only what went wrong.
      setSaid({ ok: report.failed === 0, message: report.sent === 0 && report.failed > 0 ? parts.slice(1).join(" ") : parts.join(" ") });
      setState((current) => ({ ...current, invite: "", picked: [] }));
    });
  const testIt = () =>
    startTransition(async () => {
      const result = await sendTestAction(payload());
      setSaid({ ok: result.ok, message: result.ok ? (result.message ?? "Sent.") : result.message });
    });

  const select = (id: string, label: string, value: string, options: { value: string; label: string }[], onChange: (value: string) => void, wide = false) => (
    <div className={wide ? "co-field co-field-wide" : "co-field"}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <select id={id} className="field" value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <section className="card co-message" id="message" aria-labelledby="ms-h">
      <h2 className="h2" id="ms-h">
        Send a message
      </h2>
      <p className="help">Pick the kind of message. Each one starts from wording you can change. Words in [brackets] are filled in for each chair when it is sent.</p>
      <div role="group" aria-label="Kind of message" className="co-kinds">
        {KINDS.map((kind) => (
          <button key={kind} type="button" className="co-kind" aria-pressed={state.kind === kind} onClick={() => props.pickKind(kind)}>
            {KIND_LABEL[kind]}
          </button>
        ))}
      </div>

      {state.kind === "invitation" ? (
        <div style={{ marginTop: 16 }}>
          <label className="lbl" htmlFor="inv-to">
            Chairs to invite
          </label>
          <textarea
            id="inv-to"
            className="field"
            rows={3}
            placeholder="One email address per line"
            style={{ resize: "vertical" }}
            value={state.invite}
            onChange={(event) => setState((current) => ({ ...current, invite: event.target.value }))}
          />
          <p className="help">Or use Import a list above to bring in a spreadsheet of names and email addresses.</p>
          {state.picked.length > 0 ? <Picker chairs={props.chairs} picked={state.picked} onChange={(picked) => setState((current) => ({ ...current, picked }))} /> : null}
        </div>
      ) : null}

      {state.kind === "feedback" ? (
        <div className="co-fields">
          {select("fb-to", "Send to", state.to.feedback, AUDIENCE_CHOICES.feedback, (value) => setState((current) => ({ ...current, to: { ...current.to, feedback: value as Audience } })), true)}
        </div>
      ) : null}

      {state.kind === "addon" ? (
        <div className="co-fields">
          {select(
            "br-which",
            "Add-on to introduce",
            state.addOnId ?? "",
            props.addOns.map((addOn) => ({ value: addOn.id, label: addOn.name })),
            props.pickAddOn,
          )}
          {select("br-to", "Send to", state.to.addon, AUDIENCE_CHOICES.addon, (value) => setState((current) => ({ ...current, to: { ...current.to, addon: value as Audience } })))}
        </div>
      ) : null}

      {state.kind !== "invitation" && to === "picked" ? (
        <Picker chairs={props.chairs} picked={state.picked} onChange={(picked) => setState((current) => ({ ...current, picked }))} />
      ) : null}

      <div className="co-msg">
        <div className="co-msg-head">
          <label className="co-msg-label" htmlFor="msg-subject">
            Subject
          </label>
          <input id="msg-subject" className="co-msg-subject" type="text" maxLength={200} value={draft.subject} onChange={(event) => setDraft({ subject: event.target.value })} />
        </div>
        <div className="co-msg-body">
          <label className="sr-only" htmlFor="msg-body">
            Message
          </label>
          <textarea id="msg-body" className="co-msg-text" rows={14} maxLength={10_000} value={draft.body} onChange={(event) => setDraft({ body: event.target.value })} />
        </div>
      </div>

      <div className="co-send-row">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={reviewIt}>
          <SendIcon /> Review and send
        </button>
        <button type="button" className="btn" disabled={pending} onClick={testIt}>
          Send a test to myself
        </button>
      </div>
      <p role="status" className={said ? (said.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {said?.message ?? ""}
      </p>
      <p className="help" style={{ marginTop: 12 }}>
        Every message carries an unsubscribe link. A chair who unsubscribes stays on your list and gets no more outreach.
      </p>

      <Sheet open={review !== null} title="Review and send" onClose={() => setReview(null)} wide>
        {review ? (
          <>
            <p className="prose">
              This {KIND_LABEL[state.kind].toLowerCase()} goes to <strong>{review.count === 1 ? "1 chair" : `${review.count} chairs`}</strong>, one message each.
              {review.unsubscribed > 0 ? ` ${review.unsubscribed === 1 ? "1 chair who unsubscribed is" : `${review.unsubscribed} chairs who unsubscribed are`} left out.` : ""}
            </p>
            {review.invalid.length > 0 ? (
              <p className="prose">These lines are not email addresses and are left out: {review.invalid.join(", ")}</p>
            ) : null}
            <div className="lbl" style={{ marginTop: 16 }}>
              As {review.example.to} gets it
            </div>
            <div className="co-msg co-msg-example">
              <div className="co-msg-head">
                <div className="co-msg-label">Subject</div>
                <div className="co-msg-subject-text">{review.example.subject}</div>
              </div>
              <div className="co-msg-body co-msg-plain">{review.example.text}</div>
            </div>
            <p className="help">Each chair gets their own links.</p>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setReview(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" disabled={pending} onClick={sendIt}>
                {pending ? "Sending" : `Send to ${review.count === 1 ? "1 chair" : `${review.count} chairs`}`}
              </button>
            </div>
          </>
        ) : null}
      </Sheet>
    </section>
  );
}
