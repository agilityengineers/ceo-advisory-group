import "server-only";
import { eq } from "drizzle-orm";
import { requestEmail, requestSlackMessage, type NewRequest } from "@/features/dashboard-landing/request-rules";
import type { SlackMessage } from "@/features/slack/rules";
import { decryptSecret } from "@/server/crypto";
import { platformDb, schema } from "@/server/db/client";
import { superAdminEmails } from "@/server/env";
import { appOrigin } from "@/server/invitations";
import { logError, logWarning } from "@/server/log";
import { sendEmail } from "@/server/services/email";
import { slack, type SlackPostResult } from "@/server/services/slack";

/**
 * How the super admin hears that somebody asked for an invitation: an
 * email, then a post in the dashboard's own Slack channel, each while its
 * switch is on. Never throws: the request is already written down, and the
 * person is thanked whatever happens here.
 */
export async function announceRequest(dashboardId: string, request: NewRequest): Promise<void> {
  try {
    const { dashboards: d } = schema;
    const [dashboard] = await platformDb().select({ key: d.key, name: d.name, email: d.requestEmail, slack: d.requestSlack }).from(d).where(eq(d.id, dashboardId));
    if (!dashboard) return;
    const link = `${appOrigin()}/admin/dashboards/${dashboard.key}/requests`;
    if (dashboard.email) {
      const message = requestEmail(request, dashboard.name, link);
      // A reply goes to the person who asked.
      await Promise.all(
        [...new Set(superAdminEmails())].map((to) => sendEmail({ kind: "dashboard_request", to, sender: "noreply", fromName: dashboard.name, replyTo: request.email, button: "Open Requests", ...message })),
      );
    }
    if (dashboard.slack) await postToDashboardSlack(dashboardId, requestSlackMessage(request, dashboard.name, link));
  } catch (error) {
    logError("A new invitation request could not be announced", error);
  }
}

/** Posts with the dashboard's own connection and writes down how it went. Null when no channel is connected. */
export async function postToDashboardSlack(dashboardId: string, message: SlackMessage): Promise<SlackPostResult | null> {
  const { dashboardSlack: s } = schema;
  const [connection] = await platformDb().select({ secret: s.webhookCiphertext }).from(s).where(eq(s.dashboardId, dashboardId));
  if (!connection) return null;
  const result = await slack().post(decryptSecret(connection.secret), message);
  if (!result.ok) logWarning(`A Slack post failed: ${result.code}`);
  await platformDb()
    .update(s)
    .set({ lastPostAt: new Date(), lastPostError: result.ok ? null : result.reason })
    .where(eq(s.dashboardId, dashboardId));
  return result;
}
