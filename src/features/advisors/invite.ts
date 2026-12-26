import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { emailAddress, line } from "@/features/leads/rules";
import { recordAudit } from "@/server/audit";
import { schema, siteDb } from "@/server/db/client";
import { createInvitation } from "@/server/invitations";
import { logInvite } from "@/server/invite-links";
import { sendSiteEmail } from "@/server/services/email";
import { advisorSlug, PROFESSION_MAX, startingProfile } from "./rules";
import { addProfession, AdvisorError, ensurePage, publicPageGroup, takenSlugs } from "./store";

/**
 * "Invite a Trusted Advisor". The invitation is the same kind the rest
 * of the team gets (`createInvitation`, role advisor), and the advisor's
 * profile is made at once, so the chair can see them, and edit their page,
 * before they first sign in.
 */

const inviteSchema = z.object({
  name: line(160).pipe(z.string().min(1, "Enter the advisor's name.")),
  email: z.string().min(1, "Enter the advisor's email address.").pipe(emailAddress),
  profession: line(PROFESSION_MAX),
});

export type Invited = { id: string; email: string; name: string; emailed: boolean; emailError?: string };

export async function inviteAdvisor(input: {
  site: { id: string; slug: string; name: string };
  actor: { userId: string; name: string };
  values: { name: string; email: string; profession: string };
}): Promise<Invited> {
  const parsed = inviteSchema.safeParse(input.values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[String(issue.path[0] ?? "")] ??= issue.message;
    throw new AdvisorError("Nothing was sent yet. Check the fields marked below.", fields);
  }
  const { name, email, profession } = parsed.data;
  const { site, actor } = input;

  const { id, invitationId, acceptUrl, groupName } = await siteDb(site.id, async (tx) => {
    const member = await tx
      .select({ role: schema.siteMembers.role })
      .from(schema.siteMembers)
      .innerJoin(schema.users, eq(schema.users.id, schema.siteMembers.userId))
      .where(and(eq(schema.users.email, email), eq(schema.siteMembers.status, "active")))
      .limit(1);
    if (member[0]) {
      throw new AdvisorError(
        member[0].role === "advisor" ? "That person is already one of your advisors." : "That person already signs in to your site as part of your team.",
        { email: "Use another email address." },
      );
    }
    const waiting = await tx
      .select({ id: schema.invitations.id })
      .from(schema.invitations)
      .where(and(eq(schema.invitations.email, email), eq(schema.invitations.status, "pending")))
      .limit(1);
    if (waiting[0]) throw new AdvisorError("An invitation is already waiting for that address.", { email: "Use another email address." });

    await ensurePage(tx, site.id);
    const invitation = await createInvitation(
      {
        siteId: site.id,
        email,
        name,
        role: "advisor",
        invitedByUserId: actor.userId,
        meta: { profession },
      },
      tx,
    );
    const slug = advisorSlug(name, await takenSlugs(tx));
    const [made] = await tx
      .insert(schema.advisors)
      .values({ siteId: site.id, slug, email, invitationId: invitation.id, profile: startingProfile(name, profession), createdByUserId: actor.userId })
      .returning({ id: schema.advisors.id });
    if (profession) await addProfession(tx, site.id, profession);
    await recordAudit(
      { siteId: site.id, actorUserId: actor.userId, action: "advisor.invited", targetType: "advisor", targetId: made.id, metadata: { email, slug } },
      tx,
    );
    // An advisor is not one of the team: the invitation names the group as visitors know it.
    const group = await publicPageGroup(tx);
    return { id: made.id, invitationId: invitation.id, acceptUrl: invitation.acceptUrl, groupName: group?.named ? group.name : "" };
  });

  const group = groupName || `${site.name} Trusted Advisors`;
  const sent = await sendSiteEmail({
    siteId: site.id,
    kind: "advisor_invitation",
    to: email,
    sender: "invite",
    subject: `You are invited to ${group}`,
    button: "Set your password",
    text: [
      `Hello ${name},`,
      "",
      `${actor.name} has invited you to the Trusted Advisors page of ${site.name}, as a member of ${group}.`,
      "",
      "Use this link to set your own password and sign in. Once you are in, you can keep your own profile up to date:",
      acceptUrl,
      "",
      "The link works for 30 days.",
    ].join("\n"),
  });
  logInvite(sent.status === "failed" ? "failed" : "sent", invitationId, sent.status === "failed" ? "email not sent" : "advisor");
  return { id, email, name, emailed: sent.status !== "failed", emailError: sent.status === "failed" ? sent.error : undefined };
}
