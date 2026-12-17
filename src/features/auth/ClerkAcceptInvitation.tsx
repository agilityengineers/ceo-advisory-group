"use client";

import { useSignUp } from "@clerk/nextjs";
import Link from "next/link";
import { useState } from "react";
import { signUpFailedAction, signUpTicketAction } from "@/features/invite/public-actions";
import { Arrow } from "./AuthFrame";

/**
 * "Set your password", where an invitation is accepted.
 *
 * From our own invitation link (`inviteToken`), the one-time ticket from
 * Clerk is made only when the form is sent, so a mail filter that opens
 * the link first uses nothing up. An older link straight from Clerk
 * brings its ticket with it (`ticket`).
 */
export function ClerkAcceptInvitation({
  ticket,
  inviteToken,
  destination = "/dashboard",
  defaults,
}: {
  ticket?: string;
  inviteToken?: string;
  destination?: "/dashboard" | "/advisor";
  defaults?: { firstName?: string; lastName?: string };
}) {
  const { signUp, fetchStatus } = useSignUp();
  const [message, setMessage] = useState<string | null>(null);
  const [signInPath, setSignInPath] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const busy = fetchStatus === "fetching" || asking;

  async function submit(formData: FormData) {
    setMessage(null);
    setSignInPath(null);
    const firstName = String(formData.get("firstName") ?? "").trim();
    const lastName = String(formData.get("lastName") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    // Clerk asks for the person's agreement to the terms; it is theirs to give.
    const legalAccepted = formData.get("legalAccepted") === "on";
    if (!legalAccepted) {
      setMessage("Tick the box to agree to the Terms of Service and Privacy Policy.");
      return;
    }

    let useTicket = ticket;
    if (inviteToken) {
      setAsking(true);
      const answer = await signUpTicketAction(inviteToken).finally(() => setAsking(false));
      if (!answer.ok) {
        setMessage(answer.message);
        setSignInPath(answer.signInPath ?? null);
        return;
      }
      useTicket = answer.ticket;
    }
    if (!useTicket) {
      setMessage("This invitation link did not work. Ask for a new invitation.");
      return;
    }

    const { error } = await signUp.create({ strategy: "ticket", ticket: useTicket, firstName, lastName, password, legalAccepted });
    if (error) {
      // Clerk's own reason, read from the error itself: the hook's `errors`
      // still holds the last render's (empty) state at this point.
      const detail = (error as { errors?: { code?: string; message?: string; longMessage?: string }[] }).errors?.[0];
      if (inviteToken) void signUpFailedAction(inviteToken, detail?.code ?? "unknown").catch(() => undefined);
      setMessage(detail?.longMessage ?? detail?.message ?? error.message ?? "This invitation link did not work. Ask for a new invitation.");
      return;
    }
    if (signUp.status === "complete") {
      await signUp.finalize({
        navigate: ({ decorateUrl }) => {
          window.location.href = decorateUrl(destination);
        },
      });
      return;
    }
    setMessage("Your account could not be finished. Ask for a new invitation.");
  }

  return (
    <>
      <h2>Set your password</h2>
      <p className="auth-sub">You have been invited. Choose a password to finish setting up your sign-in.</p>
      <form
        className="auth-fields"
        onSubmit={(event) => {
          // A plain submit: a form action would empty the fields when Clerk says no.
          event.preventDefault();
          void submit(new FormData(event.currentTarget));
        }}
      >
        {message ? (
          <p role="alert" className="auth-error">
            {message}
            {signInPath ? (
              <>
                {" "}
                <Link href={signInPath}>Sign in</Link>
              </>
            ) : null}
          </p>
        ) : null}
        <div>
          <label htmlFor="ai-first">First name</label>
          <input id="ai-first" name="firstName" autoComplete="given-name" required defaultValue={defaults?.firstName ?? ""} />
        </div>
        <div>
          <label htmlFor="ai-last">Last name</label>
          <input id="ai-last" name="lastName" autoComplete="family-name" required defaultValue={defaults?.lastName ?? ""} />
        </div>
        <div>
          <label htmlFor="ai-pass">Password</label>
          <input
            id="ai-pass"
            name="password"
            type="password"
            autoComplete="new-password"
            required
            aria-describedby="ai-pass-help"
          />
          <p className="auth-note" id="ai-pass-help" style={{ margin: "6px 0 0" }}>
            Use 15 characters or more. A few words you will remember works well.
          </p>
        </div>
        <div className="auth-consent">
          <input id="ai-legal" name="legalAccepted" type="checkbox" required />
          <label htmlFor="ai-legal">
            I agree to the{" "}
            <a href="/terms" target="_blank" rel="noopener">
              Terms of Service
            </a>{" "}
            and{" "}
            <a href="/privacy" target="_blank" rel="noopener">
              Privacy Policy
            </a>
            .
          </label>
        </div>
        <button type="submit" className="auth-submit" disabled={busy}>
          Continue <Arrow />
        </button>
        {/* Clerk places its bot check here when the instance uses one. */}
        <div id="clerk-captcha" />
      </form>
    </>
  );
}
