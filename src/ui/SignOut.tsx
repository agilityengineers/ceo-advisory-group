"use client";

import { useClerk } from "@clerk/nextjs";

function ClerkSignOut({ to, className }: { to: string; className?: string }) {
  const clerk = useClerk();
  return (
    <button type="button" className={className} onClick={() => clerk.signOut({ redirectUrl: to })}>
      Sign out
    </button>
  );
}

/**
 * Signs out through Clerk, or through the test sign-in when that is in
 * use. A Trusted Advisor goes back to their own sign-in.
 */
export function SignOut({ provider, to = "/sign-in", className }: { provider: "clerk" | "test"; to?: "/sign-in" | "/advisor/sign-in" | `/invite/${string}`; className?: string }) {
  if (provider === "test") {
    return (
      <form action="/api/test-auth/sign-out" method="post" className={className ? `${className}-form` : undefined}>
        <input type="hidden" name="next" value={to} />
        <button type="submit" className={className}>
          Sign out
        </button>
      </form>
    );
  }
  return <ClerkSignOut to={to} className={className} />;
}
