import { redirect } from "next/navigation";
import { advisorPanelFor } from "@/features/advisors/sign-in";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { ClerkAcceptInvitation } from "@/features/auth/ClerkAcceptInvitation";
import { SignedInAs } from "@/features/invite/SignedInAs";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";

export const metadata = { title: "Accept your invitation" };

/**
 * The page a Trusted Advisor's invitation link opens: the same as the
 * team's, with the advisor's panel, and it lands on their own screen.
 */
export default async function AdvisorAcceptInvitationPage(props: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ __clerk_ticket?: string; __clerk_status?: string }>;
}) {
  const { site } = await props.params;
  const { __clerk_ticket: ticket, __clerk_status: status } = await props.searchParams;
  const viewer = await getViewer();
  // Someone else signed in on this browser is told so, never quietly kept.
  if (viewer && ticket) {
    return (
      <AuthFrame panel={await advisorPanelFor(site)}>
        <SignedInAs email={viewer.email} provider={env().AUTH_PROVIDER === "clerk" ? "clerk" : "test"} backTo="/sign-in" />
      </AuthFrame>
    );
  }
  if (viewer) redirect("/advisor");
  const signIn = `/advisor/sign-in?site=${encodeURIComponent(site)}`;
  // Someone who already has an account only needs to sign in.
  if (env().AUTH_PROVIDER === "test" || !ticket || status === "sign_in") redirect(signIn);
  return (
    <AuthFrame panel={await advisorPanelFor(site)}>
      <ClerkAcceptInvitation ticket={ticket} destination="/advisor" />
    </AuthFrame>
  );
}
