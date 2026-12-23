import { AccountLevelsTable } from "@/features/admin/AccountLevelsTable";
import { AddChairSite } from "@/features/admin/AddChairSite";
import { AdminDomainsTable } from "@/features/admin/AdminDomainsTable";
import { DashboardPrefsTable } from "@/features/admin/DashboardPrefsTable";
import { FeatureAccessTable } from "@/features/admin/FeatureAccessTable";
import { GuestFormsTable } from "@/features/admin/GuestFormsTable";
import { HeldNamesTable } from "@/features/admin/HeldNamesTable";
import { HomeSiteCard } from "@/features/admin/HomeSiteCard";
import { loadHomeSite } from "@/features/admin/main-site/store";
import { loadGuestForms, loadIndustries } from "@/features/admin/guest-forms";
import { IndustryList } from "@/features/admin/IndustryList";
import { ProgramPdfs } from "@/features/admin/ProgramPdfs";
import {
  loadAdminDomains,
  loadAdminSites,
  loadFeatureAccess,
  loadPlatformEmail,
  loadProgramPdfs,
  loadTaRows,
  loadWaitingChairs,
} from "@/features/admin/queries";
import { WaitingChairsTable } from "@/features/admin/WaitingChairsTable";
import { TaGroupsTable } from "@/features/admin/TaGroupsTable";
import { requireSuperAdmin } from "@/server/auth/guards";
import { listHeldNames } from "@/server/more-domains";
import { env } from "@/server/env";
import { PageHeader } from "@/ui/DashboardShell";

export const metadata = { title: "All chair sites" };

