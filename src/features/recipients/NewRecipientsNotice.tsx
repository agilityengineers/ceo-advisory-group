"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { formatShortDay } from "@/features/time/zones";
import { answerEventOfferAction, answerMeetingOfferAction, type OfferState } from "./actions";
import type { RecipientOffer } from "./rules";
import "./recipients.css";

const BECAME = { chair: "became the chair", co_chair: "became a co-chair" } as const;

/**
 * The question on Group meeting pages and Events when a chair or co-chair
 * joined after some of the upcoming pages were published: those pages do
 * not send them their requests. Not in the drawings: asked for by the
 * owner after a co-chair was left off a page whose form named him.
 * Nothing changes until a chair answers.
 */
export function NewRecipientsNotice(props: { slug: string; kind: "meeting" | "event"; offers: RecipientOffer[] }) {
  const router = useRouter();
  const [state, setState] = useState<OfferState>({ ok: true });
  const [pending, start] = useTransition();
  const meeting = props.kind === "meeting";

  const answer = (offer: RecipientOffer, choice: "added" | "left") =>
    start(async () => {
      const values = { memberId: offer.memberId, pageIds: offer.pages.map((page) => page.id), answer: choice };
      const result = meeting ? await answerMeetingOfferAction(props.slug, values) : await answerEventOfferAction(props.slug, values);
      setState(result);
      if (result.ok) router.refresh();
    });

  if (props.offers.length === 0) {
    return state.message ? (
      <div role={state.ok ? "status" : "alert"} className={state.ok ? "notice" : "notice notice-error"}>
        {state.message}
      </div>
    ) : null;
  }

  return (
    <section className="card rc" aria-labelledby="rc-h" style={{ marginTop: 22 }}>
      <h2 className="h2" id="rc-h">
        {meeting ? "Who gets guest requests" : "Who hosts your events"}
      </h2>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>
      {props.offers.map((offer) => {
        const one = offer.pages.length === 1;
        const headingId = `rc-${offer.memberId}`;
        return (
          <div className="note note-warn rc-offer" key={offer.memberId} role="group" aria-labelledby={headingId}>
            <p id={headingId}>
              <strong>{offer.name}</strong> {BECAME[offer.role]} after {meeting ? (one ? "this page was" : "these pages were") : one ? "this event was" : "these events were"}{" "}
              published.{" "}
              {meeting
                ? `${one ? "Its" : "Their"} guest requests do not go to ${offer.name}, and the form does not name ${offer.name}.`
                : `${offer.name} is not a host and does not get ${one ? "its" : "their"} sign-ups.`}
            </p>
            <ul className="rc-pages">
              {offer.pages.map((page) => (
                <li key={page.id}>
                  <span className="rc-page">{page.title || "Untitled page"}</span>, {formatShortDay(page.date) || "No date yet"}
                </li>
              ))}
            </ul>
            <p className="rc-help">
              {meeting
                ? `Adding ${offer.name} changes the published ${one ? "page" : "pages"} straight away: the form will name ${offer.name} too.`
                : `Adding ${offer.name} changes the published ${one ? "event" : "events"} straight away: ${offer.name} is shown under Hosted by.`}
            </p>
            <div className="rc-actions">
              <button type="button" className="btn btn-primary" disabled={pending} onClick={() => answer(offer, "added")}>
                {meeting ? `Send requests to ${offer.name}` : `Make ${offer.name} a host`}
              </button>
              <button type="button" className="btn" disabled={pending} onClick={() => answer(offer, "left")}>
                Leave as is
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
