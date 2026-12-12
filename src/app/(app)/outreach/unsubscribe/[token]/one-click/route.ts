import { NextResponse } from "next/server";
import { unsubscribeByLink } from "@/features/admin/outreach/requests";
import { visitorAddress } from "@/features/leads/protect";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (RFC 8058): a mail program's own Unsubscribe
 * button posts "List-Unsubscribe=One-Click" here, named in the message's
 * List-Unsubscribe header. Only a POST unsubscribes; opening the address
 * shows the page with its button.
 */
export async function POST(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  try {
    const result = await unsubscribeByLink(token, { address: visitorAddress(request.headers), oneClick: true });
    if (result === "busy") return new NextResponse("Too many requests. Try again later.", { status: 429, headers: { "Retry-After": "600" } });
    return new NextResponse(result === "done" ? "Unsubscribed." : "Not found", { status: result === "done" ? 200 : 404 });
  } catch (error) {
    logError("A one-click unsubscribe failed", error);
    return new NextResponse("Try again later.", { status: 500 });
  }
}

export async function GET(request: Request) {
  return NextResponse.redirect(new URL(new URL(request.url).pathname.replace(/\/one-click$/, ""), request.url), 303);
}
