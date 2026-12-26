import "server-only";
import { eq } from "drizzle-orm";
import { PLATFORM } from "@/features/platform/identity";
import { platformDb, schema } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { appOrigin } from "@/server/invite-links";
import { logError } from "@/server/log";
import { sendEmail, sendSiteEmail } from "@/server/services/email";

/**
 * The email a person gets once their invitation has become a way in: it
 * says they are in and where to sign in next time. An invitation's link
 * works once, so this is the message they keep.
 *
 * A chair, co-chair or assistant hears from the platform: it is their
 * account. A Trusted Advisor hears from the site, in its chair's name:
 * they are a guest of that chair's group, and never one of the team.
 *
 * Never throws. The person is signed in whatever happens here.
 */

export type Accepted = { siteId: string; role: SiteRole; email: string; name: string | null };

/** "Jane" for "Jane Doe". Empty when no name was kept with the invitation. */
function firstName(name: string | null): string {
  return (name ?? "").trim().split(/\s+/)[0] ?? "";
}

export function welcomeMessage(input: { role: SiteRole; siteName: string; siteSlug: string; name: string | null; origin: string }): { subject: string; text: string; button: string } | null {
  const first = firstName(input.name);
  const hello = first ? `Hello ${first},` : "Hello,";
  if (input.role === "advisor") {
    return {
      subject: `Your Trusted Advisor profile on ${input.siteName}`,
      button: "Sign in",
      text: [
        hello,
        "",
        `You are signed in, and your profile on the Trusted Advisors page of ${input.siteName} is yours to keep up to date.`,
        "",
        "Sign in any time here:",
        `${input.origin}/advisor/sign-in?site=${encodeURIComponent(input.siteSlug)}`,
        "",
        "Keep this email, so you can find your way back.",
      ].join("\n"),
    };
  }
  if (input.role !== "chair" && input.role !== "co_chair" && input.role !== "assistant") return null;
  return {
    subject: `Welcome to ${PLATFORM.name}`,
    button: "Sign in",
    text: [
      hello,
      "",
      input.role === "assistant" ? `You now have access to ${input.siteName} on ${PLATFORM.name}.` : `Your account is set up. ${input.siteName} is yours to work on in ${PLATFORM.name}.`,
      "",
      "Sign in any time here:",
      `${input.origin}/sign-in`,
      "",
      "Keep this email, so you can find your way back.",
    ].join("\n"),
  };
}

/** One welcome for each invitation just accepted. */
export async function sendWelcomes(accepted: Accepted[]): Promise<void> {
  for (const one of accepted) {
    try {
      const [site] = await platformDb().select({ name: schema.sites.name, slug: schema.sites.slug }).from(schema.sites).where(eq(schema.sites.id, one.siteId)).limit(1);
      if (!site) continue;
      const message = welcomeMessage({ role: one.role, siteName: site.name, siteSlug: site.slug, name: one.name, origin: appOrigin() });
      if (!message) continue;
      if (one.role === "advisor") await sendSiteEmail({ siteId: one.siteId, kind: "welcome_advisor", to: one.email, sender: "noreply", ...message });
      else await sendEmail({ siteId: one.siteId, kind: "welcome", to: one.email, sender: "noreply", ...message });
    } catch (error) {
      logError("The welcome email could not be sent", error);
    }
  }
}
