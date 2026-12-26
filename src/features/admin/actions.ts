"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { ASK_FIELDS, guestFormSchema } from "@/features/meetings/rules";
import { ACCOUNT_LEVELS, LEVEL_LABEL } from "@/features/access/levels";
import { AccountLevelError, setAccountLevel } from "@/server/account-levels";
import { recordAudit } from "@/server/audit";
import { assertSuperAdmin, NotAllowedError } from "@/server/auth/guards";
import { ChairSiteError, createChairSite, freshChairInviteLink, sendChairInviteEmail } from "@/server/chair-sites";
import { platformDb, schema } from "@/server/db/client";
import { DomainError, refreshSiteDomain } from "@/server/domains";
import { moveSiteName } from "@/server/more-domains";
import { SendToChairError, setHomeSite } from "./main-site/store";
import { FeatureSwitchError, setSiteFeature } from "@/server/features";
import { saveLink, saveUpload, UploadError } from "@/server/files";
import { logInvite } from "@/server/invite-links";
import { sendEmail } from "@/server/services/email";
import { forgetSiteCache, starterAddress } from "@/server/tenancy/sites";
import {
  MENU_COLLAPSE_MODES,
  MENU_GROUPING_MODES,
  MENU_SCROLL_MODES,
  START_PAGES,
  normalizeDashboardPreferences,
  type DashboardPreferences,
} from "@/ui/dashboard-prefs";
import type { SwitchResult } from "@/ui/Switch";
import { logError } from "@/server/log";
import { saveGuestForm, saveIndustries } from "./guest-forms";

/**
 * Super admin actions. Each one proves the caller is the super admin
 * before it does anything: the page's own check does not cover them.
 */

const PAGE = "/admin/sites";

export type FormState = {
  ok: boolean;
  message?: string;
  /** The work was done, but an email it needed did not go: shown as an error. */
  emailFailed?: boolean;
  errors?: Record<string, string>;
};

function friendly(error: unknown): string {
  if (error instanceof NotAllowedError) return error.message;
  if (error instanceof FeatureSwitchError) return error.message;
  if (error instanceof AccountLevelError) return error.message;
  if (error instanceof DomainError) return error.message;
  if (error instanceof SendToChairError) return error.message;
  if (error instanceof UploadError) return error.message;
  logError("An All chair sites action failed", error);
  return "Something went wrong. Nothing was changed. Try again.";
}

export async function switchFeatureAction(
  siteId: string,
  featureKey: string,
  enabled: boolean,
): Promise<SwitchResult> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z
      .object({ siteId: z.uuid(), featureKey: z.string().min(1).max(80), enabled: z.boolean() })
      .parse({ siteId, featureKey, enabled });
    await setSiteFeature({ ...parsed, actorUserId: viewer.userId });
    revalidatePath(PAGE);
    return { ok: true };
  } catch (error) {
    revalidatePath(PAGE);
    return { ok: false, message: friendly(error) };
  }
}

/** Account levels: the super admin gives a chair site Free, Paid or Complimentary. */
export async function setAccountLevelAction(siteId: string, level: string): Promise<{ ok: boolean; message: string }> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z.object({ siteId: z.uuid(), level: z.enum(ACCOUNT_LEVELS) }).parse({ siteId, level });
    const { to } = await setAccountLevel({ ...parsed, actorUserId: viewer.userId, how: "by_hand" });
    revalidatePath(PAGE);
    return { ok: true, message: `Saved: ${LEVEL_LABEL[to]}.` };
  } catch (error) {
    revalidatePath(PAGE);
    return { ok: false, message: friendly(error) };
  }
}

/** Names under the main domain: the super admin moves one from the site that holds it to another. */
export async function moveSiteNameAction(addressId: string, toSiteId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const viewer = await assertSuperAdmin();
    const parsed = z.object({ addressId: z.uuid(), toSiteId: z.uuid() }).parse({ addressId, toSiteId });
    const moved = await moveSiteName(viewer, parsed);
    revalidatePath(PAGE);
    return { ok: true, message: `Moved ${moved.label} from ${moved.from} to ${moved.to}.` };
  } catch (error) {
    revalidatePath(PAGE);
    return { ok: false, message: friendly(error) };
  }
}

/** The home site: whose board takes requests that belong to no chair. "" for none. */
export async function setHomeSiteAction(siteId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const viewer = await assertSuperAdmin();
    const { name } = await setHomeSite(viewer, siteId === "" ? null : z.uuid().parse(siteId));
    revalidatePath(PAGE);
    return { ok: true, message: name ? `Saved. New requests with no chair go to ${name}.` : "Saved. Requests on the main site stay on its own board." };
  } catch (error) {
    revalidatePath(PAGE);
    return { ok: false, message: friendly(error) };
  }
}

