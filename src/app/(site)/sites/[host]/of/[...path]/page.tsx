import type { Metadata } from "next";
import { notFound, permanentRedirect, redirect } from "next/navigation";
import { cache } from "react";
import { readAreaPath } from "@/features/area-pages/rules";
import { AreaPage } from "@/features/area-pages/AreaPage";
import { chairPagePath } from "@/features/chair-page/links";
import { chairPageMetadata, PublicChairPageScreen } from "@/features/chair-page/public";
import { loadPublicChairPageOf } from "@/features/chair-page/store";
import { FREE_FORM, freePagePath, readFreePath } from "@/features/free-pages/rules";
import { frontPageMetadata, originMaker, siteOrigin } from "@/features/front-page/metadata";
import { bookingLink, InterviewPage } from "@/features/front-page/templates/pages";
import { loadFrontPageView, PUBLIC_LINKS, type PageLinks } from "@/features/front-page/view";
import { InterviewFormPage } from "@/features/interview/InterviewFormPage";
import { INTERVIEW, interviewPath, webAddress } from "@/features/interview/rules";
import { getSiteFeatures } from "@/server/features";
import { findAreaPage } from "@/server/area-pages";
import { findFreePage } from "@/server/free-pages";
import { ownPageOf } from "@/server/tenancy/own-pages";
import { findHomeSite, findSiteByHost, findSiteById, isMainSite, primaryAddress } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string; path: string[] }> };

/**
 * A free chair's page, on the main domain:
 * /of/<state>/<city>/<group type>/<name>, and its request form one step
 * further, at /interview. Only the platform's own site answers here.
 *
 * The page is the chair's own page, and everything on it leads either to
 * its own form or to the main site: a free account has no other page.
 *
 * A shorter address is an area page, which only the super admin makes.
 */
const find = cache(async (host: string, words: string[]) => {
  const main = await findSiteByHost(decodeURIComponent(host));
  if (!main || !isMainSite(main)) return null;
  const asked = readFreePath(`/of/${words.map((word) => decodeURIComponent(word)).join("/")}`);
  if (!asked) return null;
  const found = await findFreePage(asked.path);
  if (!found) return null;
  const site = await findSiteById(found.siteId);
  if (!site) return null;
  const features = await getSiteFeatures(site.id);
  const page = features.isOn("chair_page") ? await loadPublicChairPageOf(site.id, found.memberId) : null;
  return page ? { main, site, features, page, asked, found } : null;
});

/**
 * An area page, at a shorter address: /of/<state>/<city>, or with a group
 * type after it. The chairs the super admin put on it, each with where
 * their own page is.
 */
const findArea = cache(async (host: string, words: string[]) => {
  const main = await findSiteByHost(decodeURIComponent(host));
  if (!main || !isMainSite(main)) return null;
  const path = readAreaPath(`/of/${words.map((word) => decodeURIComponent(word)).join("/")}`);
  const page = path ? await findAreaPage(path) : null;
  // A page with nobody left on it says nothing: it is not shown.
  return page && page.chairs.length > 0 ? { main, page } : null;
});

/** Where everything on the page leads: its own form, and the main site for the rest. */
function linksFor(path: string): PageLinks {
  return { ...PUBLIC_LINKS, interview: `${freePagePath(path)}/${FREE_FORM}` };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host, path } = await params;
  const area = await findArea(host, path);
  if (area) {
    const origin = siteOrigin(await primaryAddress(area.main));
    const where = `/of/${area.page.path}`;
    const base = await frontPageMetadata(area.main, area.page.title);
    const description = area.page.intro || `${area.page.title}: ${area.page.chairs.map((chair) => chair.name).join(", ")}.`;
    return { ...base, metadataBase: new URL(origin), description, alternates: { canonical: where }, openGraph: { ...base.openGraph, description, url: where }, twitter: { ...base.twitter, description } };
  }
  const found = await find(host, path);
  if (!found || found.found.movedTo || found.found.fullAccount) return { title: "Not found" };
  const address = siteOrigin(await primaryAddress(found.main));
  if (found.asked.form) return { ...(await frontPageMetadata(found.site, INTERVIEW.heading)), metadataBase: new URL(address), robots: { index: false } };
  return chairPageMetadata(found.site, found.page, { origin: address, path: freePagePath(found.asked.path) });
}

export default async function FreeChairPage({ params }: Props) {
  const { host, path } = await params;
  const area = await findArea(host, path);
  if (area) {
    const [{ view }, origin] = await Promise.all([loadFrontPageView(area.main, "published", PUBLIC_LINKS, { articles: false }), originMaker()]);
    // Each chair's name leads to their own page: on this site for a free account, on their own address otherwise.
    const chairs = area.page.chairs.map((chair) => ({
      ...chair,
      about: {
        href: chair.place.kind === "free" ? freePagePath(chair.place.path) : chair.place.kind === "own" ? `${origin(chair.place.address)}/` : `${origin(chair.place.address)}${chairPagePath(chair.place.slug)}`,
        external: false,
      },
    }));
    return <AreaPage view={view} title={area.page.title} intro={area.page.intro} chairs={chairs} />;
  }
  const found = await find(host, path);
  if (!found) notFound();
  const { site, features, page, asked } = found;
  const tail = asked.form ? `/${FREE_FORM}` : "";

  // An earlier address of the page leads on to the one it has now, for good.
  if (found.found.movedTo) permanentRedirect(`${freePagePath(found.found.movedTo)}${tail}`);
  // The chair moved up: their page is at an address of their own, for good.
  if (found.found.fullAccount) {
    const origin = await originMaker();
    const own = await ownPageOf(site.id, page.memberId);
    if (own) permanentRedirect(`${origin(own.address)}/${asked.form ? `${FREE_FORM}?from=chair` : ""}`);
    permanentRedirect(`${origin(await primaryAddress(site))}${asked.form ? interviewPath(PUBLIC_LINKS.interview, "chair") : chairPagePath(page.slug)}`);
  }

  const links = linksFor(asked.path);
  if (!asked.form) return <PublicChairPageScreen site={site} features={features} page={page} links={links} />;

  const { view } = await loadFrontPageView(site, "published", links, { articles: false });
  if (!features.isOn("leads")) {
    const booking = webAddress(bookingLink(view) ?? "");
    if (booking) redirect(booking);
    return <InterviewPage view={view} />;
  }
  // The home site's board keeps a copy of what is asked here, so the form says who is given the request.
  const home = await findHomeSite();
  const alsoGoesTo = home && home.id !== site.id ? `Your request goes to ${page.name} and to ${found.main.name}.` : undefined;
  return <InterviewFormPage view={view} from="chair" alsoGoesTo={alsoGoesTo} />;
}
