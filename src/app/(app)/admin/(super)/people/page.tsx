import { PeopleTable } from "@/features/admin/people/PeopleTable";
import { loadPeople } from "@/features/admin/people/store";
import { requireSuperAdmin } from "@/server/auth/guards";
import { IMPERSONATION_MINUTES } from "@/server/auth/impersonation";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "People" };

/**
 * Super admin: People. Everyone who has signed in, and "View as" for each.
 * There is no drawing for this screen: it is built from the parts All
 * chair sites is drawn with.
 */
export default async function PeoplePage() {
  const viewer = await requireSuperAdmin();
  const people = await loadPeople(viewer);

  return (
    <>
      <PageHeader kicker="Super admin" title="People" />

      <section className="card" aria-labelledby="va-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="va-h">
          View as a person
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          See the platform exactly as one person sees it: their menu, their screens, and nothing they cannot open. You stay signed in as
          yourself, and a bar across the top shows who you are viewing as. What you change while viewing as them is changed for them, and is
          recorded under your name. It ends when you choose Stop, when you sign out, or after {IMPERSONATION_MINUTES} minutes.
        </p>
        <p className="help" style={{ maxWidth: 860 }}>
          Someone who was invited and has not set a password yet is not listed. An invitation waiting for a person is left for them to accept.
        </p>
        <PeopleTable people={people} />
      </section>
    </>
  );
}
