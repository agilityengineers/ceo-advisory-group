"use client";

import { useOptimistic, useState, useTransition } from "react";

export type SwitchResult = { ok: true } | { ok: false; message: string };

/**
 * The on/off switch drawn throughout the dashboard. It flips at once,
 * saves in the background, and flips back with a spoken message if the
 * server refuses.
 */
export function Switch(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => Promise<SwitchResult>;
}) {
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(props.checked);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <button
        type="button"
        role="switch"
        className="sw"
        aria-checked={shown}
        aria-label={props.label}
        disabled={props.disabled}
        data-busy={pending ? "true" : undefined}
        onClick={() => {
          if (pending) return;
          const next = !shown;
          setError(null);
          startTransition(async () => {
            setShown(next);
            const result = await props.onChange(next);
            if (!result.ok) setError(result.message);
          });
        }}
      >
        <span className="sw-track">
          <span className="sw-knob" />
        </span>
      </button>
      <span role="status" className={error ? "form-error" : "sr-only"}>
        {error ?? ""}
      </span>
    </>
  );
}
