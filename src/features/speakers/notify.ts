import "server-only";
import { eq } from "drizzle-orm";
import { publicOrigin } from "@/features/front-page/metadata";
import { emailAddress } from "@/features/leads/rules";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import { logError } from "@/server/log";
import { failureMessage, sendSiteEmail } from "@/server/services/email";
import { readDoc, speakerEditPath, speakerPath } from "./rules";
import { SpeakerError } from "./store";

/**
 * The two emails a speaker gets, both in the chair's name: their link,
 * when the chair sends it, and word that what they sent was approved.
 *
 * The access code is never in an email. The chair sends it apart, by text
 * or phone: a link and its code in one inbox are no lock at all.
 *
 * The speaker's address is the chair's own note of how to reach them. It
 * is kept with the speaker, shown only on the chair's screen, and is no
 * part of the page.
 */

type Site = { id: string; slug: string; name: string };

const firstWord = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function speakerLinkMessage(input: { speakerName: string; siteName: string; link: string }): { subject: string; text: string; button: string } {
  const first = firstWord(input.speakerName);
  return {
    subject: `Your speaker page with ${input.siteName}`,
    button: "Open my speaker page",
    text: [
      first ? `Hello ${first},` : "Hello,",
      "",
      `A page has been set up for your talk with ${input.siteName}. You can add more about each talk, and files and links for the group.`,
      "",
      "Open your page here:",
      input.link,
      "",
      "You will be asked for an access code. It comes to you separately, by text or phone.",
      "",
      "Nothing you add shows on the page until it is approved.",
    ].join("\n"),
  };
}

export function speakerApprovedMessage(input: { speakerName: string; siteName: string; pageUrl: string | null }): { subject: string; text: string; button?: string } {
  const first = firstWord(input.speakerName);
  return {
    subject: "Your speaker page details are approved",
    button: input.pageUrl ? "See the page" : undefined,
    text: [
      first ? `Hello ${first},` : "Hello,",
      "",
      `The details you sent for your speaker page with ${input.siteName} were approved. Thank you.`,
      "",
      ...(input.pageUrl ? ["They show on the page the next time it is published:", input.pageUrl] : ["They show on the page once it is published."]),
    ].join("\n"),
  };
}

/** "Email the link": sends the speaker their link and keeps where it went. Refused until a code is set, because the link opens nothing before that. */
export async function emailSpeakerLink(input: { site: Site; id: string; email: string; actorUserId: string }): Promise<{ to: string }> {
  const { site } = input;
  const parsed = emailAddress.safeParse(input.email.trim());
  if (!parsed.success) throw new SpeakerError("Enter the speaker's email address.");
  const to = parsed.data;
  const [row] = await siteDb(site.id, (tx) =>
    tx
      .select({ slug: schema.speakers.slug, draft: schema.speakers.draft, accessOn: schema.speakers.accessOn, codeHash: schema.speakers.accessCodeHash })
      .from(schema.speakers)
      .where(eq(schema.speakers.id, input.id))
      .limit(1),
  );
  if (!row) throw new SpeakerError("That speaker is no longer on this site.");
  if (!row.accessOn) throw new SpeakerError("Switch on Speaker access first.");
  if (!row.codeHash) throw new SpeakerError("Set a code first. The link opens once you set one.");

  const message = speakerLinkMessage({ speakerName: readDoc(row.draft).name, siteName: site.name, link: `${await publicOrigin(site)}${speakerEditPath(row.slug)}` });
  const sent = await sendSiteEmail({ siteId: site.id, kind: "speaker.link", to, sender: "invite", ...message });
  if (sent.status === "failed") throw new SpeakerError(failureMessage(sent));

  await siteDb(site.id, async (tx) => {
    await tx.update(schema.speakers).set({ contactEmail: to, linkEmailedAt: new Date() }).where(eq(schema.speakers.id, input.id));
    // The address is the chair's private note: it stays out of the record of who did what.
    await recordAudit({ siteId: site.id, actorUserId: input.actorUserId, action: "speaker.link_emailed", targetType: "speaker", targetId: input.id }, tx);
  });
  return { to };
}

/** Tells the speaker that what they sent was approved, where the chair has emailed them before. Never throws. */
export async function tellSpeakerApproved(site: Site, id: string): Promise<void> {
  try {
    const [row] = await siteDb(site.id, (tx) =>
      tx
        .select({ slug: schema.speakers.slug, draft: schema.speakers.draft, status: schema.speakers.status, contactEmail: schema.speakers.contactEmail })
        .from(schema.speakers)
        .where(eq(schema.speakers.id, id))
        .limit(1),
    );
    if (!row?.contactEmail) return;
    const pageUrl = row.status === "published" ? `${await publicOrigin(site)}${speakerPath(row.slug)}` : null;
    const message = speakerApprovedMessage({ speakerName: readDoc(row.draft).name, siteName: site.name, pageUrl });
    await sendSiteEmail({ siteId: site.id, kind: "speaker.submission_approved", to: row.contactEmail, sender: "noreply", ...message });
  } catch (error) {
    logError("The email to the speaker about their details could not be sent", error);
  }
}
