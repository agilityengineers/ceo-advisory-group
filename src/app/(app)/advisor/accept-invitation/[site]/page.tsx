import { redirect } from "next/navigation";
import { advisorPanelFor } from "@/features/advisors/sign-in";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { ClerkAcceptInvitation } from "@/features/auth/ClerkAcceptInvitation";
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
  if (await getViewer()) redirect("/advisor");
  const { site } = await props.params;
  const { __clerk_ticket: ticket, __clerk_status: status } = await props.searchParams;
  const signIn = `/advisor/sign-in?site=${encodeURIComponent(site)}`;
  // Someone who already has an account only needs to sign in.
  if (env().AUTH_PROVIDER === "test" || !ticket || status === "sign_in") redirect(signIn);
  return (
    <AuthFrame panel={await advisorPanelFor(site)}>
      <ClerkAcceptInvitation ticket={ticket} destination="/advisor" />
    </AuthFrame>
  );
}
