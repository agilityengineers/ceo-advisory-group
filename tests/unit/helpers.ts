import { sql } from "drizzle-orm";
import { PROGRAMS } from "@/features/programs/programs.data";
import { platformDb, schema } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";
import { fakeWorld } from "@/server/services/fake-world";

/** Empties every table, so each test starts from nothing. */
export async function resetDatabase() {
  await platformDb().execute(sql`
    truncate table
      payment_events, site_add_on_choices, site_subscriptions, add_on_prices, plan_add_ons, plans, area_page_chairs, area_pages, audit_log, email_log, site_program_pdfs, programs, site_integrations, integrations,
      site_email_settings, site_domains, site_addresses, free_page_addresses, dashboard_addresses, dashboards, hostname_claims, chair_profiles, files, group_verifications, group_chairs,
      site_features, invitations, site_members, users, site_feed_cache, site_front_pages,
      groups, chair_pages, public_form_hits, lead_events, leads, lead_board_settings, lead_stages,
      meeting_pages, speaker_attachments, speakers, speaker_access_tries, speaker_list_settings,
      event_signups, event_hosts, events, advisors, advisor_pages, landing_pages, landing_ai_keys, landing_page_deletions,
      add_on_asks, add_ons, outreach_messages, outreach_tokens, outreach_chairs, outreach_settings, platform_form_hits, impersonations, chair_onboarding, recipient_answers, site_slack, sites
    restart identity cascade
  `);
}

let counter = 0;

export async function makeSite(slug?: string) {
  counter += 1;
  const [site] = await platformDb()
    .insert(schema.sites)
    .values({ slug: slug ?? `site-${counter}`, name: `Site ${counter}` })
    .returning();
  await platformDb().insert(schema.siteEmailSettings).values({ siteId: site.id });
  return site;
}

export async function makeUser(email?: string, options: { superAdmin?: boolean } = {}) {
  counter += 1;
  const [user] = await platformDb()
    .insert(schema.users)
    .values({ email: email ?? `person-${counter}@platform.test`, isSuperAdmin: options.superAdmin ?? false })
    .returning();
  return user;
}

export async function makeMember(
  siteId: string,
  role: SiteRole,
  email?: string,
  capabilities: string[] | null = null,
) {
  const user = await makeUser(email);
  const [member] = await platformDb()
    .insert(schema.siteMembers)
    .values({ siteId, userId: user.id, role, capabilities })
    .returning();
  return { user, member };
}

/** Switches a feature or integration for a site, as the super admin would. */
export async function switchOn(siteId: string, featureKey: string, enabled = true) {
  await platformDb()
    .insert(schema.siteFeatures)
    .values({ siteId, featureKey, enabled })
    .onConflictDoUpdate({
      target: [schema.siteFeatures.siteId, schema.siteFeatures.featureKey],
      set: { enabled },
    });
}

/** Adds one of the platform's programs, as the platform starts with it, unless it is there already. */
export async function seedProgram(programId: string) {
  const index = PROGRAMS.findIndex((program) => program.id === programId);
  const seed = PROGRAMS[index];
  if (!seed) return;
  await platformDb()
    .insert(schema.programs)
    .values({
      id: seed.id,
      name: seed.name,
      short: seed.short,
      label: seed.label,
      headline: seed.headline,
      lead: seed.lead,
      who: seed.who,
      format: seed.format,
      blurb: seed.blurb,
      exploreUrl: seed.url,
      hasProgram: seed.hasProgram,
      askRevenue: seed.askRevenue,
      sort: index,
    })
    .onConflictDoNothing();
}

/** One of a site's groups, led by the chairs named (by membership id). */
export async function makeGroup(
  siteId: string,
  input: { programId?: string; internalName?: string; publicName?: string; chairIds?: string[]; linksTo?: "meeting" | "advisors"; sort?: number } = {},
) {
  const programId = input.programId ?? "ce";
  // Tests empty the programs table: the group's own program is added if it is missing.
  await seedProgram(programId);
  const [group] = await platformDb()
    .insert(schema.groups)
    .values({
      siteId,
      programId,
      internalName: input.internalName ?? "",
      publicName: input.publicName ?? "",
      linksTo: input.linksTo ?? (programId === "ta" ? "advisors" : "meeting"),
      sort: input.sort ?? 0,
    })
    .returning();
  for (const memberId of input.chairIds ?? []) {
    await platformDb().insert(schema.groupChairs).values({ siteId, groupId: group.id, memberId, sort: input.sort ?? 0 });
  }
  return group;
}

/**
 * A Trusted Advisor group with its verification, as the super admin
 * leaves it. Returns the group. Defaults to "verified".
 */
export async function verifyTaGroup(
  siteId: string,
  input: { status?: "none" | "requested" | "verified"; internalName?: string; publicName?: string; chairIds?: string[] } = {},
) {
  const group = await makeGroup(siteId, { programId: "ta", internalName: input.internalName ?? "TA 01533", publicName: input.publicName, chairIds: input.chairIds });
  await platformDb()
    .insert(schema.groupVerifications)
    .values({ groupId: group.id, siteId, status: input.status ?? "verified", requestedAt: new Date(), verifiedAt: input.status === "verified" || !input.status ? new Date() : null });
  return group;
}

/**
 * The emails that told somebody about a request: to the team, an advisor
 * or the super admin. Every message but the two a person gets about
 * themselves: word that their own request arrived, and their welcome.
 */
export function teamMail() {
  return fakeWorld().sent.filter((mail) => !mail.subject.startsWith("We have your ") && !mail.subject.startsWith("Welcome to "));
}
