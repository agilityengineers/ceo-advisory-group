"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import type { Kind } from "@/features/leads/rules";
import { setSlackKindAction } from "./actions";
import { SLACK_KINDS } from "./rules";

/** What the board needs to know about Slack. Only passed while Slack is switched on for the site. */
export type SlackBoardView = {
  connected: boolean;
  /** "#new-guests", when Slack named it. */
  channel: string;
  kinds: Kind[];
  /** Profile & integrations, for a viewer who can open it. */
  settingsHref: string | null;
};

/**
 * "Also post to Slack", beside "Email when someone new arrives": which
 * kinds of arrival are posted to the site's Slack channel too. Email goes
 * out whatever is ticked here.
 */
export function SlackBoardCard(props: { slug: string; view: SlackBoardView }) {
  const { slug, view } = props;
  const [kinds, setKinds] = useState<Kind[]>(view.kinds);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startWork] = useTransition();

  function toggle(kind: Kind, on: boolean) {
    const before = kinds;
    setKinds((current) => (on ? [...new Set([...current, kind])] : current.filter((item) => item !== kind)));
    setMessage(null);
    startWork(async () => {
      const result = await setSlackKindAction(slug, kind, on);
      if (result.ok && result.kinds) setKinds(result.kinds);
      else {
        setKinds(before);
        setMessage({ ok: false, text: result.message });
      }
    });
  }

  return (
    <section className="card" aria-labelledby="sl-h" data-slack-board>
      <h2 className="h2" id="sl-h">
        Also post to Slack
      </h2>
      <div className="gl-notify" role="group" aria-labelledby="sl-h">
        {SLACK_KINDS.map(({ kind, label }) => (
          <label className="gl-check" key={kind}>
            <input type="checkbox" checked={kinds.includes(kind)} disabled={pending} onChange={(event) => toggle(kind, event.target.checked)} />{" "}
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p className="help" style={{ marginTop: 10 }}>
        {view.connected ? (
          <>
            {view.channel ? `Posted to ${view.channel}` : "Posted to your Slack channel"}, with the person&rsquo;s name, company, the page they
            came from and the group. Never their phone, email or message.
          </>
        ) : (
          <>
            Slack is not connected yet.{" "}
            {view.settingsHref ? (
              <>
                Connect it under <Link href={`${view.settingsHref}#integrations`}>Profile &amp; integrations</Link>.
              </>
            ) : (
              "A chair can connect it under Profile & integrations."
            )}
          </>
        )}
      </p>
      <p role={message ? "alert" : "status"} className={message ? "form-error" : "sr-only"}>
        {message?.text ?? ""}
      </p>
    </section>
  );
}
