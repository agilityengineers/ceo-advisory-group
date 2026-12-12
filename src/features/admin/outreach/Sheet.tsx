"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/** A dialog that is open while `open` is true. Escape closes it too. */
export function Sheet(props: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (props.open && !element.open) element.showModal();
    if (!props.open && element.open) element.close();
  }, [props.open]);
  return (
    <dialog ref={dialog} className={props.wide ? "sheet co-sheet-wide" : "sheet"} aria-labelledby={titleId} onClose={props.onClose}>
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
