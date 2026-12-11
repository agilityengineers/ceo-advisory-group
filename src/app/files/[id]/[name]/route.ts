import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { platformDb, schema } from "@/server/db/client";
import { fileStore } from "@/server/services/storage";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Serves a public file by its id. Private files are never served here:
 * they get their own routes, which check who is asking first.
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID.test(id)) return new NextResponse("Not found", { status: 404 });

  const rows = await platformDb().select().from(schema.files).where(eq(schema.files.id, id)).limit(1);
  const file = rows[0];
  if (!file || file.visibility !== "public") return new NextResponse("Not found", { status: 404 });

  if (file.sourceUrl) return NextResponse.redirect(file.sourceUrl, 302);
  if (!file.storageKey) return new NextResponse("Not found", { status: 404 });

  try {
    const { stream, size } = await fileStore().read(file.storageKey);
    const headers = new Headers({
      "Content-Type": file.contentType,
      "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
      "Cache-Control": "public, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    });
    if (size !== undefined) headers.set("Content-Length", String(size));
    return new NextResponse(stream, { headers });
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
}
