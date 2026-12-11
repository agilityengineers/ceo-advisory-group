import "server-only";
import { createHash } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { schema, siteDb } from "@/server/db/client";
import { allowPlatformForm } from "@/server/platform-forms";
import { VISITOR_HEADER, visitorAddressFor } from "@/server/tenancy/host";

/**
 * What stands between a public form and a robot: a field people never
 * see, and a limit on how many forms one address may send in a short
 * while. There is no captcha.
 */

/** The name of the hidden field. It reads like something a robot fills in. */
export const HONEYPOT_FIELD = "website";

/** True when the hidden field was filled in: a person never sees it. */
export function honeypotTripped(formData: FormData): boolean {
  const value = formData.get(HONEYPOT_FIELD);
  return typeof value === "string" && value.trim() !== "";
}

export const RATE_LIMIT = { max: 5, windowMinutes: 10 } as const;
export const TOO_MANY = "Too many requests came from your connection in a short time. Wait a few minutes, then try again.";

/**
 * The visitor's address, as the request proxy worked it out (see
 * visitorAddressFor). A request the proxy did not see is judged by the
 * last X-Forwarded-For entry, the one a visitor cannot write.
 */
export function visitorAddress(headers: { get(name: string): string | null }): string {
  return headers.get(VISITOR_HEADER)?.slice(0, 64) || visitorAddressFor(headers, false);
}

/** The address is kept only as a hash, tied to the site, so it cannot be read back or matched across sites. */
function hashAddress(siteId: string, address: string): string {
  return createHash("sha256").update(`${siteId}:${address}`).digest("hex");
}

/**
 * Counts this form against the address it came from. Returns false, and
 * counts nothing, once the address has sent its share for the window.
 * Rows older than a day are cleared as it goes.
 */
export async function allowPublicForm(input: { siteId: string | null; form: string; address: string; now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  // A form that belongs to no site, such as a chair's join link, is counted by the platform.
  if (input.siteId === null) return allowPlatformForm({ form: input.form, address: input.address, now, ...RATE_LIMIT });
  const siteId = input.siteId;
  const since = new Date(now.getTime() - RATE_LIMIT.windowMinutes * 60_000);
  const addressHash = hashAddress(siteId, input.address);
  return siteDb(siteId, async (tx) => {
    await tx.delete(schema.publicFormHits).where(lt(schema.publicFormHits.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)));
    const [{ sent }] = await tx
      .select({ sent: count() })
      .from(schema.publicFormHits)
      .where(
        and(
          eq(schema.publicFormHits.form, input.form),
          eq(schema.publicFormHits.addressHash, addressHash),
          gt(schema.publicFormHits.createdAt, since),
        ),
      );
    if (Number(sent) >= RATE_LIMIT.max) return false;
    await tx.insert(schema.publicFormHits).values({ siteId, form: input.form, addressHash, createdAt: now });
    return true;
  });
}
