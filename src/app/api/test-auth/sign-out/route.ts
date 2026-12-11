import { NextResponse } from "next/server";
import { TEST_SESSION_COOKIE } from "@/server/auth/identity";
import { env } from "@/server/env";

export async function POST() {
  if (env().AUTH_PROVIDER !== "test") return new NextResponse("Not found", { status: 404 });
  const response = new NextResponse(null, { status: 303, headers: { Location: "/sign-in" } });
  response.cookies.delete(TEST_SESSION_COOKIE);
  return response;
}
