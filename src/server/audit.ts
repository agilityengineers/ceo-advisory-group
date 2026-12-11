import "server-only";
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

export async function recordAudit(entry: AuditEntry, db: Db | SiteTx = platformDb()) {
  await db.insert(schema.auditLog).values({
    siteId: entry.siteId ?? null,
    actorUserId: entry.actorUserId ?? null,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    metadata: entry.metadata ?? {},
  });
}
