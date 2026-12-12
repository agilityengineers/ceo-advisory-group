import "server-only";
import { createHash } from "node:crypto";
import { and, count, eq, gt, lt } from "drizzle-orm";
import { platformDb, schema } from "@/server/db/client";

/**
 * The limit on forms anyone can send that belong to no site, such as the
 * join and feedback forms a chair reaches from Chair outreach. The same
 * rule as a site's public forms (src/features/leads/protect.ts), counted
 * in the platform's own table.
 */
export async function allowPlatformForm(input: { form: string; address: string; max: number; windowMinutes: number; now?: Date }): Promise<boolean> {
  const now = input.now ?? new Date();
  const since = new Date(now.getTime() - input.windowMinutes * 60_000);
  const addressHash = createHash("sha256").update(`platform:${input.address}`).digest("hex");
  return platformDb().transaction(async (tx) => {
    await tx.delete(schema.platformFormHits).where(lt(schema.platformFormHits.createdAt, new Date(now.getTime() - 24 * 60 * 60_000)));
    const [{ sent }] = await tx
      .select({ sent: count() })
      .from(schema.platformFormHits)
      .where(
        and(
          eq(schema.platformFormHits.form, input.form),
          eq(schema.platformFormHits.addressHash, addressHash),
          gt(schema.platformFormHits.createdAt, since),
        ),
      );
    if (Number(sent) >= input.max) return false;
    await tx.insert(schema.platformFormHits).values({ form: input.form, addressHash, createdAt: now });
    return true;
  });
}
