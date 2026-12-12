import { NextResponse } from "next/server";
import { signTestSession, TEST_SESSION_COOKIE } from "@/server/auth/identity";
import { env } from "@/server/env";

/** Test sign-in. Exists only when AUTH_PROVIDER=test, which production refuses. */
export async function POST(request: Request) {
  const settings = env();
  if (settings.AUTH_PROVIDER !== "test" || !settings.AUTH_TEST_SECRET) {
    return new NextResponse("Not found", { status: 404 });
  }
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return new NextResponse("Enter an email address.", { status: 400 });
  }
  // A Trusted Advisor signing in on their own sign-in lands on their own screen.
  const next = form.get("next") === "/advisor" ? "/advisor" : "/dashboard";
  const response = new NextResponse(null, { status: 303, headers: { Location: next } });
  response.cookies.set(TEST_SESSION_COOKIE, signTestSession(email, settings.AUTH_TEST_SECRET), {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
  });
  return response;
}
