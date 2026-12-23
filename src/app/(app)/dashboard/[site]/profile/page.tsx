import Link from "next/link";
import { IntegrationsCard, type IntegrationCardItem } from "@/features/settings/IntegrationsCard";
import { loadChairs, loadProfile } from "@/features/settings/queries";
import { SettingsScreen } from "@/features/settings/SettingsScreen";
import { SignInCard } from "@/features/settings/SignInCard";
import type { SlackCardView } from "@/features/slack/SlackIntegration";
import { loadSlack, slackOutcomeMessage } from "@/features/slack/store";
import { formatStamp } from "@/features/time/zones";
import { requireSiteAccess } from "@/server/auth/guards";
import { loadSiteDomain, refreshSiteDomain } from "@/server/domains";
import { loadEmailSettings, refreshSendingDomain } from "@/server/email-settings";
import { env } from "@/server/env";
import { loadIntegrations } from "@/server/integrations";
import { loadMoreDomains } from "@/server/more-domains";
import { domainProvider } from "@/server/services/domains";
import { levelAllows } from "@/features/access/levels";
import { dashboardAddress } from "@/server/free-pages";

export const metadata = { title: "Profile & integrations" };

// A fixed zone, so the date reads the same on the server and in the browser.
// Sites get their own time zone when meeting pages are built.
const day = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "America/New_York",
});

const STEPS = [
  { href: "#profile", label: "Fill in your profile", note: "Your name, photo and how to reach you." },
  { href: "#domain", label: "Connect your domain", note: "Or keep the address we give you." },
  { href: "#email", label: "Choose how email is sent", note: "It works from our address on day one." },
  { href: "#integrations", label: "Connect the services you use", note: "Only the ones switched on for your site." },
];

/** Profile & integrations. Design file: ChairAdmin.dc.html. */
export default async function ProfilePage(props: {
  params: Promise<{ site: string }>;
  searchParams: Promise<{ chair?: string; slack?: string }>;
}) {
  const { site: slug } = await props.params;
  const context = await requireSiteAccess(slug, "site.settings");
  const { site, viewer, features } = context;
  const base = `/dashboard/${site.slug}`;

  // Statuses that are still waiting are looked at again when the page is read.
  await Promise.all([refreshSiteDomain(site), refreshSendingDomain(site.id)]);

  const chairs = await loadChairs(site.id);
  const query = await props.searchParams;
  const requested = query.chair;
  const own = chairs.find((c) => c.memberId === context.memberId);
  const editing = chairs.find((c) => c.memberId === requested) ?? own ?? chairs[0] ?? null;

  const [profile, domain, email, integrations, kicker, slackView, moreDomains] = await Promise.all([
    editing ? loadProfile(site.id, editing.memberId) : null,
    loadSiteDomain(site),
    loadEmailSettings(site.id),
    loadIntegrations(site.id, features),
    dashboardAddress(site),
    loadSlack(site.id, features),
    loadMoreDomains(site, features),
  ]);

  // Slack is shown only while it is switched on for the site: loadSlack is null otherwise.
  const slack: SlackCardView | null = slackView
    ? {
        connected: slackView.connected,
        how: slackView.how,
        team: slackView.team,
        channel: slackView.channel,
        // Keys stay hidden from assistants, down to the last four characters.
        lastFour: context.actsAsChair ? slackView.lastFour : null,
        connectedOn: slackView.connectedAt ? day.format(slackView.connectedAt) : null,
        lastPost: slackView.lastPost
          ? { ok: slackView.lastPost.ok, when: formatStamp(slackView.lastPost.at.toISOString(), site.timeZone), reason: slackView.lastPost.reason }
          : null,
        oauthReady: slackView.oauthReady,
        connectHref: `/integrations/slack/start?site=${encodeURIComponent(site.slug)}`,
        outcome: slackOutcomeMessage(query.slack, slackView.channel),
      }
    : null;

  const cloudflare = integrations.find((i) => i.key === "cloudflare");
  const items: IntegrationCardItem[] = integrations
    // Slack switched off leaves no trace of it on the screen.
    .filter((integration) => integration.key !== "slack" || slack)
    .map((integration) => ({
    key: integration.key,
    name: integration.name,
    description: integration.description,
    credentialLabel: integration.credentialLabel,
    credentialHelp: integration.credentialHelp,
    isAddon: integration.isAddon,
    state: integration.state,
    // Keys stay hidden from assistants, down to the last four characters.
    lastFour: context.actsAsChair ? integration.lastFour : null,
    connectedOn: integration.connectedAt ? day.format(integration.connectedAt) : null,
  }));

  return (
    <SettingsScreen
      slug={site.slug}
      kicker={kicker}
      rootDomain={env().PLATFORM_ROOT_DOMAIN}
      chairs={chairs}
      showChairSelect={chairs.length > 1 || (chairs.length > 0 && !own)}
      profile={profile}
      chairPageHref={
        context.can("chair_page.edit")
          ? // Opens on the chair whose profile this is.
            `${base}/chair-page${editing && editing.memberId !== own?.memberId ? `?chair=${editing.memberId}` : ""}`
          : null
      }
      domain={domain}
      ownDomain={levelAllows(site.accountLevel, "own_domain")}
      moreDomains={moreDomains}
      cnameTarget={domainProvider().cnameTarget()}
      cloudflare={
        !cloudflare || cloudflare.state === "not_available"
          ? "off"
          : cloudflare.state === "connected"
            ? "connected"
            : "not_connected"
      }
      email={email}
      side={
        <>
          <section className="card" aria-labelledby="st-h">
            <h2 className="h2" id="st-h">
              Getting set up
            </h2>
            <ol className="steps">
              {STEPS.map((step, index) => (
                <li key={step.href}>
                  <span className="step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <a href={step.href}>{step.label}</a>
                    <span className="step-note">{step.note}</span>
                  </span>
                </li>
              ))}
            </ol>
          </section>

          <IntegrationsCard
            slug={site.slug}
            items={items}
            mayManageKeys={context.actsAsChair}
            addOnsHref={context.can("addons.view") ? `${base}/add-ons` : null}
            slack={slack}
          />

          <SignInCard email={viewer.email} provider={env().AUTH_PROVIDER} viewingAs={Boolean(viewer.impersonatedBy)} />

          <section className="card" aria-labelledby="wc-h">
            <h2 className="h2" id="wc-h">
              Who can change this page
            </h2>
            <p className="prose">
              {context.isChair
                ? "You and your co-chair."
                : "The chair, their co-chair, and assistants they have given this screen."}{" "}
              {context.can("site.team") ? (
                <>
                  Manage who has access under <Link href={`${base}/team`}>Team &amp; access</Link>.
                </>
              ) : null}
            </p>
          </section>
        </>
      }
    />
  );
}
