import { redirect } from "next/navigation";
import { advisorPanelFor } from "@/features/advisors/sign-in";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { ClerkSignIn } from "@/features/auth/ClerkSignIn";
import { TestSignIn } from "@/features/auth/TestSignIn";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";

export const metadata = { title: "Trusted Advisor sign-in" };

/**
 * Trusted Advisor sign-in. Design file: AdvisorSignIn.dc.html. The same
 * sign-in as the chairs', with the advisor's own panel and wording, and
 * it lands on the advisor's own screen. "Keep me signed in" is left out:
 * Clerk sets one session length for everyone.
 */
export default async function AdvisorSignInPage(props: { searchParams: Promise<{ site?: string; invited?: string }> }) {
  if (await getViewer()) redirect("/advisor");
  const { site, invited } = await props.searchParams;
  return (
    <AuthFrame panel={await advisorPanelFor(typeof site === "string" ? site : undefined)}>
      {env().AUTH_PROVIDER === "test" ? <TestSignIn invited={invited} advisor /> : <ClerkSignIn advisor />}
    </AuthFrame>
  );
}
