"use client";

import { useState, useTransition } from "react";
import { askAboutAddOnAction } from "./actions";

/** "Ask about this": emails the super admin, then says so on the card. */
export function AskButton(props: { site: string; addOnId: string; describedBy: string }) {
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <>
      <button
        type="button"
        className="btn"
        aria-describedby={props.describedBy}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setSaid(await askAboutAddOnAction(props.site, props.addOnId));
          })
        }
      >
        Ask about this
      </button>
      <p role="status" className={said ? (said.ok ? "ao-said ao-said-ok" : "ao-said form-error") : "sr-only"}>
        {pending ? "Sending" : (said?.message ?? "")}
      </p>
    </>
  );
}
