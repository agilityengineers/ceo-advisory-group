import { SignOut } from "@/ui/SignOut";

/**
 * Someone else is signed in on this browser, such as the super admin who
 * sent the invitation. They are told so, and never quietly kept as the
 * wrong person.
 */
export function SignedInAs(props: {
  email: string;
  provider: "clerk" | "test";
  /** Where signing out leads: back to the invitation, when we can. */
  backTo: "/sign-in" | `/invite/${string}`;
}) {
  return (
    <>
      <h2>Sign out to accept this invitation</h2>
      <p className="auth-sub">
        You are signed in as {props.email}. This invitation is for someone else. Sign out to accept this invitation.
      </p>
      <div className="auth-fields">
        <SignOut provider={props.provider} to={props.backTo} className="auth-submit" />
      </div>
    </>
  );
}