const verifySchema = z.object({
  siteId: z.uuid(),
  groupId: z.uuid(),
  howVerified: z.string().trim().max(300).optional(),
});

/** Marks one Trusted Advisor group verified, which unlocks its site's page switch. */
export async function markVerifiedAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const input = verifySchema.parse({
      siteId: formData.get("siteId"),
      groupId: formData.get("groupId"),
      howVerified: formData.get("howVerified") ?? undefined,
    });
    const db = platformDb();
    const existing = await db
      .select()
      .from(schema.groupVerifications)
      .where(and(eq(schema.groupVerifications.groupId, input.groupId), eq(schema.groupVerifications.siteId, input.siteId)))
      .limit(1);
    if (!existing[0] || existing[0].status === "none") {
      return { ok: false, message: "This chair has not asked to be verified yet." };
    }
    await db.transaction(async (tx) => {
      await tx
        .update(schema.groupVerifications)
        .set({
          status: "verified",
          verifiedAt: new Date(),
          verifiedByUserId: viewer.userId,
          howVerified: input.howVerified || null,
        })
        .where(eq(schema.groupVerifications.groupId, input.groupId));
      await recordAudit(
        {
          siteId: input.siteId,
          actorUserId: viewer.userId,
          action: "trusted_advisors.verified",
          targetType: "group",
          targetId: input.groupId,
          metadata: { howVerified: input.howVerified ?? null },
        },
        tx,
      );
    });
    revalidatePath(PAGE);
    return { ok: true, message: "Marked verified. You can now turn the page on." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** Removes one group's verification. With no verified group left, the Trusted Advisors page goes off with it. */
export async function removeVerificationAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const { siteId, groupId } = verifySchema.pick({ siteId: true, groupId: true }).parse({ siteId: formData.get("siteId"), groupId: formData.get("groupId") });
    const pageOff = await platformDb().transaction(async (tx) => {
      await tx
        .update(schema.groupVerifications)
        .set({ status: "requested", verifiedAt: null, verifiedByUserId: null })
        .where(and(eq(schema.groupVerifications.groupId, groupId), eq(schema.groupVerifications.siteId, siteId)));
      const stillVerified = await tx
        .select({ groupId: schema.groupVerifications.groupId })
        .from(schema.groupVerifications)
        .where(and(eq(schema.groupVerifications.siteId, siteId), eq(schema.groupVerifications.status, "verified")))
        .limit(1);
      if (stillVerified.length === 0) {
        await tx
          .insert(schema.siteFeatures)
          .values({ siteId, featureKey: "trusted_advisors", enabled: false, updatedByUserId: viewer.userId })
          .onConflictDoUpdate({
            target: [schema.siteFeatures.siteId, schema.siteFeatures.featureKey],
            set: { enabled: false, updatedByUserId: viewer.userId, updatedAt: new Date() },
          });
      }
      await recordAudit(
        {
          siteId,
          actorUserId: viewer.userId,
          action: "trusted_advisors.verification_removed",
          targetType: "group",
          targetId: groupId,
        },
        tx,
      );
      return stillVerified.length === 0;
    });
    revalidatePath(PAGE);
    return { ok: true, message: pageOff ? "Verification removed. The Trusted Advisors page is off." : "Verification removed. The site's other verified group keeps the page on." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

const newSiteSchema = z.object({
  siteName: z.string().trim().min(2, "Enter the site's name.").max(80),
  slug: z.string().trim().toLowerCase(),
  chairName: z.string().trim().min(2, "Enter the chair's name.").max(120),
  chairEmail: z.email("Enter the chair's email address.").trim().toLowerCase(),
  level: z.enum(ACCOUNT_LEVELS, "Choose an account level."),
});

/**
 * Add a chair site: creates the site with the launch defaults, then
 * invites its chair from the chair-invite address.
 */
export async function createChairSiteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  let viewer;
  try {
    viewer = await assertSuperAdmin();
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }

  const parsed = newSiteSchema.safeParse({
    siteName: formData.get("siteName"),
    slug: formData.get("slug"),
    chairName: formData.get("chairName"),
    chairEmail: formData.get("chairEmail"),
    level: formData.get("level") ?? "free",
  });
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0])] ??= issue.message;
    return { ok: false, errors };
  }
  const input = parsed.data;

  try {
    const { site, invitationId, acceptUrl } = await createChairSite({
      siteName: input.siteName,
      slug: input.slug,
      chairName: input.chairName,
      chairEmail: input.chairEmail,
      level: input.level,
      createdByUserId: viewer.userId,
    });

    const firstName = input.chairName.split(/\s+/)[0];
    const address = starterAddress(site.slug);
    const sent = await sendEmail({
      siteId: site.id,
      kind: "chair_invitation",
      to: input.chairEmail,
      sender: "chairInvite",
      fromName: viewer.name,
      replyTo: viewer.email,
      subject: "Your chair site is ready to set up",
      button: "Set your password",
      text: [
        `Hi ${firstName},`,
        "",
        `${viewer.name} has set up a site for you: ${site.name}.`,
        // A free account has one page, which its chair writes first.
        ...(site.accountLevel === "free" ? [] : [`It is live at ${address} and you can connect your own domain later.`]),
        "",
        "Use this link to set your password and sign in:",
        acceptUrl,
        "",
        "The link works for 30 days.",
        "",
        viewer.name,
      ].join("\n"),
    });

    logInvite(sent.status === "failed" ? "failed" : "sent", invitationId, sent.status === "failed" ? "email not sent" : "chair");
    revalidatePath(PAGE);
    if (sent.status === "failed") {
      return {
        ok: true,
        emailFailed: true,
        message: `${site.name} was created at ${address}, but the invitation email could not be sent. ${sent.error ?? ""} Fix that, then use Resend invite under Chairs who have not signed in yet.`.replace(/\s+/g, " "),
      };
    }
    return {
      ok: true,
      message:
        site.accountLevel === "free"
          ? `${site.name} was created with a free account. An invitation is on its way to ${input.chairEmail}.`
          : `${site.name} was created at ${address}. An invitation is on its way to ${input.chairEmail}.`,
    };
  } catch (error) {
    if (error instanceof ChairSiteError && error.field) return { ok: false, errors: { [error.field]: error.message } };
    return { ok: false, message: friendly(error) };
  }
}

