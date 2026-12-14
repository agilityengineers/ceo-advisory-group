import { notFound, redirect } from "next/navigation";
import { movedChairSiteLink } from "@/server/tenancy/moved-links";
import { findSiteByHost } from "@/server/tenancy/sites";

/**
 * Every public page of a site passes through here. The address the
 * visitor used decides the site; an address no site owns is "not found".
 *
 * The main domain used to show the first chair site, so links to that
 * chair's pages were shared with the main domain in them. The platform's
 * own site has no such pages: a visitor who follows one of those links is
 * sent on to the same page on the chair's own address.
 */
export default async function SiteLayout(props: {
  children: React.ReactNode;
  params: Promise<{ host: string }>;
}) {
  const { host } = await props.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  const moved = await movedChairSiteLink(site);
  if (moved) redirect(moved);
  return props.children;
}
