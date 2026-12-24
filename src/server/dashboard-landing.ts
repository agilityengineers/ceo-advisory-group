import "server-only";
import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { toPublicQuestion } from "@/features/dashboard-landing/invitation";
import { landingView, readLandingSettings, shownSearch, type LandingSettings, type LandingView } from "@/features/dashboard-landing/settings";
import { siteOrigin } from "@/features/front-page/metadata";
import { listAddOnRows } from "@/server/add-ons";
import { loadPublicForm } from "@/server/dashboard-invitations";
import { platformDb, schema } from "@/server/db/client";
import { PLATFORM, platformCredit, platformIcons } from "@/features/platform/identity";
import { appHosts, env } from "@/server/env";
import { appOrigin } from "@/server/invite-links";

/**
 * A dashboard's landing page, for the page itself. Dashboards and Add-ons
 * are the platform's own data, so this is the narrow door to them: it
 * answers what the page prints and nothing more.
 */

async function viewOf(row: { id: string; name: string }, settings: LandingSettings): Promise<LandingView> {
  const app = appOrigin();
  const year = new Date().getFullYear();
  const [products, form] = await Promise.all([listAddOnRows(), loadPublicForm(row.id)]);
  return landingView({
    name: row.name,
    settings,
    products,
    form: { questions: form.questions.map(toPublicQuestion), thankYou: form.thankYou },
    year,
    // Terms and Privacy are pages of this same address (and of the app's, where the preview is read).
    links: { signIn: `${app}/sign-in`, terms: "/terms", privacy: "/privacy" },
    addresses: { app: appHosts()[0] ?? "", starter: `your-name.${env().PLATFORM_ROOT_DOMAIN}` },
    credit: platformCredit(year),
  });
}

/** What visitors read. Null while the dashboard is switched off, whatever has been published. */
export async function publishedLanding(key: string): Promise<LandingView | null> {
  const [row] = await platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1);
  if (!row?.enabled || row.landingPublished === null) return null;
  return viewOf(row, readLandingSettings(row.landingPublished));
}

/** Where a dashboard's page is listed, and whether search engines may list it. Null while visitors have no page to read. */
export type DashboardListing = { origin: string; listed: boolean; publishedAt: Date | null };

/**
 * It is listed only when the super admin has said so, the dashboard is on,
 * and its main address is connected: worked out as it is asked, so an
 * address that stops answering is never offered to a search engine.
 */
export async function dashboardListing(key: string): Promise<DashboardListing | null> {
  const [row] = await platformDb()
    .select({
      enabled: schema.dashboards.enabled,
      listed: schema.dashboards.searchListed,
      publishedAt: schema.dashboards.landingPublishedAt,
      hostname: schema.dashboardAddresses.hostname,
      status: schema.dashboardAddresses.status,
    })
    .from(schema.dashboards)
    .innerJoin(schema.dashboardAddresses, and(eq(schema.dashboardAddresses.dashboardId, schema.dashboards.id), eq(schema.dashboardAddresses.isMain, true)))
    .where(eq(schema.dashboards.key, key))
    .limit(1);
  if (!row?.enabled) return null;
  return { origin: siteOrigin(row.hostname), listed: row.listed && row.status === "active", publishedAt: row.publishedAt };
}

/** The title, the description and the picture for shared links, with the main address as the page's one real address. */
export async function landingMetadata(key: string): Promise<Metadata> {
  const hidden = { index: false, follow: false };
  const [[row], listing] = await Promise.all([platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1), dashboardListing(key)]);
  if (!row || !listing || row.landingPublished === null) return { title: "Not found", robots: hidden };
  const { search } = readLandingSettings(row.landingPublished);
  const { title, description } = shownSearch(search, row.name);
  // A shared link always has a picture: the super admin's, or the platform's own.
  const picture = [{ url: search.picture || PLATFORM.sharePicture }];
  return {
    metadataBase: new URL(listing.origin),
    title,
    description,
    alternates: { canonical: "/" },
    robots: listing.listed ? { index: true, follow: true } : hidden,
    icons: platformIcons(),
    openGraph: { type: "website", siteName: row.name, title, description, url: listing.origin, images: picture },
    twitter: { card: "summary_large_image", title, description, images: picture },
  };
}

/**
 * What the landing page tells search engines about itself, in the
 * schema.org vocabulary: the site, who keeps it, and the product. It says
 * only what the page shows. Null while visitors have no page.
 */
export async function landingStructuredData(key: string): Promise<Record<string, unknown> | null> {
  const [[row], listing] = await Promise.all([platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1), dashboardListing(key)]);
  if (!row || !listing || row.landingPublished === null) return null;
  const { search } = readLandingSettings(row.landingPublished);
  const { title, description } = shownSearch(search, row.name);
  const { origin } = listing;
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "Organization", "@id": `${origin}/#organization`, name: row.name, url: origin, logo: `${origin}${PLATFORM.logo}`, parentOrganization: { "@type": "Organization", name: PLATFORM.company } },
      { "@type": "WebSite", "@id": `${origin}/#website`, name: row.name, url: origin, publisher: { "@id": `${origin}/#organization` } },
      { "@type": "WebPage", "@id": `${origin}/`, url: `${origin}/`, name: title, description, isPartOf: { "@id": `${origin}/#website` }, about: { "@id": `${origin}/#product` } },
      { "@type": "SoftwareApplication", "@id": `${origin}/#product`, name: row.name, applicationCategory: "BusinessApplication", operatingSystem: "Web", description, url: origin, publisher: { "@id": `${origin}/#organization` } },
    ],
  };
}

/** The draft, for the preview. The caller has already checked for the super admin. */
export async function draftLanding(key: string): Promise<LandingView | null> {
  const [row] = await platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1);
  if (!row || row.role === null) return null;
  return viewOf(row, readLandingSettings(row.landingDraft));
}