/**
 * "Resend invite": a new, working link for a chair or co-chair who has not
 * signed in yet, whatever their stage in Chair outreach. The old link
 * stops working. A link that ran out works again with this.
 */
export async function resendChairInviteAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const invitationId = z.uuid().parse(formData.get("invitationId"));
    const [row] = await platformDb()
      .select({ invitation: schema.invitations, site: schema.sites })
      .from(schema.invitations)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.invitations.siteId))
      .where(eq(schema.invitations.id, invitationId))
      .limit(1);
    const invitation = row?.invitation;
    if (!row || !invitation || !["chair", "co_chair"].includes(invitation.role) || !["pending", "expired"].includes(invitation.status)) {
      return { ok: false, message: "That invitation has been used or taken back. Refresh the page to see where things stand." };
    }

    const link = await freshChairInviteLink(invitation.id);
    const firstName = (invitation.name ?? "").split(/\s+/)[0] ?? "";
    const sent = await sendChairInviteEmail({
      siteId: row.site.id,
      siteName: row.site.name,
      siteSlug: row.site.slug,
      freeAccount: row.site.accountLevel === "free",
      to: invitation.email,
      firstName,
      link,
      senderName: viewer.name,
      replyTo: viewer.email,
      kind: "chair_invitation_resent",
    });
    logInvite(sent.status === "failed" ? "failed" : "resent", invitation.id, sent.status === "failed" ? "email not sent" : "chair, from All chair sites");
    await recordAudit({
      siteId: row.site.id,
      actorUserId: viewer.userId,
      action: "invitation.resent",
      targetType: "invitation",
      targetId: invitation.id,
      metadata: { role: invitation.role, emailed: sent.status !== "failed" },
    });
    revalidatePath(PAGE);
    if (sent.status === "failed") {
      return { ok: false, emailFailed: true, message: `The invite to ${invitation.email} could not be sent. ${sent.error ?? ""}`.trim() };
    }
    return { ok: true, message: `A new invite is on its way to ${invitation.email}. The link in any earlier invite no longer works.` };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

const pdfSchema = z.object({
  programId: z.string().min(1).max(20),
  link: z.string().trim().optional(),
});

/**
 * Sets the overview PDF for one program, for every site that has not
 * replaced it with its own. Either an uploaded PDF or a link to one.
 */
