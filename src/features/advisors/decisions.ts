import "server-only";
import { eq } from "drizzle-orm";
import { schema, siteDb } from "@/server/db/client";
import { appOrigin } from "@/server/invite-links";
import { logError } from "@/server/log";
import { sendSiteEmail } from "@/server/services/email";
import { readProfile } from "./rules";

/**
 * The email that tells a Trusted Advisor what became of the changes they
 * sent: approved and on the page, or not added. It goes in the chair's
 * name, and a reply reaches the chair. Never throws: the decision is
 * already kept.
 */

export function decisionMessage(input: { decision: "approved" | "discarded"; advisorName: string; siteName: string; link: string }): { subject: string; text: string; button: string } {
  const first = input.advisorName.trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Hello ${first},` : "Hello,";
  if (input.decision === "approved") {
    return {
      subject: "Your changes are on the page",
      button: "Open my profile",
      text: [hello, "", `The changes you sent to your profile on ${input.siteName} were approved. The page shows them now.`, "", "See or change your profile here:", input.link].join("\n"),
    };
  }
  return {
    subject: "About the changes to your profile",
    button: "Open my profile",
    text: [
      hello,
      "",
      `The changes you sent to your profile on ${input.siteName} were not added. Your page stays as it was.`,
      "",
      "If you have a question, reply to this email. You can change your profile and send it again here:",
      input.link,
    ].join("\n"),
  };
}

export async function tellAdvisorDecision(site: { id: string; slug: string; name: string }, advisorId: string, decision: "approved" | "discarded"): Promise<void> {
  try {
    const [row] = await siteDb(site.id, (tx) => tx.select({ email: schema.advisors.email, profile: schema.advisors.profile }).from(schema.advisors).where(eq(schema.advisors.id, advisorId)).limit(1));
    if (!row?.email) return;
    const message = decisionMessage({ decision, advisorName: readProfile(row.profile).name, siteName: site.name, link: `${appOrigin()}/advisor/${site.slug}` });
    await sendSiteEmail({ siteId: site.id, kind: decision === "approved" ? "advisor.changes_approved" : "advisor.changes_discarded", to: row.email, sender: "noreply", ...message });
  } catch (error) {
    logError("The email to the advisor about their changes could not be sent", error);
  }
}
