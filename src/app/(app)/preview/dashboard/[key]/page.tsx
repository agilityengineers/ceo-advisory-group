import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LandingPage } from "@/features/dashboard-landing/LandingPage";
import "@/features/front-page/preview.css";
import { requireSuperAdmin } from "@/server/auth/guards";
import { draftLanding } from "@/server/dashboard-landing";

export const metadata: Metadata = { title: "Preview of the landing page", robots: { index: false, follow: false } };

/** A dashboard's draft landing page, for the super admin only. */
export default async function DashboardPreviewPage({ params }: { params: Promise<{ key: string }> }) {
  await requireSuperAdmin();
  const { key } = await params;
  const view = await draftLanding(key);
  if (!view) notFound();
  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/admin/dashboards/${key}`}>Back to Dashboards</Link>
      </div>
      <LandingPage view={view} preview />
    </>
  );
}
