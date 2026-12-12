"use client";

import { useState } from "react";
import { ChairsCard } from "./ChairsCard";
import { FeedbackCard } from "./FeedbackCard";
import { startingMessage, type IntroducedAddOn, type OutreachKind } from "./rules";
import { SendMessage, type MessageState } from "./SendMessage";
import type { AnswerView, ChairRowView } from "./types";

/**
 * The working part of Chair outreach: the Chairs table, Send a message
 * and the feedback questions. A chair's next step opens Send a message
 * with that kind of message chosen and that chair picked.
 */
export function Workspace(props: {
  chairs: ChairRowView[];
  addOns: (IntroducedAddOn & { id: string })[];
  questions: string[];
  answers: AnswerView[];
  signature: string;
}) {
  const firstAddOn = props.addOns[0] ?? null;
  const [state, setState] = useState<MessageState>(() => ({
    kind: "invitation",
    drafts: {
      invitation: startingMessage("invitation", props.signature),
      feedback: startingMessage("feedback", props.signature),
      addon: startingMessage("addon", props.signature, firstAddOn),
    },
    invite: "",
    picked: [],
    to: { feedback: "joined", addon: "joined" },
    addOnId: firstAddOn?.id ?? null,
  }));

  const pickKind = (kind: OutreachKind) => setState((current) => ({ ...current, kind }));
  const pickAddOn = (id: string) => {
    const addOn = props.addOns.find((a) => a.id === id) ?? null;
    // Another add-on starts from its own wording.
    setState((current) => ({ ...current, addOnId: id, drafts: { ...current.drafts, addon: startingMessage("addon", props.signature, addOn) } }));
  };
  const nextStep = (kind: OutreachKind, chairId: string) =>
    setState((current) => ({
      ...current,
      kind,
      picked: [chairId],
      to: kind === "feedback" ? { ...current.to, feedback: "picked" } : kind === "addon" ? { ...current.to, addon: "picked" } : current.to,
    }));

  return (
    <>
      <ChairsCard chairs={props.chairs} onNextStep={nextStep} />
      <div className="co-row">
        <SendMessage chairs={props.chairs} addOns={props.addOns} state={state} setState={setState} pickKind={pickKind} pickAddOn={pickAddOn} />
        <div className="co-side">
          <FeedbackCard questions={props.questions} answers={props.answers} />
        </div>
      </div>
    </>
  );
}
