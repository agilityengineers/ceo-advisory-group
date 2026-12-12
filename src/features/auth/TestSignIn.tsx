import { Arrow } from "./AuthFrame";

/**
 * Sign-in used only by automated tests and local development
 * (AUTH_PROVIDER=test). A Trusted Advisor's sign-in lands on their own screen.
 */
export function TestSignIn({ invited, advisor }: { invited?: string; advisor?: boolean }) {
  return (
    <>
      <h2>Sign in</h2>
      <p className="auth-sub">
        {advisor ? "Use the email address your chair invited. " : ""}Test sign-in. Enter any email address to sign in as that person.
      </p>
      <form action="/api/test-auth/sign-in" method="post" className="auth-fields">
        {advisor ? <input type="hidden" name="next" value="/advisor" /> : null}
        <div>
          <label htmlFor="si-email">Email</label>
          <input id="si-email" name="email" type="email" autoComplete="username" required defaultValue={invited} />
        </div>
        <button type="submit" className="auth-submit">
          Sign in <Arrow />
        </button>
      </form>
      {advisor ? (
        <div className="auth-foot">
          <strong>First time here?</strong> Open the invitation email from your chair and use its link to set your password.
        </div>
      ) : null}
      <p className="auth-note">{advisor ? "Only Trusted Advisors invited by the chair can sign in. " : ""}This form is never available in production.</p>
    </>
  );
}
