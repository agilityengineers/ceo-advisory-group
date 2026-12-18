"use client";

import Link from "next/link";
import { useActionState } from "react";
import { finishAction } from "./actions";
import { IDLE, StepActions, StepButton, StepMessage } from "./parts";

export type StepSummary = {
  step: string;
  title: string;
  href: string;
  done: boolean;
  /** What the step still needs before set-up can be finished, in plain words. */
  needs: string;
  facts: { label: string; value: string }[];
  /** Shown when the step has nothing to list yet. */
  empty: string;
};

/**
 * "Review and publish": what each step holds, what publishing would
 * change for visitors, and the two ways to finish.
 */
export function ReviewStep(props: {
  slug: string;
  summaries: StepSummary[];
  /** What "Publish and finish" does, one line each. */
  publishLines: string[];
  /** True when nothing would change for visitors. */
  nothingToPublish: boolean;
  back: string | null;
}) {
  const [state, formAction, pending] = useActionState(finishAction.bind(null, props.slug), IDLE);

  return (
    <form action={formAction} className="gs-form" noValidate>
      <StepMessage state={state} />

      {props.summaries.map((summary) => (
        <section key={summary.step} className="gs-summary" aria-labelledby={`gs-sum-${summary.step}`}>
          <div className="gs-summary-head">
            <h3 className="gs-summary-title" id={`gs-sum-${summary.step}`}>
              {summary.title}
              <span className={summary.done ? "pill pill-ok" : summary.needs ? "pill pill-warn" : "pill"}>{summary.done ? "Done" : summary.needs ? "Needed" : "Not done yet"}</span>
            </h3>
            <Link href={summary.href} className="btn btn-small" aria-label={`Edit ${summary.title}`}>
              Edit
            </Link>
          </div>
          {summary.needs ? <p className="form-error">Still needed: {summary.needs}.</p> : null}
          {summary.facts.length > 0 ? (
            <dl className="gs-facts">
              {summary.facts.map((fact) => (
                <div key={fact.label} style={{ display: "contents" }}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="prose">{summary.empty}</p>
          )}
        </section>
      ))}

      <section className="gs-part" aria-labelledby="gs-publish-h">
        <h3 className="gs-h3" id="gs-publish-h">
          What publishing does
        </h3>
        <ul className="gs-list">
          {props.publishLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="help">
          Finish without publishing keeps everything as a draft. You can publish each page later from its own screen.
        </p>
      </section>

      <StepActions back={props.back} skip={null} pending={pending}>
        <StepButton pending={pending} primary name="intent" value="publish">
          {pending ? "Finishing" : props.nothingToPublish ? "Finish" : "Publish and finish"}
        </StepButton>
        {props.nothingToPublish ? null : (
          <StepButton pending={pending} name="intent" value="finish">
            Finish without publishing
          </StepButton>
        )}
      </StepActions>
    </form>
  );
}
