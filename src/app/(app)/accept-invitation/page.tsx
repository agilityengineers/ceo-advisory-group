import { redirect } from "next/navigation";
import { AuthFrame, CHAIR_PANEL } from "@/features/auth/AuthFrame";
import { ClerkAcceptInvitation } from "@/features/auth/ClerkAcceptInvitation";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";

export const metadata = { title: "Accept your invitation" };

export default async function AcceptInvitationPage(props: {
  searchParams: Promise<{ __clerk_ticket?: string; __clerk_status?: string }>;
}) {
  if (await getViewer()) redirect("/dashboard");
  const { __clerk_ticket: ticket, __clerk_status: status } = await props.searchParams;
  // Someone who already has an account only needs to sign in.
  if (env().AUTH_PROVIDER === "test" || !ticket || status === "sign_in") redirect("/sign-in");
  return (
    <AuthFrame panel={CHAIR_PANEL}>
      <ClerkAcceptInvitation ticket={ticket} />
    </AuthFrame>
  );
}
