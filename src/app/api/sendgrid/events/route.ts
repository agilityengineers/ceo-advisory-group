import { NextResponse } from "next/server";
import { handleSendgridEvents, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/server/email-events";

export const dynamic = "force-dynamic";

/**
 * Where SendGrid tells the platform what became of a message: delivered,
 * bounced, dropped or marked as spam. Anyone can post here, so nothing is
 * believed that SendGrid did not sign: the body is read exactly as it
 * arrived and checked against SendGrid's public key before anything else
 * (src/server/email-events.ts).
 */
export async function POST(request: Request) {
  const body = await request.text();
  const status = await handleSendgridEvents(body, request.headers.get(SIGNATURE_HEADER), request.headers.get(TIMESTAMP_HEADER));
  return new NextResponse(null, { status });
}