export async function setProgramPdfAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const input = pdfSchema.parse({
      programId: formData.get("programId"),
      link: formData.get("link") ?? undefined,
    });
    const db = platformDb();
    const program = await db
      .select()
      .from(schema.programs)
      .where(eq(schema.programs.id, input.programId))
      .limit(1);
    if (!program[0]) return { ok: false, message: "That program does not exist." };

    const upload = formData.get("file");
    let file;
    if (upload instanceof File && upload.size > 0) {
      file = await saveUpload({
        siteId: null,
        purpose: "program_pdf",
        file: upload,
        uploadedByUserId: viewer.userId,
      });
    } else if (input.link) {
      file = await saveLink({
        siteId: null,
        purpose: "program_pdf",
        url: input.link,
        filename: `${program[0].short.replace(/\s+/g, "-")}-overview.pdf`,
        contentType: "application/pdf",
        uploadedByUserId: viewer.userId,
      });
    } else {
      return { ok: false, message: "Choose a PDF to upload, or paste a link to one." };
    }

    await db
      .update(schema.programs)
      .set({ defaultPdfFileId: file.id, updatedAt: new Date() })
      .where(eq(schema.programs.id, input.programId));
    await recordAudit({
      actorUserId: viewer.userId,
      action: "program_pdf.set",
      targetType: "program",
      targetId: input.programId,
      metadata: { fileId: file.id, filename: file.filename, linked: Boolean(file.sourceUrl) },
    });
    revalidatePath(PAGE);
    return { ok: true, message: `Saved the ${program[0].name} overview.` };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

const dashboardPrefsSchema = z.object({
  siteId: z.uuid(),
  menuGrouping: z.enum(MENU_GROUPING_MODES),
  menuCollapse: z.enum(MENU_COLLAPSE_MODES),
  menuScroll: z.enum(MENU_SCROLL_MODES),
  startPage: z.enum(START_PAGES),
});

/** Saves a chair site's dashboard and left-hand menu preferences. */
export async function updateDashboardPrefsAction(
  siteId: string,
  prefs: DashboardPreferences,
): Promise<{ ok: boolean; prefs?: DashboardPreferences; message?: string }> {
  try {
    const viewer = await assertSuperAdmin();
    const input = dashboardPrefsSchema.parse({ siteId, ...prefs });
    const db = platformDb();
    const rows = await db
      .select({ id: schema.sites.id, slug: schema.sites.slug })
      .from(schema.sites)
      .where(eq(schema.sites.id, input.siteId))
      .limit(1);
    const site = rows[0];
    if (!site) return { ok: false, message: "That chair site was not found." };

    const next = normalizeDashboardPreferences(input);
    await db.transaction(async (tx) => {
      await tx
        .update(schema.sites)
        .set({ dashboardPrefs: next, updatedAt: new Date() })
        .where(eq(schema.sites.id, site.id));
      await recordAudit(
        {
          siteId: site.id,
          actorUserId: viewer.userId,
          action: "site.dashboard_prefs_updated",
          targetType: "site",
          targetId: site.id,
          metadata: next,
        },
        tx,
      );
    });
    forgetSiteCache();
    revalidatePath(PAGE);
    revalidatePath(`/dashboard/${site.slug}`, "layout");
    return { ok: true, prefs: next, message: "Saved." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** Refreshes a chair site's custom domain status from Cloudflare. */
export async function refreshAdminDomainAction(siteId: string): Promise<{ ok: boolean; message: string }> {
  try {
    await assertSuperAdmin();
    const id = z.uuid().parse(siteId);
    const rows = await platformDb()
      .select({ id: schema.sites.id, slug: schema.sites.slug })
      .from(schema.sites)
      .where(eq(schema.sites.id, id))
      .limit(1);
    const site = rows[0];
    if (!site) return { ok: false, message: "That chair site was not found." };
    await refreshSiteDomain(site, 0);
    revalidatePath(PAGE);
    revalidatePath(`/dashboard/${site.slug}/profile`, "layout");
    return { ok: true, message: "Domain status refreshed." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Guest form fields": the fields new meeting pages of one type start with. */
export async function setGuestFormAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const programId = z.string().regex(/^[a-z0-9_]{1,20}$/).parse(formData.get("programId"));
    const ticked = new Set(formData.getAll("ask").filter((value): value is string => typeof value === "string"));
    const form = guestFormSchema.parse({
      ask: Object.fromEntries(ASK_FIELDS.map((field) => [field, ticked.has(field)])),
      firm: formData.get("firm") === "yes",
    });
    if (!(await saveGuestForm({ programId, form, actorUserId: viewer.userId }))) return { ok: false, message: "That meeting type does not exist." };
    revalidatePath(PAGE);
    return { ok: true, message: "Saved. New pages of this type start with these fields." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Industries": the one list meeting forms, landing pages and Trusted Advisor profiles offer. */
export async function setIndustriesAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const viewer = await assertSuperAdmin();
    const typed = z.string().max(10_000, "That list is too long.").parse(formData.get("industries") ?? "");
    const names = await saveIndustries({ typed, actorUserId: viewer.userId });
    revalidatePath(PAGE);
    return { ok: true, message: names.length === 1 ? "Saved. 1 industry." : `Saved. ${names.length} industries.` };
  } catch (error) {
    if (error instanceof z.ZodError) return { ok: false, message: error.issues[0]?.message ?? "Check the list and try again." };
    return { ok: false, message: friendly(error) };
  }
}
