import { sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { platformDb } from "@/server/db/client";

export const dynamic = "force-dynamic";

/** Says whether the app is up and can reach its database. */
export async function GET() {
  try {
    await platformDb().execute(sql`select 1`);
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false, problem: "database" }, { status: 503 });
  }
}
