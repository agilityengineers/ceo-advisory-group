import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PlatformLegalPage } from "@/features/front-page/templates/PlatformLegalPage";
import { publishedLanding } from "@/server/dashboard-landing";
import { appOrigin } from "@/server/invite-links";
import { legalMetadata, PLATFORM_DASHBOARD, platformContact } from "@/server/platform-pages";

type Props = { params: Promise<{ key: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if ((await params).key !== PLATFORM_DASHBOARD) return { title: "Not found", robots: { index: false, follow: false } };
  return legalMetadata("privacy", "dashboard");
}

/**
 * The platform's Privacy Policy on the dashboard's own address, beside its
 * landing page. The proxy brings visitors here; nobody can type this path.
 * While the dashboard is switched off there is nothing here.
 */
export default async function DashboardPrivacyPage({ params }: Props) {
  const { key } = await params;
  if (key !== PLATFORM_DASHBOARD || !(await publishedLanding(key))) notFound();
  return <PlatformLegalPage page="privacy" links={{ home: "/", signIn: `${appOrigin()}/sign-in`, terms: "/terms", privacy: "/privacy" }} contact={await platformContact()} />;
}
