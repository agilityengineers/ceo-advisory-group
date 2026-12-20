import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { beginSlackConnect, SLACK_CONNECT_COOKIE, slackConnectCookieOptions } from "@/features/slack/connect";
import { NotAllowedError } from "@/server/auth/guards";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/** "Connect Slack": checks who is asking (beginSlackConnect), then sends them to Slack to choose a channel. */
export async function GET(request: Request) {
  const slug = new URL(request.url).searchParams.get("site") ?? "";
  try {
    const { to, cookie } = await beginSlackConnect(slug);
    (await cookies()).set(SLACK_CONNECT_COOKIE, cookie, slackConnectCookieOptions(process.env.NODE_ENV === "production"));
    return NextResponse.redirect(to, 303);
  } catch (error) {
    if (error instanceof NotAllowedError) return new NextResponse("Not found", { status: 404 });
    logError("Connect Slack could not start", error);
    return new NextResponse("Something went wrong. Go back and try again.", { status: 500 });
  }
}
