"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { addSiteDomain, addSiteName, makeMainDomain, removeSiteName, setAddressShows } from "@/server/more-domains";
import {
  addDomainRecordsForSite,
  checkSiteDomain,
  DomainError,
  loadSiteDomain,
  refreshSiteDomain,
  removeSiteDomain,
  type SiteDomainView,
} from "@/server/domains";
import {
  checkSendingDomain,
  EmailSettingsError,
  loadEmailSettings,
  saveEmailSettings,
  type EmailSettingsView,
} from "@/server/email-settings";
import { UploadError } from "@/server/files";
import { connectIntegration, disconnectIntegration, IntegrationError } from "@/server/integrations";
import { ProfileError, profileSchema, saveProfile } from "./profile";
import { logError } from "@/server/log";

/**
 * Profile & integrations actions. Each one checks again, on the server,
 * that the caller may use this screen on this site. Connecting and
 * disconnecting a service is for a chair, a co-chair or the super admin
 * only, whatever screens an assistant has been given.
 */

export type SettingsState = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  /**
   * Changes on every clean save, so the form starts again from what was
   * stored. Left alone when something was refused, so nothing typed is lost.
   */
  savedAt?: number;
};

export type DomainResult = { ok: boolean; message: string; view?: SiteDomainView; conflicts?: string[] };
export type EmailResult = { ok: boolean; message: string; view?: EmailSettingsView };
export type ActionResult = { ok: boolean; message: string };

const SOMETHING_WRONG = "Something went wrong. Nothing was changed. Try again.";

function friendly(error: unknown): string {
  if (
    error instanceof NotAllowedError ||
    error instanceof DomainError ||
    error instanceof EmailSettingsError ||
    error instanceof IntegrationError ||
    error instanceof ProfileError ||
    error instanceof UploadError
  ) {
    return error.message;
  }
  logError("A Profile & integrations action failed", error);
  return SOMETHING_WRONG;
}

function pagePath(slug: string) {
  return `/dashboard/${slug}/profile`;
}

const text = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

const slugSchema = z.string().min(1).max(63);
/** One of the site's addresses. The store looks for it among this site's own. */
const addressSchema = z.uuid().optional();

/** The one "Save changes" button: profile, domain choice and email. A half-filled page saves. */
export async function saveSettingsAction(
  slug: string,
  previous: SettingsState,
  formData: FormData,
): Promise<SettingsState> {
  const refused = (message: string, errors?: Record<string, string>): SettingsState => ({
    ok: false,
    message,
    errors,
    savedAt: previous.savedAt,
  });
  let context: SiteContext;
  try {
    context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
  } catch (error) {
    return refused(friendly(error));
  }
  const { site, viewer } = context;
  const errors: Record<string, string> = {};

  // --- 1. the profile ---
  const memberId = text(formData, "memberId");
  if (memberId) {
    if (!z.uuid().safeParse(memberId).success) return refused(SOMETHING_WRONG);
    const parsed = profileSchema.safeParse({
      firstName: text(formData, "firstName"),
      lastName: text(formData, "lastName"),
      title: text(formData, "title"),
      company: text(formData, "company"),
      phone: text(formData, "phone"),
      publicEmail: text(formData, "publicEmail").trim(),
      cityState: text(formData, "cityState"),
      linkedinUrl: text(formData, "linkedinUrl"),
      bookingUrl: text(formData, "bookingUrl"),
      shortBio: text(formData, "shortBio"),
    });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) errors[String(issue.path[0])] ??= issue.message;
      return refused("Nothing was saved yet. Check the fields marked below.", errors);
    }
    const photo = formData.get("photo");
    try {
      await saveProfile({
        siteId: site.id,
        memberId,
        values: parsed.data,
        photo: photo instanceof File ? photo : null,
        actorUserId: viewer.userId,
      });
    } catch (error) {
      if (error instanceof UploadError) {
        return refused("Nothing was saved yet. Check the photo.", { photo: error.message });
      }
      return refused(friendly(error));
    }
  }

  // --- 2. the domain ---
  try {
    const mode = text(formData, "domainMode");
    const typed = text(formData, "domain").trim();
    const current = await loadSiteDomain(site);
    if (mode === "ours" && current.otherDomains.length > 0) {
      throw new DomainError("Remove your domains first to use only the address we give you.");
    } else if (mode === "ours" && current.domain && !current.managedByPlatform) {
      await removeSiteDomain({ site, actorUserId: viewer.userId });
    } else if (mode === "own" && typed && !current.managedByPlatform) {
      const same = typed.toLowerCase().replace(/^www\./, "") === current.domain;
      // An unchanged domain is left as it is; "Check my domain" looks again.
      if (!same) await checkSiteDomain({ site, domain: typed, actorUserId: viewer.userId });
    }
  } catch (error) {
    errors.domain = friendly(error);
  }

  // --- 3. email ---
  try {
    // "My own domain" can only be kept once SendGrid is switched on and
    // connected; until then the screen shows why, and email stays as it is.
    const current = await loadEmailSettings(site.id);
    const mayUseOwn = current.sendgridOn && current.sendgridConnected;
    const mode = text(formData, "emailMode") === "own_domain" && mayUseOwn ? "own_domain" : "platform";
    await saveEmailSettings({
      siteId: site.id,
      mode,
      fromName: text(formData, "fromName"),
      fromAddress: text(formData, "fromAddress"),
      replyTo: text(formData, "replyTo"),
      actorUserId: viewer.userId,
    });
  } catch (error) {
    if (error instanceof EmailSettingsError) {
      errors[!error.field || error.field === "mode" ? "emailMode" : error.field] = error.message;
    }
    else errors.emailMode = friendly(error);
  }

  revalidatePath(pagePath(site.slug), "layout");
  if (Object.keys(errors).length > 0) {
    return refused("Some of this was not saved. Check the notes below, then save again.", errors);
  }
  return { ok: true, message: "Saved.", savedAt: Date.now() };
}

