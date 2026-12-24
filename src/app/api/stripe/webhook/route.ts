import { NextResponse } from "next/server";
import { handleStripeEvent } from "@/server/billing";

export const dynamic = "force-dynamic";

/**
 * Where Stripe tells the platform that a payment started, changed or
 * ended. Anyone can post here, so nothing is believed that Stripe did not
 * sign: the body is read exactly as it arrived and checked against the
 * endpoint's signing secret before anything else (src/server/billing.ts).
 */
export async function POST(request: Request) {
  const body = await request.text();
  const status = await handleStripeEvent(body, request.headers.get("stripe-signature"));
  return new NextResponse(null, { status });
}
