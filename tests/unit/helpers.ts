import { sql } from "drizzle-orm";
import { platformDb, schema } from "@/server/db/client";
import type { SiteRole } from "@/server/db/schema";

/** Empties every table, so each test starts from nothing. */
export async function resetDatabase() {
  await platformDb().execute(sql`
    truncate table
      audit_log, email_log, site_program_pdfs, programs, site_integrations, integrations,
      site_email_settings, site_domains, chair_profiles, files, ta_verifications,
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
  await platformDb().insert(schema.taVerifications).values({ siteId: site.id });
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
