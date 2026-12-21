import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { finishSlackConnect, SLACK_CONNECT_COOKIE } from "@/features/slack/connect";
import { siteOrigin } from "@/features/front-page/metadata";
import { NotAllowedError } from "@/server/auth/guards";
import { appHosts } from "@/server/env";
import { logError } from "@/server/log";

export const dynamic = "force-dynamic";

/**
 * Where Slack sends a chair back after they chose a channel. The checks,
 * the person's access included, are in finishSlackConnect; this only reads
 * the request and goes back to Profile & integrations.
 */
export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const jar = await cookies();
  const cookie = jar.get(SLACK_CONNECT_COOKIE)?.value;
  try {
    const back = await finishSlackConnect({ cookie, state: query.get("state"), code: query.get("code"), error: query.get("error") });
    // Used once, whatever happened.
    jar.delete({ name: SLACK_CONNECT_COOKIE, path: "/integrations/slack" });
    return NextResponse.redirect(`${siteOrigin(appHosts()[0] ?? "")}${back}`, 303);
  } catch (error) {
    if (error instanceof NotAllowedError) return new NextResponse("Not found", { status: 404 });
    logError("Connect Slack could not finish", error);
    return new NextResponse("Something went wrong. Go back and try again.", { status: 500 });
  }
}
