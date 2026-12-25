import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/features/dashboard-landing/LandingPage";
import { headers } from "next/headers";
import { structuredDataText } from "@/features/landing-pages/structured-data";
import { landingMetadata, landingStructuredData, publishedLanding } from "@/server/dashboard-landing";
import { nonceOf } from "@/server/security-headers";

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return landingMetadata((await params).key);
}

/**
 * A dashboard's published landing page, on its main address. The proxy
 * brings visitors here; nobody can type this path. While the dashboard is
 * switched off there is nothing here.
 */
export default async function DashboardLandingPage({ params }: Props) {
  const { key } = await params;
  const [view, data] = await Promise.all([publishedLanding(key), landingStructuredData(key)]);
  if (!view) notFound();
  const nonce = nonceOf((await headers()).get("content-security-policy"));
  return (
    <>
      {data ? <script type="application/ld+json" nonce={nonce} dangerouslySetInnerHTML={{ __html: structuredDataText(data) }} /> : null}
      <LandingPage view={view} />
    </>
  );
}
