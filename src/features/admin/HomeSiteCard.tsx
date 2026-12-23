"use client";

import { useState, useTransition } from "react";
import { setHomeSiteAction } from "./actions";
import type { HomeChoice } from "./main-site/store";

/** The home site: the one chair site whose board takes requests that belong to no chair. Saves as it changes. */
export function HomeSiteCard({ homeId, choices }: { homeId: string | null; choices: HomeChoice[] }) {
  const [chosen, setChosen] = useState(homeId ?? "");
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const change = (next: string) => {
    const before = chosen;
    setChosen(next);
    setSaid(null);
    startTransition(async () => {
      const result = await setHomeSiteAction(next);
      if (!result.ok) setChosen(before);
      setSaid({ ok: result.ok, text: result.message });
    });
  };

  return (
    <div style={{ maxWidth: 520 }}>
      <label className="lbl" htmlFor="hs-site">
        Home site
      </label>
      <select id="hs-site" className="field" value={chosen} disabled={pending} onChange={(event) => change(event.target.value)}>
        <option value="">None: the main site keeps its own board</option>
        {choices.map((choice) => (
          <option key={choice.siteId} value={choice.siteId}>
            {choice.name} ({choice.address})
          </option>
        ))}
      </select>
      <p role="status" className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
        {said?.text ?? ""}
      </p>
    </div>
  );
}
