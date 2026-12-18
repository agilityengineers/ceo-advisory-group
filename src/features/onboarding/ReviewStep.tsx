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
  /** What those lines say goes live. It is sent back with the button, so only what was shown here is published. */
  listed: { frontPage: boolean; meetings: string[] };
  back: string | null;
}) {
  const [state, formAction, pending] = useActionState(finishAction.bind(null, props.slug), IDLE);
  const nothingToPublish = !props.listed.frontPage && props.listed.meetings.length === 0;

  return (
    <form action={formAction} className="gs-form" noValidate>
      <StepMessage state={state} />
      <input type="hidden" name="frontPage" value={props.listed.frontPage ? "yes" : ""} />
      <input type="hidden" name="meetings" value={props.listed.meetings.join(",")} />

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
          {summary.needs ? <p className="form-error">Still needed: {summary.needs}. Open this step, check it and save it.</p> : null}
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
          {nothingToPublish ? "What visitors see" : "What publishing does"}
        </h3>
        <ul className="gs-list">
          {props.publishLines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="help">
          {nothingToPublish
            ? "Finishing changes nothing for visitors."
            : "Finish without publishing leaves your front page and your meeting pages as they are. You can publish each one later from its own screen."}
        </p>
      </section>

      <StepActions back={props.back} skip={null} pending={pending}>
        {/* The plain Finish publishes nothing, whatever has begun to wait since this screen was read. */}
        <StepButton pending={pending} primary name="intent" value={nothingToPublish ? "finish" : "publish"}>
          {pending ? "Finishing" : nothingToPublish ? "Finish" : "Publish and finish"}
        </StepButton>
        {nothingToPublish ? null : (
          <StepButton pending={pending} name="intent" value="finish">
            Finish without publishing
          </StepButton>
        )}
      </StepActions>
    </form>
  );
}
