"use client";

import { useState, type ReactNode } from "react";

/**
 * The upcoming and optional past speaker sections on the Speakers page.
 * Past speakers start collapsed behind a subtle button at the bottom of the
 * upcoming section and expand inline when clicked.
 */
export function SpeakersListSections(props: { coming: ReactNode; past: ReactNode | null }) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* SECTION: upcoming speakers */}
      <section className="spk-list-sec spk-light" data-section="coming">
        <div className="spk-wrap">
          {props.coming}
          {props.past ? (
            <div className="spk-past-toggle-wrap">
              <button
                type="button"
                className="spk-btn spk-btn-subtle"
                aria-expanded={open}
                aria-controls={open ? "spk-past-speakers" : undefined}
                onClick={() => setOpen((current) => !current)}
              >
                {open ? "Hide past speakers" : "Check out our past speakers"}
                <svg
                  className={open ? "spk-past-chevron spk-past-chevron-open" : "spk-past-chevron"}
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M6 9l6 6 6-6" />
                </svg>
              </button>
            </div>
          ) : null}
        </div>
      </section>

      {/* SECTION: past speakers (optional, expanded on demand) */}
      {props.past && open ? (
        <section id="spk-past-speakers" className="spk-list-past spk-light" data-section="past">
          <div className="spk-wrap">{props.past}</div>
        </section>
      ) : null}
    </>
  );
}