/** "Check my domain", and "Check again" for one of several. */
export async function checkDomainAction(slug: string, domain: string, addressId?: string): Promise<DomainResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    const input = z.string().max(300).parse(domain);
    const view = await checkSiteDomain({ site: context.site, domain: input, actorUserId: context.viewer.userId, addressId: addressSchema.parse(addressId) });
    revalidatePath(pagePath(context.site.slug), "layout");
    const waiting = view.records.filter((r) => r.status !== "connected").length;
    return {
      ok: true,
      view,
      message: view.switched
        ? `Every record is live. Your site now lives at ${view.domain}.`
        : waiting === 0
          ? `Every record is live. Visitors can use ${view.domain}.`
          : waiting === view.records.length
            ? "Add these records where your domain is managed, then check again."
            : "Some records are live. The rest are still being checked.",
    };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** Background poll or "Check now": refreshes Cloudflare status without re-creating hostnames. */
export async function refreshDomainStatusAction(slug: string): Promise<DomainResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    await refreshSiteDomain(context.site, 0);
    const view = await loadSiteDomain(context.site);
    revalidatePath(pagePath(context.site.slug), "layout");
    return {
      ok: true,
      view,
      message: view.switched
        ? `Your domain ${view.domain} is live.`
        : "Domain status refreshed.",
    };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** Removes the chair's custom domain and deletes the custom hostname in Cloudflare. */
export async function removeDomainAction(slug: string, addressId?: string): Promise<DomainResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    const view = await removeSiteDomain({ site: context.site, actorUserId: context.viewer.userId, addressId: addressSchema.parse(addressId) });
    revalidatePath(pagePath(context.site.slug), "layout");
    return {
      ok: true,
      view,
      message: view.mainAddress === view.starterAddress ? `Domain removed. Your site is back at ${view.starterAddress}.` : `Domain removed. Your site lives at ${view.mainAddress}.`,
    };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Add the records for me", through the chair's own Cloudflare account. */
export async function addDomainRecordsAction(
  slug: string,
  domain: string,
  replaceExisting: boolean,
  addressId?: string,
): Promise<DomainResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    const input = z.string().max(300).parse(domain);
    const actorUserId = context.viewer.userId;
    // Make sure the records exist for what is in the box before adding them.
    const which = addressSchema.parse(addressId);
    if (input.trim()) await checkSiteDomain({ site: context.site, domain: input, actorUserId, addressId: which });
    const result = await addDomainRecordsForSite({
      site: context.site,
      actorUserId,
      replaceExisting: replaceExisting === true,
      addressId: which,
    });
    revalidatePath(pagePath(context.site.slug), "layout");
    if (result.conflicts.length > 0) {
      return {
        ok: false,
        view: result.view,
        conflicts: result.conflicts,
        message: `${result.conflicts.join(" and ")} already ${result.conflicts.length === 1 ? "has" : "have"} records that point somewhere else. Nothing was changed for ${result.conflicts.length === 1 ? "it" : "them"}.`,
      };
    }
    return {
      ok: true,
      view: result.view,
      message: result.view.switched
        ? `The records are in place and connected. Your site now lives at ${result.view.domain}.`
        : result.added > 0
          ? "The records were added. They can take a little while to show as Connected."
          : "The records were already there. They can take a little while to show as Connected.",
    };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Add domain": a second or third one. */
