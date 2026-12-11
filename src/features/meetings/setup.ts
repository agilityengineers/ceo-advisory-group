import "server-only";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadChairs } from "@/features/settings/queries";
import { timeZoneLabel } from "@/features/time/zones";
import type { SiteContext } from "@/server/auth/guards";
import { loadProgramPdfs } from "@/server/program-pdfs";
import { primaryAddress } from "@/server/tenancy/sites";
import type { ChairChoice } from "./MeetingScreen";
import { loadPrograms, takenPageNames } from "./store";

/** What the new and edit screens both need, whichever page they show. */
export async function loadSetupParts(context: SiteContext, pageId: string | null) {
  const { site } = context;
  const [programs, chairs, taken, pdfs, address, siteOrigin] = await Promise.all([
    loadPrograms(site.id),
    loadChairs(site.id),
    takenPageNames(site.id, pageId),
    loadProgramPdfs(site.id),
    primaryAddress(site),
    publicOrigin(site),
  ]);
  return {
    slug: site.slug,
    address,
    siteOrigin,
    programs,
    chairs: chairs.flatMap((chair): ChairChoice[] =>
      chair.role === "chair" || chair.role === "co_chair" ? [{ memberId: chair.memberId, name: chair.name, role: chair.role }] : [],
    ),
    takenSlugs: taken,
    pdfs,
    timeZoneLabel: timeZoneLabel(site.timeZone),
    canOpenTeam: context.can("site.team"),
  };
}
