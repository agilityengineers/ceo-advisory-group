import { NextResponse } from "next/server";
import { unsubscribeByLink } from "@/features/admin/outreach/requests";

export const dynamic = "force-dynamic";

/**
 * One-click unsubscribe (RFC 8058): a mail program's own Unsubscribe
 * button posts "List-Unsubscribe=One-Click" here, named in the message's
 * List-Unsubscribe header. Only a POST unsubscribes; opening the address
 * shows the page with its button.
 */
export async function POST(_request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  try {
    const done = await unsubscribeByLink(token);
    return new NextResponse(done ? "Unsubscribed." : "Not found", { status: done ? 200 : 404 });
  } catch (error) {
    console.error("A one-click unsubscribe failed:", error instanceof Error ? error.message : "unknown error");
    return new NextResponse("Try again later.", { status: 500 });
  }
}

export async function GET(request: Request) {
  return NextResponse.redirect(new URL(new URL(request.url).pathname.replace(/\/one-click$/, ""), request.url), 303);
}
