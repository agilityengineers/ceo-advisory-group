import "server-only";
import { currentImpersonation } from "@/server/auth/impersonation";
import { platformDb, schema, type Db, type SiteTx } from "@/server/db/client";

export type AuditEntry = {
  siteId?: string | null;
  actorUserId?: string | null;
  /** Dotted verb, such as "feature.switched" or "integration.connected". */
  action: string;
  targetType?: string;
  targetId?: string;
  /** Names, ids and before/after values. Never a key, token or password. */
  metadata?: Record<string, unknown>;
};

/**
 * Writes one line of the record. While the super admin is viewing as
 * someone, the line also names the super admin (`impersonator_user_id`):
 * `actor_user_id` is the person they were viewing as. That is worked out
 * here, so no caller can leave it out.
 */
export async function recordAudit(entry: AuditEntry, db: Db | SiteTx = platformDb()) {
  const viewingAs = await currentImpersonation();
  const actorUserId = entry.actorUserId ?? null;
  await db.insert(schema.auditLog).values({
    siteId: entry.siteId ?? null,
    actorUserId,
    // Left empty on a line already in the super admin's own name, such as stopping.
    impersonatorUserId: viewingAs && viewingAs.adminUserId !== actorUserId ? viewingAs.adminUserId : null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: entry.metadata ?? {},
  });
}
