"use client";

import { useSignUp } from "@clerk/nextjs";
import Link from "next/link";
import { useState } from "react";
import { signUpTicketAction } from "@/features/invite/public-actions";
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
  const { signUp, errors, fetchStatus } = useSignUp();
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

    const { error } = await signUp.create({ strategy: "ticket", ticket: useTicket, firstName, lastName, password });
    if (error) {
      const first =
        errors?.global?.[0]?.message ?? errors?.fields?.password?.message ?? errors?.fields?.firstName?.message;
      setMessage(first ?? "This invitation link did not work. Ask for a new invitation.");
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
      <form action={submit} className="auth-fields">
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
        <button type="submit" className="auth-submit" disabled={busy}>
          Continue <Arrow />
        </button>
        {/* Clerk places its bot check here when the instance uses one. */}
        <div id="clerk-captcha" />
      </form>
    </>
  );
}
