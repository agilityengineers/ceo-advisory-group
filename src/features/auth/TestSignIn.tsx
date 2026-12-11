import { Arrow } from "./AuthFrame";

/** Sign-in used only by automated tests and local development (AUTH_PROVIDER=test). */
export function TestSignIn({ invited }: { invited?: string }) {
  return (
    <>
      <h2>Sign in</h2>
      <p className="auth-sub">Test sign-in. Enter any email address to sign in as that person.</p>
      <form action="/api/test-auth/sign-in" method="post" className="auth-fields">
        <div>
          <label htmlFor="si-email">Email</label>
          <input id="si-email" name="email" type="email" autoComplete="username" required defaultValue={invited} />
        </div>
        <button type="submit" className="auth-submit">
          Sign in <Arrow />
        </button>
      </form>
      <p className="auth-note">This form is never available in production.</p>
    </>
  );
}
