import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { getViewer } from "@/server/auth/viewer";
import { findDashboardByHost } from "@/server/dashboards";
import { appHosts, env } from "@/server/env";
import { classifyHost, RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { findSiteByHost } from "@/server/tenancy/sites";

export const dynamic = "force-dynamic";

/**
 * Step 0 proof. Open this address on any hostname that points at the app:
 *
 *   GET   reports which address the app saw, whether the request came
 *         through the Cloudflare Worker with the right secret, and which
 *         site or dashboard (if any) that address belongs to.
 *   POST  (super admin only) reads the body and reports its size, to find
 *         the largest upload the route through Cloudflare and Replit allows.
 */
export async function GET() {
  const h = await headers();
  const host = h.get(RESOLVED_HOST_HEADER) ?? "";
  const address = classifyHost(host, appHosts());
  const found = address === "site" ? await findDashboardByHost(host) : null;
  const kind = found ? "dashboard" : address;
  const site = kind === "site" ? await findSiteByHost(host) : null;
  return NextResponse.json({
    hostSeen: host,
    kind,
    cameThroughWorker: h.get("x-forwarded-proto") === "https" && h.get("x-forwarded-host") === host,
    edgeSecretConfigured: Boolean(env().EDGE_SHARED_SECRET),
    site: site ? { slug: site.slug, name: site.name } : null,
    dashboard: found ? { key: found.dashboard.key, name: found.dashboard.name, on: found.dashboard.enabled, mainAddress: found.mainAddress, isMain: found.isMain } : null,
    rootDomain: env().PLATFORM_ROOT_DOMAIN,
  });
}

export async function POST(request: Request) {
  const viewer = await getViewer();
  if (!viewer?.isSuperAdmin) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = await request.arrayBuffer();
  return NextResponse.json({ bytesReceived: body.byteLength });
}
