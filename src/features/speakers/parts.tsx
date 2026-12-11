"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Switch, type SwitchResult } from "@/ui/Switch";

/** The small pieces the Speakers screen and the speaker's own page share. */

const Svg = ({ children }: { children: ReactNode }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);
export const Plus = () => (
  <Svg>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);
export const Cross = () => (
  <Svg>
    <path d="M6 6l12 12M18 6L6 18" />
  </Svg>
);
export const Pencil = () => (
  <Svg>
    <path d="M4 20h4l10-10-4-4L4 16zM13 7l4 4" />
  </Svg>
);
export const Eye = () => (
  <Svg>
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </Svg>
);
export const Upload = () => (
  <Svg>
    <path d="M12 16V4M6 9l6-6 6 6M4 20h16" />
  </Svg>
);
export const CopyIcon = () => (
  <Svg>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
  </Svg>
);

/** A dialog that is open while `open` is true. Escape and Cancel close it. */
export function Sheet(props: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (props.open && !element.open) element.showModal();
    if (!props.open && element.open) element.close();
  }, [props.open]);
  return (
    <dialog ref={dialog} className="sheet" aria-labelledby={titleId} onClose={props.onClose}>
      {props.open ? (
        <div className="sheet-body">
          <h2 className="h2" id={titleId}>
            {props.title}
          </h2>
          {props.children}
        </div>
      ) : null}
    </dialog>
  );
}

/** A read-only address with a Copy button, as drawn for both private links. */
export function CopyField(props: { id: string; label: string; value: string; button: string; wide?: boolean }) {
  const [copied, setCopied] = useState("");
  return (
    <div className={props.wide ? "ss-copy ss-copy-wide" : "ss-copy"}>
      <div className="ss-copy-field">
        <label className="lbl" htmlFor={props.id}>
          {props.label}
        </label>
        <input id={props.id} className="field" type="text" readOnly value={props.value} onFocus={(event) => event.currentTarget.select()} />
      </div>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(props.value);
            setCopied("Copied.");
          } catch {
            setCopied("Select the address and copy it.");
          }
        }}
      >
        <CopyIcon /> {props.button}
      </button>
      <span role="status" className={copied ? "help ss-copied" : "sr-only"}>
        {copied}
      </span>
    </div>
  );
}

/** A switch with its name and a line under it, as drawn in Page options. */
export function SwitchRow(props: { label: string; note: string; checked: boolean; onChange: (next: boolean) => Promise<SwitchResult> | SwitchResult; last?: boolean; disabled?: boolean }) {
  return (
    <div className={props.last ? "ss-row" : "ss-row ss-row-line"}>
      <Switch label={props.label} checked={props.checked} disabled={props.disabled} onChange={async (next) => props.onChange(next)} />
      <div className="ss-min">
        <div className="ss-row-title">{props.label}</div>
        <div className="ss-row-note">{props.note}</div>
      </div>
    </div>
  );
}
