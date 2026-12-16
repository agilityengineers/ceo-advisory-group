import Link from "next/link";
import { advisorPanelFor } from "@/features/advisors/sign-in";
import { AuthFrame, CHAIR_PANEL } from "@/features/auth/AuthFrame";
import { ClerkAcceptInvitation } from "@/features/auth/ClerkAcceptInvitation";
import { NewLinkForm } from "@/features/invite/NewLinkForm";
import { SignedInAs } from "@/features/invite/SignedInAs";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { INVITE_DAYS, logInvite, readInvite } from "@/server/invite-links";

export const metadata = { title: "Accept your invitation", referrer: "no-referrer" };

/**
 * The link in an invitation email. Opening it only shows a page: mail
 * filters open every link before the person does, so nothing here is used
 * up by looking. The invitation is used when the person sends "Set your
 * password" and their account is made.
 */
export default async function InvitePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const invite = await readInvite(token);
  logInvite("link opened", invite.state === "gone" ? null : invite.id, invite.state);
  const provider = env().AUTH_PROVIDER === "clerk" ? "clerk" : "test";
  const panel = invite.state === "open" && invite.role === "advisor" ? await advisorPanelFor(invite.siteSlug) : CHAIR_PANEL;
  const signIn = invite.state === "gone" ? "/sign-in" : invite.signInPath;

  const signInFoot = (
    <div className="auth-foot">
      Already set your password? <Link href={signIn}>Sign in</Link>
    </div>
  );

  if (invite.state === "gone" || invite.state === "revoked") {
    return (
      <AuthFrame panel={panel}>
        <h2>This link does not work</h2>
        <p className="auth-sub">
          {invite.state === "revoked"
            ? "This invitation was taken back. Ask the person who invited you to send a new one."
            : "We could not find this invitation. Check that you used the whole link from your email, or ask the person who invited you to send a new one."}
        </p>
        {signInFoot}
      </AuthFrame>
    );
  }

  if (invite.state === "accepted") {
    return (
      <AuthFrame panel={panel}>
        <h2>This invitation has been used</h2>
        <p className="auth-sub">Your account is already set up for {invite.siteName}. Sign in with the password you chose.</p>
        <div className="auth-fields">
          <Link href={invite.signInPath} className="auth-submit">
            Sign in
          </Link>
        </div>
      </AuthFrame>
    );
  }

  if (invite.state === "expired") {
    return (
      <AuthFrame panel={panel}>
        <h2>This link has expired</h2>
        <p className="auth-sub">
          Invitation links work for {INVITE_DAYS} days. We can send a new link to the email address this invitation was sent to.
        </p>
        <NewLinkForm token={token} />
        {signInFoot}
      </AuthFrame>
    );
  }

  const viewer = await getViewer();
  if (viewer && viewer.email !== invite.email) {
    return (
      <AuthFrame panel={panel}>
        <SignedInAs email={viewer.email} provider={provider} backTo={`/invite/${token}`} />
      </AuthFrame>
    );
  }

  if (viewer) {
    // Their own invitation: their dashboard turns it into access when it opens.
    return (
      <AuthFrame panel={panel}>
        <h2>Accept your invitation</h2>
        <p className="auth-sub">You are invited to {invite.siteName}. You are signed in as {viewer.email}.</p>
        <div className="auth-fields">
          <Link href={invite.destination} className="auth-submit">
            Accept invitation
          </Link>
        </div>
      </AuthFrame>
    );
  }

  if (invite.hasAccount) {
    return (
      <AuthFrame panel={panel}>
        <h2>Sign in to accept</h2>
        <p className="auth-sub">
          You already have an account with this email. Sign in, and your invitation to {invite.siteName} will be waiting.
        </p>
        <div className="auth-fields">
          <Link href={invite.signInPath} className="auth-submit">
            Sign in
          </Link>
        </div>
      </AuthFrame>
    );
  }

  if (provider === "test") {
    // The test sign-in has no passwords: it goes straight on to sign in as the invited person.
    const join = invite.signInPath.includes("?") ? "&" : "?";
    return (
      <AuthFrame panel={panel}>
        <h2>Set your password</h2>
        <p className="auth-sub">You are invited to {invite.siteName}.</p>
        <div className="auth-fields">
          <Link href={`${invite.signInPath}${join}invited=${encodeURIComponent(invite.email)}`} className="auth-submit">
            Continue
          </Link>
        </div>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame panel={panel}>
      <ClerkAcceptInvitation inviteToken={token} destination={invite.destination} />
    </AuthFrame>
  );
}
