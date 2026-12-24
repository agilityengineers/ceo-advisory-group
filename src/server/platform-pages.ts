import "server-only";
import type { Metadata } from "next";
import { siteOrigin } from "@/features/front-page/metadata";
import { PLATFORM, platformIcons } from "@/features/platform/identity";
import { dashboardListing } from "@/server/dashboard-landing";
import { env } from "@/server/env";
import { mainAddress } from "@/server/free-pages";
import { appOrigin } from "@/server/invite-links";

/**
 * The platform's own pages that anyone may read: its Terms of Service and
 * its Privacy Policy. They answer at two addresses, the dashboard's own
 * (chair-dashboard.com/terms) and the one sign-in lives at, and say the
 * same thing at both, so each names the dashboard's as the real one.
 */

/** The dashboard chairs sign in to. Its landing page is the platform's front door. */
export const PLATFORM_DASHBOARD = "chair";

export type LegalPageName = "terms" | "privacy";
export type LegalLinks = { home: string; signIn: string; terms: string; privacy: string };
export type PlatformContact = { href: string; label: string } | null;

/** Where somebody writes to the platform's team: its own address when one is set, otherwise the general site's Contact Us page. */
export async function platformContact(): Promise<PlatformContact> {
  const email = env().PLATFORM_CONTACT_EMAIL?.trim();
  if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { href: `mailto:${email}`, label: email };
  const main = await mainAddress().catch(() => null);
  return main ? { href: `${siteOrigin(main)}/contact`, label: `${main}/contact` } : null;
}

const WORDS: Record<LegalPageName, { title: string; description: string }> = {
  terms: { title: "Terms of Service", description: `Terms of Service for ${PLATFORM.name} and the websites made with it.` },
  privacy: { title: "Privacy Policy", description: `Privacy Policy for ${PLATFORM.name} and the websites made with it, including sign-in with Clerk and Google.` },
};

/**
 * What a search engine is told about one of these pages. `at` is the
 * address the page was read on: the dashboard's own, or the app's.
 *
 * While the dashboard's landing page is listed, its address is the page's
 * real one and the app's copy points at it. Until then neither is listed:
 * the copy on the app's address has nowhere better to point.
 */
export async function legalMetadata(page: LegalPageName, at: "dashboard" | "app"): Promise<Metadata> {
  const listing = await dashboardListing(PLATFORM_DASHBOARD).catch(() => null);
  const real = listing?.listed ? listing.origin : null;
  const base = real ?? (at === "app" ? appOrigin() : (listing?.origin ?? appOrigin()));
  return {
    metadataBase: new URL(base),
    title: at === "app" ? WORDS[page].title : `${WORDS[page].title} · ${PLATFORM.name}`,
    description: WORDS[page].description,
    alternates: { canonical: `/${page}` },
    robots: real ? { index: true, follow: true } : { index: false, follow: true },
    icons: platformIcons(),
    openGraph: { type: "website", siteName: PLATFORM.name, title: WORDS[page].title, description: WORDS[page].description, url: `${base}/${page}` },
  };
}
