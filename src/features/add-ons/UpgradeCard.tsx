"use client";

import { useState, useTransition } from "react";
import { PAID_ADDS } from "@/features/access/levels";
import { askAboutUpgradingAction } from "./actions";

/** A free chair's account, what moving up adds, and the way to ask. No price: the team answers by email. */
export function UpgradeCard({ site }: { site: string }) {
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <section className="card ao-upgrade" aria-labelledby="up-h">
      <h2 className="h2" id="up-h">
        Your account
      </h2>
      <p className="help" id="up-note">
        You have a free account: one page about you and your group, with its request form, and your Guests &amp; leads board. A full account adds:
      </p>
      <ul className="ao-adds">
        {PAID_ADDS.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <button type="button" className="btn btn-primary" aria-describedby="up-note" disabled={pending} onClick={() => startTransition(async () => setSaid(await askAboutUpgradingAction(site)))}>
        Ask about upgrading
      </button>
      <p role="status" className={said ? (said.ok ? "ao-said ao-said-ok" : "ao-said form-error") : "sr-only"}>
        {pending ? "Sending" : (said?.message ?? "")}
      </p>
    </section>
  );
}
