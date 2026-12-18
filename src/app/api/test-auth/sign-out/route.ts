import { NextResponse } from "next/server";
import { TEST_SESSION_COOKIE } from "@/server/auth/identity";
import { IMPERSONATION_COOKIE } from "@/server/auth/impersonation";
import { env } from "@/server/env";

export async function POST(request: Request) {
  if (env().AUTH_PROVIDER !== "test") return new NextResponse("Not found", { status: 404 });
  const form = await request.formData().catch(() => null);
  // Only the two sign-in pages, or back to an invitation: never an address from outside.
  const asked = form?.get("next");
  const next =
    asked === "/advisor/sign-in" ? "/advisor/sign-in" : typeof asked === "string" && /^\/invite\/[A-Za-z0-9_-]{20,100}$/.test(asked) ? asked : "/sign-in";
  const response = new NextResponse(null, { status: 303, headers: { Location: next } });
  response.cookies.delete(TEST_SESSION_COOKIE);
  // Signing out ends "View as". The real sign-in does it by the session the row is tied to.
  response.cookies.delete(IMPERSONATION_COOKIE);
  return response;
}
