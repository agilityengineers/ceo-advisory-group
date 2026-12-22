"use client";

import { useState } from "react";

/** Copies a value a person has to paste somewhere else, such as a DNS record. */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts; leave selectable text.
    }
  }

  return (
    <button
      type="button"
      className="btn btn-small"
      style={{ padding: "3px 8px", fontSize: 12, marginLeft: 8, flexShrink: 0 }}
      onClick={handleCopy}
      aria-label={`Copy ${label}`}
    >
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
