import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LandingPage } from "@/features/dashboard-landing/LandingPage";
import { landingMetadata, publishedLanding } from "@/server/dashboard-landing";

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
  const view = await publishedLanding((await params).key);
  if (!view) notFound();
  return <LandingPage view={view} />;
}
