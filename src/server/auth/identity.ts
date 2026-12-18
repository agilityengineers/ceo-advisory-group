import "server-only";
import { createHmac } from "node:crypto";
import { cookies } from "next/headers";
import { safeEqual } from "@/server/crypto";
import { env } from "@/server/env";

/**
 * Who is signed in, according to the sign-in service.
 *
 * Clerk is the real provider. The "test" provider exists so automated
 * tests can sign in as different people without a Clerk account; it is
 * refused outright in production (see env.ts).
 */
export type Identity = {
  /** The sign-in service's id for the person. */
  externalId: string;
  /**
   * The sign-in service's id for this one sign-in, when it has one. "View
   * as" is tied to it, so signing out ends it. The test sign-in has none.
   */
  sessionId: string | null;
  /** Loads the verified email and name. Only called the first time we see someone. */
  loadProfile(): Promise<{ email: string; firstName: string | null; lastName: string | null } | null>;
};

export const TEST_SESSION_COOKIE = "cag_test_session";

export function signTestSession(email: string, secret: string): string {
  const payload = Buffer.from(email.toLowerCase(), "utf8").toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function readTestSession(value: string | undefined, secret: string | undefined): string | null {
  if (!value || !secret) return null;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", secret).update(payload).digest("base64url");
  if (!safeEqual(signature, expected)) return null;
  return Buffer.from(payload, "base64url").toString("utf8");
}

export async function currentIdentity(): Promise<Identity | null> {
  if (env().AUTH_PROVIDER === "test") {
    const jar = await cookies();
    const email = readTestSession(jar.get(TEST_SESSION_COOKIE)?.value, env().AUTH_TEST_SECRET);
    if (!email) return null;
    return {
      externalId: `test:${email}`,
      sessionId: null,
      loadProfile: async () => ({ email, firstName: null, lastName: null }),
    };
  }

  const { auth, currentUser } = await import("@clerk/nextjs/server");
  const { userId, sessionId } = await auth();
  if (!userId) return null;
  return {
    externalId: userId,
    sessionId: sessionId ?? null,
    loadProfile: async () => {
      const user = await currentUser();
      const primary = user?.primaryEmailAddress;
      // Only a verified address may claim invitations or super admin rights.
      if (!user || !primary || primary.verification?.status !== "verified") return null;
      return {
        email: primary.emailAddress.toLowerCase(),
        firstName: user.firstName,
        lastName: user.lastName,
      };
    },
  };
}
