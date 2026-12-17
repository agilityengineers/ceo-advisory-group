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

/**
 * The Sign-in card: the email the person signs in with, and where to change it.
 *
 * While the super admin is viewing as this person the buttons are left
 * out: the account window they open belongs to whoever is really signed
 * in, which would be the super admin's own.
 */
export function SignInCard(props: { email: string; provider: "clerk" | "test"; viewingAs?: boolean }) {
  return (
    <section className="card" aria-labelledby="si-h">
      <h2 className="h2" id="si-h">
        Sign-in
      </h2>
      <p className="prose">{props.viewingAs ? "They sign in with their email and a password." : "You sign in with your email and a password."}</p>
      <div className="signin-email">{props.email}</div>
      {props.viewingAs ? (
        <p className="help">Only they can change their email or password, signed in as themselves.</p>
      ) : props.provider === "clerk" ? (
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
