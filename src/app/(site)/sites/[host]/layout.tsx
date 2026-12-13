import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { originMaker } from "@/features/front-page/metadata";
import { isChairSitePath, PATH_HEADER } from "@/server/tenancy/host";
import { findFirstChairSite, findSiteByHost, isMainSite, primaryAddress } from "@/server/tenancy/sites";

/**
 * Every public page of a site passes through here. The address the
 * visitor used decides the site; an address no site owns is "not found".
 *
 * The main domain used to show the first chair site, so links to that
 * chair's meeting, event, speaker and chair pages were shared with the
 * main domain in them. The platform's own site has no such pages: a
 * visitor who follows one of those links is sent on to the same page on
 * the chair's own address.
 */
export default async function SiteLayout(props: {
  children: React.ReactNode;
  params: Promise<{ host: string }>;
}) {
  const { host } = await props.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  if (isMainSite(site)) {
    const asked = (await headers()).get(PATH_HEADER) ?? "";
    if (isChairSitePath(asked.split("?")[0])) {
      const first = await findFirstChairSite();
      if (first) redirect(`${(await originMaker())(await primaryAddress(first))}${asked}`);
    }
  }
  return props.children;
}
