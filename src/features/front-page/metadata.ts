import "server-only";
import type { Metadata } from "next";
import { getSiteFeatures } from "@/server/features";
import { primaryAddress, type SiteRecord } from "@/server/tenancy/sites";
import { loadPublicChairs } from "./chairs";
import { loadFrontPage } from "./store";
import { QUOTE } from "./templates/wording";

/** An address with its scheme: plain http only on a developer machine. */
function origin(host: string): string {
  const local = host === "localhost" || host.endsWith(".localhost") || host.startsWith("localhost:") || /\.localhost:\d+$/.test(host);
  return `${local ? "http" : "https"}://${host}`;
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
  const co = settings.chairsMode === "co" && features.isOn("co_chairs") && chairs.length >= 2;
  const shown = chairs.slice(0, co ? 2 : 1);
  const names = shown.map((chair) => chair.name).join(" & ");
  const role = co ? "Vistage Co-Chairs" : (shown[0]?.title ?? "");

  const frontTitle = names ? `${site.name} | ${names}${role ? `, ${role}` : ""}` : site.name;
  const title = page ? `${page} | ${site.name}` : frontTitle;
  const description = shorten((!co && shown[0]?.bio) || QUOTE, 160);
  const base = origin(address);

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
