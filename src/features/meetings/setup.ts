import "server-only";
import { publicOrigin } from "@/features/front-page/metadata";
import { timeZoneLabel } from "@/features/time/zones";
import type { SiteContext } from "@/server/auth/guards";
import { loadProgramPdfs } from "@/server/program-pdfs";
import { primaryAddress } from "@/server/tenancy/sites";
import { loadRecipientChoices } from "@/features/recipients/team";
import { loadPrograms, loadMeetingGroups, takenPageNames } from "./store";

/** What the new and edit screens both need, whichever page they show. */
export async function loadSetupParts(context: SiteContext, pageId: string | null) {
  const { site } = context;
  const [programs, recipients, taken, pdfs, address, siteOrigin, groups] = await Promise.all([
    loadPrograms(site.id),
    loadRecipientChoices(site.id),
    takenPageNames(site.id, pageId),
    loadProgramPdfs(site.id),
    primaryAddress(site),
    publicOrigin(site),
    loadMeetingGroups(site.id),
  ]);
  return {
    slug: site.slug,
    address,
    siteOrigin,
    programs,
    recipients,
    takenSlugs: taken,
    groups,
    pdfs,
    timeZoneLabel: timeZoneLabel(site.timeZone),
    canOpenTeam: context.can("site.team"),
  };
}