/** Super admin: All chair sites. Design file: SuperAdmin.dc.html. */
export default async function AllChairSitesPage() {
  const viewer = await requireSuperAdmin();
  const sites = await loadAdminSites();
  const [heldNames, home] = await Promise.all([listHeldNames(viewer), loadHomeSite(viewer)]);
  const [featureRows, taRows, programPdfs, domainRows, waitingChairs, guestForms, industries] = await Promise.all([
    loadFeatureAccess(sites),
    loadTaRows(sites),
    loadProgramPdfs(),
    loadAdminDomains(sites),
    loadWaitingChairs(sites),
    loadGuestForms(),
    loadIndustries(),
  ]);
  const platformEmail = loadPlatformEmail();

  return (
    <>
      <PageHeader
        kicker="Super admin"
        title="All chair sites"
        action={<AddChairSite rootDomain={env().PLATFORM_ROOT_DOMAIN} />}
      />

      <section className="card" aria-labelledby="fa-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="fa-h">
          Feature access
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          Every feature is built in and can be switched on or off for each chair site. &quot;New sites
          start with&quot; is what a chair gets on day one. A feature that is off does not appear in
          that chair&apos;s dashboard. The last three rows are integrations: a chair can only connect a
          service you have switched on for their site.
        </p>
        {sites.length === 0 ? (
          <p className="prose">There are no chair sites yet. Add the first one with Add a chair site.</p>
        ) : null}
        <FeatureAccessTable sites={sites} rows={featureRows} taRows={taRows} />
      </section>

      {sites.length > 0 ? (
        <section className="card card-gap" aria-labelledby="al-h">
          <h2 className="h2" id="al-h">
            Account levels
          </h2>
          <p className="help" style={{ maxWidth: 860 }}>
            What each chair&apos;s account has. A free account is one page with its request form, and a short dashboard. Paid and Complimentary have
            everything switched on above. Moving a chair down loses none of their work: it is hidden, and comes back when they move up. A change
            is saved at once.
          </p>
          <AccountLevelsTable sites={sites} />
        </section>
      ) : null}

      {sites.length > 0 ? (
        <section className="card card-gap" aria-labelledby="hs-h">
          <h2 className="h2" id="hs-h">
            Requests with no chair
          </h2>
          <p className="help" style={{ maxWidth: 860 }}>
            The main site names no chair. Choose the chair site whose Guests &amp; leads board takes what people ask there: it shows them on a tab of their own,
            apart from that site&apos;s own people, and its team is emailed. The same board keeps a copy of each request sent from a free chair&apos;s page, on a
            third tab. People already on a board stay where they are.
          </p>
          <HomeSiteCard homeId={home.homeId} choices={home.choices} />
        </section>
      ) : null}

      {waitingChairs.length > 0 ? (
        <section className="card card-gap" aria-labelledby="wc-h">
          <h2 className="h2" id="wc-h">
            Chairs who have not signed in yet
          </h2>
          <p className="help" style={{ maxWidth: 860 }}>
            Their site is made, but they have not set a password. Resend invite emails them a new link that works for 30 days. The link in any earlier invite stops working.
          </p>
          <WaitingChairsTable rows={waitingChairs} />
        </section>
      ) : null}

      <section className="card card-gap" aria-labelledby="cd-h">
        <h2 className="h2" id="cd-h">
          Chair domains
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          Custom domains connected by chairs through Cloudflare for SaaS, alongside each site&apos;s
          starter address. Pending domains refresh automatically when checked or via Check now.
        </p>
        <AdminDomainsTable rows={domainRows} />
      </section>

      {heldNames.length > 0 ? (
        <section className="card card-gap" aria-labelledby="hn-h">
          <h2 className="h2" id="hn-h">
            Names on {env().PLATFORM_ROOT_DOMAIN}
          </h2>
          <p className="help" style={{ maxWidth: 860 }}>
            The names chairs have taken in front of {env().PLATFORM_ROOT_DOMAIN}, for a group, a city or a chair&apos;s own page. A name belongs to the first site
            that takes it. Only you can move one to another site: it arrives showing the whole site, and the site it left goes back to its own address.
          </p>
          <HeldNamesTable names={heldNames} sites={sites} />
        </section>
      ) : null}

      <section className="card card-gap" aria-labelledby="dm-h">
        <h2 className="h2" id="dm-h">
          Dashboard &amp; menu layout
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          Choose how the left-hand menu is grouped, collapsed and scrolled for each chair site, and
          which screen the chair lands on after signing in once their profile has a name. Changes
          save immediately.
        </p>
        {sites.length === 0 ? (
          <p className="prose">Add a chair site above to customize its dashboard layout.</p>
        ) : null}
        <DashboardPrefsTable sites={sites} />
      </section>

      <section className="card card-gap" aria-labelledby="ta-h">
        <h2 className="h2" id="ta-h">
          Trusted Advisor groups
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          Only a chair with a Trusted Advisor group assigned by Vistage can have a /trusted-advisors
          page. Confirm the assignment with Vistage yourself, mark the chair verified, then turn the
          page on. The switch stays locked until you have verified.
        </p>
        <TaGroupsTable rows={taRows} />
      </section>

      <section className="card card-gap" aria-labelledby="pe-h" style={{ maxWidth: 860 }}>
        <h2 className="h2" id="pe-h">
          Platform email
        </h2>
        <p className="help">Sent through SendGrid. Each kind of message goes out from its own address.</p>
        <dl style={{ margin: "12px 0 0", display: "flex", flexDirection: "column", gap: 12 }}>
          {platformEmail.map((item) => (
            <div key={item.address}>
              <dt style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>{item.address}</dt>
              <dd style={{ margin: "2px 0 0", fontSize: 14, lineHeight: 1.5, color: "var(--body)" }}>
                {item.use}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="card card-gap" aria-labelledby="pp-h">
        <h2 className="h2" id="pp-h">
          Program PDFs
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          One overview per program, used by the download button on group meeting pages. Upload a PDF
          of up to 10 MB, or paste a link to one, such as a Google Drive link. A chair can replace a
          PDF for their own site.
        </p>
        <ProgramPdfs rows={programPdfs} />
      </section>

      <section className="card card-gap" aria-labelledby="gf-h">
        <h2 className="h2" id="gf-h">
          Guest form fields
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          The fields a new group meeting page&apos;s guest form starts with, for each meeting type. A chair can still switch each field on or off for
          their own page. Pages already made keep their own fields. Full name and email are always asked. &quot;Calls it a firm&quot; asks for a firm
          and a title or role, for leaders of professional service firms. Profession offers the professions on the chair&apos;s Trusted Advisors page.
        </p>
        <GuestFormsTable rows={guestForms} />
      </section>

      <section className="card card-gap" aria-labelledby="in-h">
        <h2 className="h2" id="in-h">
          Industries
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          One list for the whole platform. Group meeting forms offer it under Industries you serve, landing pages offer it for the industry a page is
          for and the industries a Trusted Advisor page&apos;s audience serves, and Trusted Advisors choose from it on their profiles.
        </p>
        <IndustryList industries={industries} />
      </section>

      <section className="card card-gap" aria-labelledby="ai-h" style={{ maxWidth: 760 }}>
        <h2 className="h2" id="ai-h">
          About AI landing pages
        </h2>
        <p className="prose">
          With this on, a chair can generate industry landing pages with AI. It still needs the
          chair&apos;s own OpenAI or Anthropic key. Until they add one, the feature shows in their
          dashboard but is greyed out.
        </p>
      </section>

      <section className="card card-gap" aria-labelledby="pn-h" style={{ maxWidth: 760 }}>
        <h2 className="h2" id="pn-h">
          About event partners and sponsors
        </h2>
        <p className="prose">
          A partner and a sponsor are the same thing here. With this on, a chair can list them on an
          event: a logo, a short description and a link, a presenting or supporting level, and whether
          the partner speaks or co-hosts. With it off, the Partners step and the Partners and sponsors
          section are hidden for that site.
        </p>
      </section>

      <section className="card card-gap" aria-labelledby="pw-h" style={{ maxWidth: 760 }}>
        <h2 className="h2" id="pw-h">
          About Speaker pre-work
        </h2>
        <p className="prose">
          Off for every site at launch. With this on, a chair can add a Before the meeting section to
          a speaker page: questions, reading or items the speaker wants members to prepare. With it
          off, chairs do not see the option and no speaker page shows the section.
        </p>
      </section>
    </>
  );
}
