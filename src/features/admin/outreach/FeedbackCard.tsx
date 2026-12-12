"use client";

import { useRef, useState, useTransition } from "react";
import { CloseIcon, PlusIcon } from "@/features/add-ons/icons";
import { saveQuestionsAction } from "./actions";
import { QUESTION_LIMITS } from "./rules";
import { Sheet } from "./Sheet";
import type { AnswerView } from "./types";

/** Feedback questions: edit, remove and add them, then save. See answers shows what chairs said. */
export function FeedbackCard(props: { questions: string[]; answers: AnswerView[] }) {
  const [questions, setQuestions] = useState(props.questions);
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  const [showAnswers, setShowAnswers] = useState(false);
  const list = useRef<HTMLDivElement>(null);

  const change = (next: string[]) => {
    setQuestions(next);
    setSaid(null);
  };
  return (
    <section className="card" aria-labelledby="fb-h">
      <h2 className="h2" id="fb-h">
        Feedback questions
      </h2>
      <p className="help">Sent with a feedback request. Chairs answer on a short form.</p>
      <div className="co-questions" ref={list}>
        {questions.map((question, index) => (
          <div className="co-question" key={index}>
            <input
              id={`fq${index + 1}`}
              aria-label={`Question ${index + 1}`}
              className="field"
              type="text"
              maxLength={QUESTION_LIMITS.length}
              value={question}
              onChange={(event) => change(questions.map((q, i) => (i === index ? event.target.value : q)))}
            />
            <button
              type="button"
              className="iconbtn"
              aria-label={`Remove question ${index + 1}`}
              disabled={questions.length <= QUESTION_LIMITS.min}
              onClick={() => change(questions.filter((_, i) => i !== index))}
            >
              <CloseIcon />
            </button>
          </div>
        ))}
      </div>
      <div className="co-buttons" style={{ marginTop: 12 }}>
        <button
          type="button"
          className="btn"
          disabled={questions.length >= QUESTION_LIMITS.max}
          onClick={() => {
            change([...questions, ""]);
            // The new question's box, ready to type in.
            requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>(".co-question:last-child input")?.focus());
          }}
        >
          <PlusIcon /> Add a question
        </button>
        <button type="button" className="btn" onClick={() => setShowAnswers(true)}>
          See answers
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await saveQuestionsAction(questions);
              if (result.ok && result.data) setQuestions(result.data);
              setSaid({ ok: result.ok, message: result.ok ? (result.message ?? "Saved.") : result.message });
            })
          }
        >
          {pending ? "Saving" : "Save questions"}
        </button>
      </div>
      <p role="status" className={said ? (said.ok ? "help co-ok" : "form-error") : "sr-only"}>
        {said?.message ?? ""}
      </p>

      <Sheet open={showAnswers} title="Answers" onClose={() => setShowAnswers(false)} wide>
        {props.answers.length === 0 ? (
          <p className="prose">No chair has answered yet.</p>
        ) : (
          <ul className="co-answers">
            {props.answers.map((entry) => (
              <li key={entry.chairId}>
                <h3 className="co-answer-who">
                  {entry.title} <span>{entry.date}</span>
                </h3>
                <dl>
                  {entry.pairs.map((pair, index) => (
                    <div key={index}>
                      <dt>{pair.question}</dt>
                      <dd>{pair.answer || "No answer."}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn btn-primary" onClick={() => setShowAnswers(false)}>
            Close
          </button>
        </div>
      </Sheet>
    </section>
  );
}
