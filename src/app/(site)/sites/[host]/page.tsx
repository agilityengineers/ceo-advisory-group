import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findSiteByHost } from "@/server/tenancy/sites";

type Props = { params: Promise<{ host: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  return { title: site?.name ?? "Not found", robots: { index: false } };
}

/**
 * A chair site's front page. The three templates arrive in step 4 of the
 * build; until then this confirms the address reaches the right site.
 */
export default async function SiteFrontPage({ params }: Props) {
  const { host } = await params;
  const site = await findSiteByHost(decodeURIComponent(host));
  if (!site) notFound();
  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 32, lineHeight: 1.2, fontWeight: 800, color: "var(--ink)" }}>
        {site.name}
      </h1>
      <p style={{ margin: "12px 0 0", fontSize: 17, lineHeight: 1.6 }}>This site is being set up.</p>
    </main>
  );
}
