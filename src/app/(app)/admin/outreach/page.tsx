import { requireSuperAdmin } from "@/server/auth/guards";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Chair outreach" };

export default async function ChairOutreachPage() {
  await requireSuperAdmin();
  return (
    <>
      <PageHeader kicker="Super admin" title="Chair outreach" />
      <section className="card" style={{ marginTop: 22, maxWidth: 760 }}>
        <h2 className="h2">This screen is being built</h2>
        <p className="prose">
          Chair outreach arrives in step 11 of the build. Only the super admin can open this address.
        </p>
      </section>
    </>
  );
}
