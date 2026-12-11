import { NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/server/env";
import { fakeAddDns, fakeWorld, resetFakeWorld } from "@/server/services/fake-world";

export const dynamic = "force-dynamic";

/**
 * Lets an automated test play the outside world: add a record "at the
 * chair's domain host", or look at what the stand-in services were asked
 * to do. Exists only when SERVICES_MODE=fake, which production refuses.
 */
function available(): boolean {
  const settings = env();
  return settings.SERVICES_MODE === "fake" && settings.NODE_ENV !== "production";
}

const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("add-dns"),
    type: z.enum(["CNAME", "TXT", "A"]),
    name: z.string().min(1).max(255),
    content: z.string().min(1).max(500),
  }),
  z.object({ action: z.literal("reset") }),
]);

export async function GET() {
  if (!available()) return new NextResponse("Not found", { status: 404 });
  const world = fakeWorld();
  return NextResponse.json({ dns: world.dns, sent: world.sent, calls: world.calls });
}

export async function POST(request: Request) {
  if (!available()) return new NextResponse("Not found", { status: 404 });
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Unknown command" }, { status: 400 });
  if (parsed.data.action === "reset") resetFakeWorld();
  else fakeAddDns(parsed.data);
  return NextResponse.json({ ok: true });
}
