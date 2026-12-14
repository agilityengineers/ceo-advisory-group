import "server-only";
import { headers } from "next/headers";
import { originMaker } from "@/features/front-page/metadata";
import { isChairSitePath, PATH_HEADER } from "./host";
import { findFirstChairSite, isMainSite, primaryAddress, type SiteRecord } from "./sites";

/**
 * The main domain used to show the first chair site, so links to that
 * chair's meeting, event, speaker, landing, Trusted Advisor and chair
 * pages, and to the files and links those pages hand out, were shared with
 * the main domain in them. The platform's own site has none of those
 * pages.
 *
 * For a request to the main site for one of them, this is the same
 * address, query and all, on the chair's own site, to send the visitor on
 * to. For anything else it is null. Pages ask it in their layout; a file
 * route, which no layout wraps, asks it itself.
 */
export async function movedChairSiteLink(site: Pick<SiteRecord, "kind">): Promise<string | null> {
  if (!isMainSite(site)) return null;
  // What the visitor asked for, as the proxy saw it before it rewrote the path.
  const asked = (await headers()).get(PATH_HEADER) ?? "";
  if (!isChairSitePath(asked.split("?")[0])) return null;
  const first = await findFirstChairSite();
  if (!first) return null;
  return `${(await originMaker())(await primaryAddress(first))}${asked}`;
}
