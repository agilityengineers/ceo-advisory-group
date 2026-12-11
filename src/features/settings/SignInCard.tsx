"use client";

import { useClerk } from "@clerk/nextjs";

function ClerkButtons() {
  const clerk = useClerk();
  // Clerk's own account window: email addresses and password live there.
  return (
    <div className="btn-row" style={{ marginTop: 12 }}>
      <button type="button" className="btn" onClick={() => clerk.openUserProfile()}>
        Change email
      </button>
      <button type="button" className="btn" onClick={() => clerk.openUserProfile()}>
        Change password
      </button>
    </div>
  );
}

/** The Sign-in card: the email the person signs in with, and where to change it. */
export function SignInCard(props: { email: string; provider: "clerk" | "test" }) {
  return (
    <section className="card" aria-labelledby="si-h">
      <h2 className="h2" id="si-h">
        Sign-in
      </h2>
      <p className="prose">You sign in with your email and a password.</p>
      <div className="signin-email">{props.email}</div>
      {props.provider === "clerk" ? (
        <ClerkButtons />
      ) : (
        <>
          <div className="btn-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn" disabled aria-describedby="si-note">
              Change email
            </button>
            <button type="button" className="btn" disabled aria-describedby="si-note">
              Change password
            </button>
          </div>
          <p className="help" id="si-note">
            Not available with the test sign-in.
          </p>
        </>
      )}
    </section>
  );
}
