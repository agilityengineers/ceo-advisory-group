import { redirect } from "next/navigation";
import { AuthFrame, CHAIR_PANEL } from "@/features/auth/AuthFrame";
import { ClerkSignIn } from "@/features/auth/ClerkSignIn";
import { TestSignIn } from "@/features/auth/TestSignIn";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";

export const metadata = { title: "Sign in" };

export default async function SignInPage(props: { searchParams: Promise<{ invited?: string }> }) {
  if (await getViewer()) redirect("/dashboard");
  const { invited } = await props.searchParams;
  return (
    <AuthFrame panel={CHAIR_PANEL}>
      {env().AUTH_PROVIDER === "test" ? <TestSignIn invited={invited} /> : <ClerkSignIn />}
    </AuthFrame>
  );
}
