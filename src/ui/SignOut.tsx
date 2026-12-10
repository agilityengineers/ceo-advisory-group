"use client";

import { useClerk } from "@clerk/nextjs";

function ClerkSignOut() {
  const clerk = useClerk();
  return (
    <button type="button" onClick={() => clerk.signOut({ redirectUrl: "/sign-in" })}>
      Sign out
    </button>
  );
}

/** Signs out through Clerk, or through the test sign-in when that is in use. */
export function SignOut({ provider }: { provider: "clerk" | "test" }) {
  if (provider === "test") {
    return (
      <form action="/api/test-auth/sign-out" method="post">
        <button type="submit">Sign out</button>
      </form>
    );
  }
  return <ClerkSignOut />;
}
