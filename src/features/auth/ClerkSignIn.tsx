"use client";

import { useSignIn } from "@clerk/nextjs";
import { useState } from "react";
import { Arrow } from "./AuthFrame";

type Step = "password" | "code" | "reset-request" | "reset-finish";

/**
 * Email and password sign-in, built on Clerk's custom flow so the screen
 * is the one drawn rather than Clerk's own. Covers the extra code Clerk
 * asks for on a new device, and "Forgot your password?".
 */
export function ClerkSignIn({ advisor }: { advisor?: boolean } = {}) {
  const { signIn, errors, fetchStatus } = useSignIn();
  // A Trusted Advisor lands on their own screen, never the chair's dashboard.
  const destination = advisor ? "/advisor" : "/dashboard";
  const [step, setStep] = useState<Step>("password");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const busy = fetchStatus === "fetching";

  const finish = async () => {
    await signIn.finalize({
      navigate: ({ decorateUrl }) => {
        window.location.href = decorateUrl(destination);
      },
    });
  };

  const explain = (fallback: string) => {
    const first = errors?.global?.[0]?.message ?? errors?.fields?.identifier?.message ?? errors?.fields?.password?.message ?? errors?.fields?.code?.message;
    setMessage(first ?? fallback);
  };

  async function submitPassword(formData: FormData) {
    setMessage(null);
    const emailAddress = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    setEmail(emailAddress);
    const { error } = await signIn.password({ emailAddress, password });
    if (error) return explain("That email and password did not match. Try again.");
    if (signIn.status === "complete") return finish();
    if (signIn.status === "needs_client_trust" || signIn.status === "needs_second_factor") {
      const { error: sendError } = await signIn.mfa.sendEmailCode();
      if (sendError) return explain("We could not send you a code. Try again.");
      setStep("code");
      return;
    }
    setMessage("Sign-in could not be completed. Try again.");
  }

  async function submitCode(formData: FormData) {
    setMessage(null);
    const code = String(formData.get("code") ?? "").trim();
    const { error } = await signIn.mfa.verifyEmailCode({ code });
    if (error) return explain("That code was not right. Check the email and try again.");
    if (signIn.status === "complete") return finish();
    setMessage("Sign-in could not be completed. Try again.");
  }

  async function requestReset(formData: FormData) {
    setMessage(null);
    const emailAddress = String(formData.get("email") ?? "").trim();
    setEmail(emailAddress);
    const { error } = await signIn.create({ identifier: emailAddress });
    if (error) return explain("We could not find that email address.");
    const { error: sendError } = await signIn.resetPasswordEmailCode.sendCode();
    if (sendError) return explain("We could not send you a code. Try again.");
    setStep("reset-finish");
  }

  async function finishReset(formData: FormData) {
    setMessage(null);
    const code = String(formData.get("code") ?? "").trim();
    const password = String(formData.get("password") ?? "");
    const { error } = await signIn.resetPasswordEmailCode.verifyCode({ code });
    if (error) return explain("That code was not right. Check the email and try again.");
    const { error: passwordError } = await signIn.resetPasswordEmailCode.submitPassword({ password });
    if (passwordError) return explain("Choose a longer or less common password: 15 characters or more.");
    if (signIn.status === "complete") return finish();
    setMessage("Your password was changed. Sign in with it now.");
    setStep("password");
  }

  const alert = message ? (
    <p role="alert" className="auth-error">
      {message}
    </p>
  ) : null;

  if (step === "code") {
    return (
      <>
        <h2>Check your email</h2>
        <p className="auth-sub">We sent a code to {email}. Enter it to finish signing in.</p>
        <form action={submitCode} className="auth-fields">
          {alert}
          <div>
            <label htmlFor="si-code">Code</label>
            <input id="si-code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </div>
          <button type="submit" className="auth-submit" disabled={busy}>
            Continue <Arrow />
          </button>
          <div className="auth-row">
            <button type="button" className="auth-link" onClick={() => signIn.mfa.sendEmailCode()}>
              Send a new code
            </button>
          </div>
        </form>
      </>
    );
  }

  if (step === "reset-request") {
    return (
      <>
        <h2>Reset your password</h2>
        <p className="auth-sub">Enter your email address and we will send you a code.</p>
        <form action={requestReset} className="auth-fields">
          {alert}
          <div>
            <label htmlFor="si-email">Email</label>
            <input id="si-email" name="email" type="email" autoComplete="username" required defaultValue={email} />
          </div>
          <button type="submit" className="auth-submit" disabled={busy}>
            Send the code <Arrow />
          </button>
          <div className="auth-row">
            <button type="button" className="auth-link" onClick={() => { setMessage(null); setStep("password"); }}>
              Back to sign in
            </button>
          </div>
        </form>
      </>
    );
  }

  if (step === "reset-finish") {
    return (
      <>
        <h2>Choose a new password</h2>
        <p className="auth-sub">We sent a code to {email}.</p>
        <form action={finishReset} className="auth-fields">
          {alert}
          <div>
            <label htmlFor="si-code">Code</label>
            <input id="si-code" name="code" inputMode="numeric" autoComplete="one-time-code" required />
          </div>
          <div>
            <label htmlFor="si-new">New password</label>
            <input
              id="si-new"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              aria-describedby="si-new-help"
            />
            <p className="auth-note" id="si-new-help" style={{ margin: "6px 0 0" }}>
              Use 15 characters or more. A few words you will remember works well.
            </p>
          </div>
          <button type="submit" className="auth-submit" disabled={busy}>
            Save and sign in <Arrow />
          </button>
        </form>
      </>
    );
  }

  return (
    <>
      <h2>Sign in</h2>
      <p className="auth-sub">{advisor ? "Use the email address your chair invited." : "Use the email address you were invited with."}</p>
      <form action={submitPassword} className="auth-fields">
        {alert}
        <div>
          <label htmlFor="si-email">Email</label>
          <input id="si-email" name="email" type="email" autoComplete="username" required defaultValue={email} />
        </div>
        <div>
          <label htmlFor="si-pass">Password</label>
          <input id="si-pass" name="password" type="password" autoComplete="current-password" required />
        </div>
        <div className="auth-row">
          <button type="button" className="auth-link" onClick={() => { setMessage(null); setStep("reset-request"); }}>
            Forgot your password?
          </button>
        </div>
        <button type="submit" className="auth-submit" disabled={busy}>
          Sign in <Arrow />
        </button>
      </form>
      <div className="auth-foot">
        <strong>First time here?</strong>{" "}
        {advisor ? "Open the invitation email from your chair and use its link to set your password." : "Open your invitation email and use its link to set your password."}
      </div>
      <p className="auth-note">{advisor ? "Only Trusted Advisors invited by the chair can sign in." : "Only people who have been invited can sign in."}</p>
    </>
  );
}
