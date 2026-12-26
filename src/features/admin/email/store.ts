import "server-only";
import { desc, eq, gt, sql } from "drizzle-orm";
import { DEFAULT_TIME_ZONE, formatStamp } from "@/features/time/zones";
import { NotAllowedError } from "@/server/auth/guards";
import type { Viewer } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { env, platformContactEmail, platformSenders } from "@/server/env";
import { appOrigin } from "@/server/invite-links";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { kindLabel, outcomeOf, type EmailRow, type EmailView, type Outcome } from "./rules";

/**
 * The Email screen: every message the platform sent, for every site, and
 * what became of it. Only the super admin may look across sites, so this
 * checks for the super admin itself, whatever the page already checked.
 * It reads and changes nothing.
 */

type Admin = Pick<Viewer, "userId" | "isSuperAdmin" | "impersonatedBy" | "memberships">;

const SHOWN = 300;
const DAYS = 30;

const NO_COUNTS: Record<Outcome, number> = { delivered: 0, sent: 0, delayed: 0, bounced: 0, dropped: 0, spam: 0, failed: 0, not_sent: 0 };

/** The super admin's own site's time zone, as on Chair outreach. */
async function ownZone(viewer: Admin): Promise<string> {
  const own = viewer.memberships.find((m) => m.role === "chair" || m.role === "co_chair");
  const site = own ? await findSiteBySlug(own.siteSlug) : null;
  return site?.timeZone ?? DEFAULT_TIME_ZONE;
}

export async function loadEmailView(viewer: Admin, now: Date = new Date()): Promise<EmailView> {
  if (!viewer.isSuperAdmin || viewer.impersonatedBy) throw new NotAllowedError();
  const log = schema.emailLog;
  const since = new Date(now.getTime() - DAYS * 24 * 60 * 60 * 1000);
  const [zone, latest, tally] = await Promise.all([
    ownZone(viewer),
    platformDb()
      .select({
        id: log.id,
        createdAt: log.createdAt,
        to: log.toEmail,
        kind: log.kind,
        subject: log.subject,
        fromName: log.fromName,
        status: log.status,
        delivery: log.delivery,
        deliveryDetail: log.deliveryDetail,
        error: log.error,
        site: schema.sites.name,
      })
      .from(log)
      .leftJoin(schema.sites, eq(schema.sites.id, log.siteId))
      .orderBy(desc(log.createdAt), desc(log.id))
      .limit(SHOWN),
    platformDb()
      .select({ status: log.status, delivery: log.delivery, count: sql<number>`count(*)::int` })
      .from(log)
      .where(gt(log.createdAt, since))
      .groupBy(log.status, log.delivery),
  ]);

  const counts = { ...NO_COUNTS };
  for (const group of tally) counts[outcomeOf(group)] += group.count;
  const rows: EmailRow[] = latest.map((row) => {
    const outcome = outcomeOf(row);
    return {
      id: row.id,
      when: formatStamp(row.createdAt, zone),
      to: row.to,
      kind: row.kind,
      what: kindLabel(row.kind),
      subject: row.subject,
      fromName: row.fromName ?? "",
      site: row.site ?? "",
      outcome,
      detail: (outcome === "failed" ? row.error : row.deliveryDetail) ?? "",
    };
  });
  const senders = platformSenders();
  return {
    rows,
    counts,
    reporting: Boolean(env().SENDGRID_WEBHOOK_PUBLIC_KEY?.trim()),
    webhookAddress: `${appOrigin()}/api/sendgrid/events`,
    senders: { invitation: senders.invite, outreach: senders.chairInvite, notices: senders.noreply, replies: platformContactEmail() },
  };
}
