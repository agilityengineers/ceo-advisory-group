import "server-only";
import type { ChairLink } from "@/features/chair-page/links";
import type { FrontPageView } from "@/features/front-page/view";
import { loadChairs } from "@/features/settings/queries";

/**
 * The chairs a speaker page's requests go to, in the site's order, each
 * with where their name links ("About the chair", from the front page
 * view, which already asked `chairLink`). With nobody chosen, every chair.
 */
export async function speakerHosts(siteId: string, view: FrontPageView, sendTo: string[]): Promise<{ name: string; about: ChairLink | null }[]> {
  const chairs = (await loadChairs(siteId)).filter((chair) => chair.role === "chair" || chair.role === "co_chair");
  const chosen = chairs.filter((chair) => sendTo.includes(chair.memberId));
  return (chosen.length > 0 ? chosen : chairs).map((chair) => ({
    name: chair.name,
    about: view.chairs.find((shown) => shown.name === chair.name)?.about ?? null,
  }));
}
