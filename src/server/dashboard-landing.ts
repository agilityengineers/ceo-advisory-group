import "server-only";
import { eq } from "drizzle-orm";
import { landingView, readLandingSettings, type LandingSettings, type LandingView } from "@/features/dashboard-landing/settings";
import { listAddOnRows } from "@/server/add-ons";
import { platformDb, schema } from "@/server/db/client";
import { appOrigin } from "@/server/invite-links";

/**
 * A dashboard's landing page, for the page itself. Dashboards and Add-ons
 * are the platform's own data, so this is the narrow door to them: it
 * answers what the page prints and nothing more.
 */

async function viewOf(name: string, settings: LandingSettings): Promise<LandingView> {
  const app = appOrigin();
  return landingView({
    name,
    settings,
    products: await listAddOnRows(),
    year: new Date().getFullYear(),
    links: { signIn: `${app}/sign-in`, terms: `${app}/terms`, privacy: `${app}/privacy` },
  });
}

/** What visitors read. Null while the dashboard is switched off, whatever has been published. */
export async function publishedLanding(key: string): Promise<LandingView | null> {
  const [row] = await platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1);
  if (!row?.enabled || row.landingPublished === null) return null;
  return viewOf(row.name, readLandingSettings(row.landingPublished));
}

/** The draft, for the preview. The caller has already checked for the super admin. */
export async function draftLanding(key: string): Promise<LandingView | null> {
  const [row] = await platformDb().select().from(schema.dashboards).where(eq(schema.dashboards.key, key)).limit(1);
  if (!row || row.role === null) return null;
  return viewOf(row.name, readLandingSettings(row.landingDraft));
}
