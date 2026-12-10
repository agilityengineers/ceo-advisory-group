import { redirect } from "next/navigation";
import { requireSiteAccess, requireViewer } from "@/server/auth/guards";
import { claimInvitations, getViewer } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { firstScreen } from "@/ui/shell";
import { and, eq } from "drizzle-orm";

export const metadata = { title: "Dashboard" };

/**
 * Sends each person to the right place after sign-in:
 * a chair, co-chair or assistant to their site; the super admin to All
 * chair sites when they have no site of their own.
 */
export default async function DashboardEntry() {
  const viewer = await requireViewer();

  // Someone who already had an account may have been invited to a site since.
  let memberships = viewer.memberships;
  const claimed = await claimInvitations(viewer);
  if (claimed > 0) {
    const rows = await platformDb()
      .select({ slug: schema.sites.slug, role: schema.siteMembers.role })
      .from(schema.siteMembers)
      .innerJoin(schema.sites, eq(schema.sites.id, schema.siteMembers.siteId))
      .where(and(eq(schema.siteMembers.userId, viewer.userId), eq(schema.siteMembers.status, "active")));
    memberships = rows.map((r) => ({ ...viewer.memberships[0], siteSlug: r.slug, role: r.role }));
  }

  const staff = memberships.filter((m) => m.role !== "advisor");
  if (staff[0]) {
    const context = await requireSiteAccess(staff[0].siteSlug);
    const target = firstScreen(context);
    if (target) redirect(target);
  }
  if (viewer.isSuperAdmin) redirect("/admin/sites");

  const signedInAs = (await getViewer())?.email ?? viewer.email;
  return (
    <main id="main" style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "var(--ink)" }}>
        Your account is not linked to a site yet
      </h1>
      <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
        You are signed in as {signedInAs}. Ask the person who invited you to send the invitation
        again, to this email address.
      </p>
    </main>
  );
}