export async function addDomainAction(slug: string, domain: string): Promise<ActionResult> {
  try {
    const { site, viewer } = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    await addSiteDomain({ site, domain: z.string().max(300).parse(domain), actorUserId: viewer.userId });
    revalidatePath(pagePath(site.slug), "layout");
    return { ok: true, message: "Added. Show its records and add them where the domain is managed." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Make main". */
export async function makeMainDomainAction(slug: string, addressId: string): Promise<ActionResult> {
  try {
    const { site, viewer } = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    await makeMainDomain({ site, addressId: z.uuid().parse(addressId), actorUserId: viewer.userId });
    revalidatePath(pagePath(site.slug), "layout");
    return { ok: true, message: "Your main address has changed. Your other domains keep working." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** What one address shows: "" for the whole site, or the chair whose own page it shows. */
export async function setAddressShowsAction(slug: string, addressId: string, memberId: string): Promise<ActionResult> {
  try {
    const { site, viewer } = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    await setAddressShows({ site, addressId: z.uuid().parse(addressId), memberId: memberId === "" ? null : z.uuid().parse(memberId), actorUserId: viewer.userId });
    revalidatePath(pagePath(site.slug), "layout");
    return { ok: true, message: "Saved. Visitors see the change now." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Add name": a name under the main domain, for the whole site ("" for the chair) or for one chair's own page. */
export async function addNameAction(slug: string, label: string, memberId: string): Promise<ActionResult> {
  try {
    const { site, viewer } = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    const address = await addSiteName({ site, label: z.string().max(120).parse(label), memberId: memberId === "" ? null : z.uuid().parse(memberId), actorUserId: viewer.userId });
    revalidatePath(pagePath(site.slug), "layout");
    return { ok: true, message: `Added. ${address} works now.` };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Remove" beside a name. */
export async function removeNameAction(slug: string, addressId: string): Promise<ActionResult> {
  try {
    const { site, viewer } = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    await removeSiteName({ site, addressId: z.uuid().parse(addressId), actorUserId: viewer.userId });
    revalidatePath(pagePath(site.slug), "layout");
    return { ok: true, message: "Removed. That name no longer shows your site." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

/** "Check again" for the sending domain. */
export async function checkSendingDomainAction(slug: string): Promise<EmailResult> {
  try {
    const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
    const view = await checkSendingDomain({ siteId: context.site.id, actorUserId: context.viewer.userId });
    revalidatePath(pagePath(context.site.slug), "layout");
    return {
      ok: true,
      view,
      message:
        view.sendingDomainStatus === "verified"
          ? "Your sending domain is verified. Email now goes out from your own address."
          : "SendGrid has not found the records yet. Email keeps going out from our address until it does.",
    };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

async function assertMayManageKeys(slug: string): Promise<SiteContext> {
  const context = await assertSiteAccess(slugSchema.parse(slug), "site.settings");
  if (!context.actsAsChair) throw new NotAllowedError("Only a chair can connect or disconnect a service.");
  return context;
}

/** "Test and save": tests the key against the service, then stores it encrypted. */
export async function connectIntegrationAction(
  slug: string,
  integrationKey: string,
  secret: string,
): Promise<ActionResult> {
  try {
    const context = await assertMayManageKeys(slug);
    const input = z
      .object({ integrationKey: z.string().regex(/^[a-z0-9_]{1,40}$/), secret: z.string().max(500) })
      .parse({ integrationKey, secret });
    await connectIntegration({
      siteId: context.site.id,
      integrationKey: input.integrationKey,
      secret: input.secret,
      actorUserId: context.viewer.userId,
    });
    revalidatePath(pagePath(context.site.slug), "layout");
    return { ok: true, message: "The key works and has been saved." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}

export async function disconnectIntegrationAction(slug: string, integrationKey: string): Promise<ActionResult> {
  try {
    const context = await assertMayManageKeys(slug);
    const key = z.string().regex(/^[a-z0-9_]{1,40}$/).parse(integrationKey);
    await disconnectIntegration({ siteId: context.site.id, integrationKey: key, actorUserId: context.viewer.userId });
    revalidatePath(pagePath(context.site.slug), "layout");
    return { ok: true, message: "Disconnected. The key has been removed." };
  } catch (error) {
    return { ok: false, message: friendly(error) };
  }
}
