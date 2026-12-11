import Link from "next/link";
import { redirect } from "next/navigation";
import { advisorGroups } from "@/server/auth/advisor-access";
import { claimInvitations } from "@/server/auth/viewer";
import { getViewer } from "@/server/auth/viewer";

export const metadata = { title: "Your Trusted Advisor profile" };

/**
 * Where a Trusted Advisor lands after sign-in: their own profile, or a
 * choice when they advise in more than one group. Never a chair's dashboard.
 */
export default async function AdvisorEntry() {
  const viewer = await getViewer();
  if (!viewer) redirect("/advisor/sign-in");
  // An advisor who already had an account may have been invited since.
  if ((await claimInvitations(viewer)) > 0) redirect("/advisor");
  const groups = await advisorGroups(viewer);
  if (groups.length === 1) redirect(`/advisor/${groups[0].site.slug}`);
  const advises = viewer.memberships.some((membership) => membership.role === "advisor");
  if (groups.length === 0 && !advises) redirect("/dashboard");

  return (
    <main id="main" style={{ maxWidth: 560, margin: "0 auto", padding: "96px 24px", color: "var(--body)" }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 800, color: "var(--ink)" }}>{groups.length > 1 ? "Your Trusted Advisor groups" : "Your profile is not open right now"}</h1>
      {groups.length > 1 ? (
        <>
          <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>You are a Trusted Advisor in more than one group. Choose the profile to work on.</p>
          <ul style={{ margin: "18px 0 0", padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 }}>
            {groups.map((group) => (
              <li key={group.site.id}>
                <Link href={`/advisor/${group.site.slug}`} style={{ display: "inline-flex", alignItems: "center", minHeight: 44, fontSize: 17, fontWeight: 700, color: "var(--link)" }}>
                  {group.site.name}
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p style={{ margin: "10px 0 0", fontSize: 16, lineHeight: 1.6 }}>
          You are signed in as {viewer.email}. Your group&apos;s Trusted Advisors page is switched off at the moment. Ask your chair when it will be back.
        </p>
      )}
    </main>
  );
}
