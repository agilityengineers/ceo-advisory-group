import "server-only";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { getSiteFeatures } from "@/server/features";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { primaryAddress, type SiteRecord } from "@/server/tenancy/sites";
import { loadPublicChairs } from "./chairs";
import { loadFrontPage } from "./store";
import { QUOTE } from "./templates/wording";

/** An address with its scheme: plain http only on a developer machine. */
export function siteOrigin(host: string): string {
  const local = host === "localhost" || host.endsWith(".localhost") || host.startsWith("localhost:") || /\.localhost:\d+$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
}

/**
 * Where a site's public pages are, for a link from the dashboard or the
 * preview to the site itself. On a developer machine the site answers on
 * the same port as the page being read.
 */
export async function publicOrigin(site: Pick<SiteRecord, "id" | "slug">): Promise<string> {
  const address = await primaryAddress(site);
  return needsPort(address) ? (await originMaker())(address) : siteOrigin(address);
}

/** True on a developer machine only: a plain http address that names no port of its own. */
function needsPort(address: string): boolean {
  return siteOrigin(address).startsWith("http://") && !/:\d+$/.test(address);
}

/**
 * Turns a site's address into a link, for a page that links to several
 * sites. On a developer machine the sites answer on the same port as the
 * page being read.
 */
export async function originMaker(): Promise<(address: string) => string> {
  const port = /:\d{1,5}$/.exec((await headers()).get(RESOLVED_HOST_HEADER) ?? "")?.[0] ?? "";
  return (address) => (needsPort(address) ? `${siteOrigin(address)}${port}` : siteOrigin(address));
}

function shorten(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/**
 * The title and description a site's pages carry for search engines and
 * for links shared in messages. Worked out from the site's name and its
 * chairs; `page` names a page other than the front page.
 */
export async function frontPageMetadata(site: SiteRecord, page?: string): Promise<Metadata> {
  const [frontPage, chairs, address, features] = await Promise.all([
    loadFrontPage(site.id),
    loadPublicChairs(site.id),
    primaryAddress(site),
    getSiteFeatures(site.id),
  ]);
  const settings = frontPage.published;
  // The platform's own site names no chair, in its title as on its pages.
  const people = site.kind === "main" ? [] : chairs;
  const co = settings.chairsMode === "co" && features.isOn("co_chairs") && people.length >= 2;
  const shown = people.slice(0, co ? 2 : 1);
  const names = shown.map((chair) => chair.name).join(" & ");
  const role = co ? "Vistage Co-Chairs" : (shown[0]?.title ?? "");

  const frontTitle = names ? `${site.name} | ${names}${role ? `, ${role}` : ""}` : site.name;
  const title = page ? `${page} | ${site.name}` : frontTitle;
  const description = shorten((!co && shown[0]?.bio) || QUOTE, 160);
  const base = siteOrigin(address);

  return {
    metadataBase: new URL(base),
    title,
    description,
    alternates: { canonical: page ? undefined : "/" },
    openGraph: {
      type: "website",
      siteName: site.name,
      title,
      description,
      url: base,
      images: settings.logo.show ? [{ url: settings.logo.src }] : undefined,
    },
    twitter: { card: "summary", title, description },
  };
}
