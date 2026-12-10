"use client";

import { useSignUp } from "@clerk/nextjs";
import { useState } from "react";
import { Arrow } from "./AuthFrame";

/**
 * The page an invitation link opens. The link carries a one-time ticket
 * from Clerk; the person sets their name and password and is signed in.
 */
export function ClerkAcceptInvitation({ ticket }: { ticket: string }) {
  const { signUp, errors, fetchStatus } = useSignUp();
  const [message, setMessage] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";

  async function submit(formData: FormData) {
    setMessage(null);
    const firstName = String(formData.get("firstName") ?? "").trim();
    const lastName = String(formData.get("lastName") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    const { error } = await signUp.create({ strategy: "ticket", ticket, firstName, lastName, password });
    if (error) {
      const first =
        errors?.global?.[0]?.message ?? errors?.fields?.password?.message ?? errors?.fields?.firstName?.message;
      setMessage(first ?? "This invitation link did not work. Ask for a new invitation.");
      return;
    }
    if (signUp.status === "complete") {
      await signUp.finalize({
        navigate: ({ decorateUrl }) => {
          window.location.href = decorateUrl("/dashboard");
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
          </p>
        ) : null}
        <div>
          <label htmlFor="ai-first">First name</label>
          <input id="ai-first" name="firstName" autoComplete="given-name" required />
        </div>
        <div>
          <label htmlFor="ai-last">Last name</label>
          <input id="ai-last" name="lastName" autoComplete="family-name" required />
        </div>
        <div>
          <label htmlFor="ai-pass">Password</label>
          <input id="ai-pass" name="password" type="password" autoComplete="new-password" required minLength={8} />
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
