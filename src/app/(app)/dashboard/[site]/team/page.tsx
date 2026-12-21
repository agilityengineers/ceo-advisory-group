import Link from "next/link";
import { AssistantAccess, type AssistantAccessRow } from "@/features/team/AssistantAccess";
import { InviteForm } from "@/features/team/InviteForm";
import { PeopleTable, type PersonRow } from "@/features/team/PeopleTable";
import { loadTeam } from "@/features/team/queries";
import {
  canChangeAccess,
  canGrantFullAccess,
  canInvite,
  canRemove,
  describeAccess,
  roleChoices,
  type TeamActor,
} from "@/features/team/rules";
import "@/features/team/team.css";
import { requireSiteAccess } from "@/server/auth/guards";
import {
  ASSISTANT_GRANTABLE,
  CAPABILITY_FEATURE,
  CAPABILITY_SCREEN,
  ROLE_LABEL,
} from "@/server/auth/permissions";
import { primaryAddress } from "@/server/tenancy/sites";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "Team & access" };

const Tick = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12l5 5 9-10" />
  </svg>
);

const CO_CHAIR_POINTS: [string, string][] = [
  ["Front page:", "both photos and names in the hero, plus the Meet Your Co-Chairs section"],
  ["Closing band:", "both names"],
  ["Group meeting pages:", "Hosted by shows both chairs"],
  ["Guest requests:", "emailed to both chairs, and either one can RSVP the guest"],
  ["Chair profiles:", "one profile and photo for each chair"],
];

/** Team & access. Design file: TeamAccess.dc.html. */
export default async function TeamPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "site.team");
  const { site, features } = context;
  const base = `/dashboard/${site.slug}`;
  const coChairsOn = features.isOn("co_chairs");
  const actor: TeamActor = {
    isSuperAdmin: context.viewer.isSuperAdmin,
    isChair: context.isChair,
    fullAccess: context.fullAccess,
    memberId: context.memberId,
  };

  const [team, kicker] = await Promise.all([loadTeam(site.id), primaryAddress(site)]);

  const people: PersonRow[] = team.map((person) => ({
    kind: person.kind,
    id: person.id,
    name: person.name,
    email: person.email,
    role: person.role,
    roleLabel: ROLE_LABEL[person.role],
    roleChoices: roleChoices(actor, person, coChairsOn).map((role) => ({ value: role, label: ROLE_LABEL[role] })),
    canManage: describeAccess(person.role, person.grants, person.fullAccess),
    status: person.status,
    isViewer: person.kind === "member" && person.id === context.memberId,
    canRemove: canRemove(actor, person),
  }));

  // Only screens that exist for this site are offered. Trusted Advisors is
  // also where a chair asks for the feature, so it shows until that is settled.
  const screens = ASSISTANT_GRANTABLE.filter((capability) => {
    if (capability === "advisors.manage") return features.isOn("trusted_advisors") || !features.taVerified;
    const feature = CAPABILITY_FEATURE[capability];
    return feature ? features.isOn(feature) : true;
  });
  const assistants: AssistantAccessRow[] = team
    .filter((person) => canChangeAccess(actor, person))
    .map((person) => ({
      kind: person.kind,
      id: person.id,
      name: person.name,
      email: person.email,
      screens: screens.map((capability) => ({
        capability,
        label: CAPABILITY_SCREEN[capability] ?? capability,
        on: person.capabilities.includes(capability),
      })),
      fullAccess: person.fullAccess,
      mayGrantFullAccess: canGrantFullAccess(actor, person),
    }));

  const inviteRoles = (["co_chair", "assistant"] as const)
    .filter((role) => canInvite(actor, role, coChairsOn))
    .map((role) => ({ value: role, label: ROLE_LABEL[role] }));

  return (
    <>
      <PageHeader kicker={kicker} title="Team & access" />
      <div className="cols">
        <div className="col col-main">
          <section className="card" aria-labelledby="pe-h">
            <h2 className="h2" id="pe-h">
              People who can sign in
            </h2>
            <p className="help">Everyone signs in with their own email and password. Nobody shares a login.</p>
            <PeopleTable slug={site.slug} people={people} />
          </section>

          <section className="card" aria-labelledby="in-h">
            <h2 className="h2" id="in-h">
              Invite a person
            </h2>
            <p className="help">They get an email with a link to set their own password.</p>
            <InviteForm slug={site.slug} roles={inviteRoles} />
          </section>

          {context.actsAsChair ? (
            <section className="card" aria-labelledby="ac-h">
              <h2 className="h2" id="ac-h">
                What each assistant can use
              </h2>
              <p className="help">
                Choose the screens each assistant can open. Group meeting pages and Guests &amp; leads are on to
                start with. Keys stay hidden from assistants, and an assistant cannot change anyone&apos;s access, unless the
                super admin has given them Full access.
              </p>
              {assistants.length > 0 ? (
                <AssistantAccess slug={site.slug} assistants={assistants} />
              ) : (
                <p className="prose">This site has no assistants yet. Invite one above.</p>
              )}
            </section>
          ) : null}
        </div>

        <div className="col col-side col-side-wide">
          {coChairsOn ? (
            <section className={site.chairsMode === "co" ? "card card-co" : "card"} aria-labelledby="co-h">
              <h2 className="h2" id="co-h">
                {site.chairsMode === "co" ? "This site has co-chairs" : "This site has one chair"}
              </h2>
              <p className="help">With co-chairs turned on, both chairs appear together across the whole site:</p>
              <ul className="ticks">
                {CO_CHAIR_POINTS.map(([where, what]) => (
                  <li key={where}>
                    <Tick />
                    <span>
                      <strong>{where}</strong> {what}
                    </span>
                  </li>
                ))}
              </ul>
              {context.can("front_page.edit") ? (
                <Link href={`${base}/front-page`} className="plain-link">
                  Switch between single chair and co-chairs in Front page settings
                </Link>
              ) : null}
            </section>
          ) : null}

          <section className="card" aria-labelledby="ro-h">
            <h2 className="h2" id="ro-h">
              What each role can do
            </h2>
            <dl className="roles">
              <div>
                <dt>Chair</dt>
                <dd>Everything, including the domain, email settings and who can sign in.</dd>
              </div>
              <div>
                <dt>Co-chair</dt>
                <dd>
                  The same access as the chair: everything on the site. Vistage may name one chair and one
                  co-chair, but here both can do exactly the same things. Appears on the site beside the chair.
                </dd>
              </div>
              <div>
                <dt>Assistant</dt>
                <dd>
                  Creates and edits group meeting pages and handles guest requests. Does not appear on the site.
                  A chair can give an assistant more screens.
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
