import { redirect } from "next/navigation";
import { AuthFrame, CHAIR_PANEL } from "@/features/auth/AuthFrame";
import { ClerkAcceptInvitation } from "@/features/auth/ClerkAcceptInvitation";
import { SignedInAs } from "@/features/invite/SignedInAs";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";

export const metadata = { title: "Accept your invitation" };

export default async function AcceptInvitationPage(props: {
  searchParams: Promise<{ __clerk_ticket?: string; __clerk_status?: string }>;
}) {
  const { __clerk_ticket: ticket, __clerk_status: status } = await props.searchParams;
  const viewer = await getViewer();
  // Someone already signed in, such as the super admin who sent the
  // invitation, is told so rather than quietly kept as the wrong person.
  if (viewer && ticket) {
    return (
      <AuthFrame panel={CHAIR_PANEL}>
        <SignedInAs email={viewer.email} provider={env().AUTH_PROVIDER === "clerk" ? "clerk" : "test"} backTo="/sign-in" />
      </AuthFrame>
    );
  }
  if (viewer) redirect("/dashboard");
  // Someone who already has an account only needs to sign in.
  if (env().AUTH_PROVIDER === "test" || !ticket || status === "sign_in") redirect("/sign-in");
  return (
    <AuthFrame panel={CHAIR_PANEL}>
      <ClerkAcceptInvitation ticket={ticket} />
    </AuthFrame>
  );
}
