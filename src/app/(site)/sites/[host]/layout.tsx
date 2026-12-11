import { notFound } from "next/navigation";
import { findSiteByHost } from "@/server/tenancy/sites";

/**
 * Every public page of a chair site passes through here. The address the
 * visitor used decides the site; an address no site owns is "not found".
 */
export default async function SiteLayout(props: {
  children: React.ReactNode;
  params: Promise<{ host: string }>;
}) {
  const { host } = await props.params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  return props.children;
}
