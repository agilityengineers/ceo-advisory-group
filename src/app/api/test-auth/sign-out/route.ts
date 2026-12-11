import { NextResponse } from "next/server";
import { TEST_SESSION_COOKIE } from "@/server/auth/identity";
import { env } from "@/server/env";

export async function POST(request: Request) {
  if (env().AUTH_PROVIDER !== "test") return new NextResponse("Not found", { status: 404 });
  const form = await request.formData().catch(() => null);
  // Only the two sign-in pages: never an address from outside.
  const next = form?.get("next") === "/advisor/sign-in" ? "/advisor/sign-in" : "/sign-in";
  const response = new NextResponse(null, { status: 303, headers: { Location: next } });
  response.cookies.delete(TEST_SESSION_COOKIE);
  return response;
}
