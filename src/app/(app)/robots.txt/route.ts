import { NextResponse } from "next/server";

/** Never tried while the app is built, like every robots file here. */
export const dynamic = "force-dynamic";

/**
 * The robots file of the address sign-in and the dashboards live at.
 * Nothing there is to be listed, and each page says so itself. A search
 * engine kept from reading a page would never see it say so, so reading
 * is allowed.
 */
export function GET() {
  return new NextResponse("User-agent: *\nAllow: /\n", { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, max-age=300" } });
}
