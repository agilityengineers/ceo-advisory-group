import "server-only";
import { publicOrigin } from "@/features/front-page/metadata";
import { groupDashboardName } from "@/features/groups/rules";
import { loadSiteGroups } from "@/features/groups/store";
import { loadChairs } from "@/features/settings/queries";
import { timeZoneLabel } from "@/features/time/zones";
import type { SiteContext } from "@/server/auth/guards";
import { loadProgramPdfs } from "@/server/program-pdfs";
import { primaryAddress } from "@/server/tenancy/sites";
import type { ChairChoice, GroupChoice } from "./MeetingScreen";
import { loadPrograms, takenPageNames } from "./store";

/** What the new and edit screens both need, whichever page they show. */
export async function loadSetupParts(context: SiteContext, pageId: string | null) {
  const { site } = context;
  const [programs, chairs, taken, pdfs, address, siteOrigin, groups] = await Promise.all([
    loadPrograms(site.id),
    loadChairs(site.id),
    takenPageNames(site.id, pageId),
    loadProgramPdfs(site.id),
    primaryAddress(site),
    publicOrigin(site),
    loadSiteGroups(site.id),
  ]);
  return {
    slug: site.slug,
    address,
    siteOrigin,
    programs,
    chairs: chairs.flatMap((chair): ChairChoice[] =>
      chair.role === "chair" || chair.role === "co_chair" ? [{ memberId: chair.memberId, name: chair.name, role: chair.role }] : [],
    ),
    // The dashboard may name a group by its internal name: this screen is the chair's own.
    groups: groups.map((group): GroupChoice => ({
      id: group.id,
      programId: group.programId,
      name: groupDashboardName(group),
      chairMemberIds: group.chairMemberIds,
    })),
    takenSlugs: taken,
    pdfs,
    timeZoneLabel: timeZoneLabel(site.timeZone),
    canOpenTeam: context.can("site.team"),
  };
}
