"use client";

import { useActionState } from "react";
import { newLinkAction } from "./public-actions";
import type { NewLinkState } from "./requests";

const idle: NewLinkState = { status: "idle" };

/** "Send me a new link": the new link goes to the address the invitation was sent to. */
export function NewLinkForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(newLinkAction.bind(null, token), idle);
  if (state.status === "done") {
    return (
      <p role="status" className="auth-sub">
        {state.message}
      </p>
    );
  }
  return (
    <form action={action} className="auth-fields">
      {state.status === "error" && state.message ? (
        <p role="alert" className="auth-error">
          {state.message}
        </p>
      ) : null}
      {/* A field people never see, which only a robot fills in. */}
      <div style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }} aria-hidden="true">
        <label htmlFor="nl-website">Leave this field empty</label>
        <input id="nl-website" name="website" type="text" tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>
      <button type="submit" className="auth-submit" disabled={pending}>
        Send me a new link
      </button>
    </form>
  );
}
