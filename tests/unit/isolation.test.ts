import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { platformDb, schema, siteDb } from "@/server/db/client";
import { makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

/**
 * One site never sees another site's data.
 *
 * These tests act as site A and try, by every route, to read or change
 * what belongs to site B. Each attempt must come back empty or be refused
 * by the database itself, even though the query "forgot" its site filter.
 */
describe("site isolation", () => {
  beforeEach(resetDatabase);

  async function twoSites() {
    const a = await makeSite("alpha");
    const b = await makeSite("bravo");
    const db = platformDb();
    const [inviteA] = await db
      .insert(schema.invitations)
      .values({ siteId: a.id, email: "guest-a@platform.test", role: "assistant" })
      .returning();
    const [inviteB] = await db
      .insert(schema.invitations)
      .values({ siteId: b.id, email: "guest-b@platform.test", role: "assistant" })
      .returning();
    await db.insert(schema.siteFeatures).values([
      { siteId: a.id, featureKey: "events", enabled: true },
      { siteId: b.id, featureKey: "events", enabled: false },
    ]);
    return { a, b, inviteA, inviteB };
  }

  it("shows a site only its own rows when the query has no site filter", async () => {
    const { a, inviteA } = await twoSites();
    const seen = await siteDb(a.id, (tx) => tx.select().from(schema.invitations));
    expect(seen.map((r) => r.id)).toEqual([inviteA.id]);

    const features = await siteDb(a.id, (tx) => tx.select().from(schema.siteFeatures));
    expect(features).toHaveLength(1);
    expect(features[0].siteId).toBe(a.id);
  });

  it("finds nothing when asked for another site's row by its id", async () => {
    const { a, inviteB } = await twoSites();
    const seen = await siteDb(a.id, (tx) =>
      tx.select().from(schema.invitations).where(eq(schema.invitations.id, inviteB.id)),
    );
    expect(seen).toEqual([]);
  });

  it("cannot change or delete another site's rows", async () => {
    const { a, inviteB } = await twoSites();
    const updated = await siteDb(a.id, (tx) =>
      tx
        .update(schema.invitations)
        .set({ status: "revoked" })
        .where(eq(schema.invitations.id, inviteB.id))
        .returning(),
    );
    expect(updated).toEqual([]);

    const deleted = await siteDb(a.id, (tx) =>
      tx.delete(schema.invitations).where(eq(schema.invitations.id, inviteB.id)).returning(),
    );
    expect(deleted).toEqual([]);

    const [still] = await platformDb()
      .select()
      .from(schema.invitations)
      .where(eq(schema.invitations.id, inviteB.id));
    expect(still.status).toBe("pending");
  });

  it("is refused when it tries to write a row into another site", async () => {
    const { a, b } = await twoSites();
    await expect(
      siteDb(a.id, (tx) =>
        tx
          .insert(schema.invitations)
          .values({ siteId: b.id, email: "planted@platform.test", role: "chair" }),
      ),
    ).rejects.toThrow();
    await expect(
      siteDb(a.id, (tx) =>
        tx
          .update(schema.invitations)
          .set({ siteId: b.id })
          .where(eq(schema.invitations.siteId, a.id)),
      ),
    ).rejects.toThrow();
  });

  it("lets a site read only its own row in sites, and never create or delete a site", async () => {
    const { a, b } = await twoSites();
    const seen = await siteDb(a.id, (tx) => tx.select().from(schema.sites));
    expect(seen.map((s) => s.id)).toEqual([a.id]);

    await expect(
      siteDb(a.id, (tx) => tx.insert(schema.sites).values({ slug: "sneaky", name: "Sneaky" })),
    ).rejects.toThrow();
    await expect(
      siteDb(a.id, (tx) => tx.delete(schema.sites).where(eq(schema.sites.id, b.id))),
    ).rejects.toThrow();
  });

  it("lets a site see only the people who belong to it", async () => {
    const { a, b } = await twoSites();
    const { user: alice } = await makeMember(a.id, "chair", "alice@platform.test");
    await makeMember(b.id, "chair", "bob@platform.test");
    const seen = await siteDb(a.id, (tx) => tx.select().from(schema.users));
    expect(seen.map((u) => u.id)).toEqual([alice.id]);
  });

  it("cannot write to shared reference data or to users", async () => {
    const { a } = await twoSites();
    await expect(
      siteDb(a.id, (tx) =>
        tx.insert(schema.users).values({ email: "made-up@platform.test", isSuperAdmin: true }),
      ),
    ).rejects.toThrow();
    await expect(
      siteDb(a.id, (tx) => tx.update(schema.users).set({ isSuperAdmin: true })),
    ).rejects.toThrow();
  });

  it("does not leave the lock on, or off, after the work is done", async () => {
    const { a } = await twoSites();
    await siteDb(a.id, (tx) => tx.select().from(schema.invitations));
    // The platform door sees both sites again...
    const all = await platformDb().select().from(schema.invitations);
    expect(all).toHaveLength(2);
    // ...and the role and site setting did not stick to the connection.
    const state = await platformDb().execute(
      sql`select current_user as role, current_setting('app.site_id', true) as site`,
    );
    expect(state.rows[0].role).not.toBe("app_site");
    expect(state.rows[0].site ?? "").toBe("");
  });

  it("refuses to open the site door without a site id", async () => {
    await expect(siteDb("", async () => 1)).rejects.toThrow();
    await expect(siteDb("not-a-uuid' or 1=1 --", async () => 1)).rejects.toThrow();
  });

  it("has the lock switched on for every table that belongs to a site", async () => {
    // Any table with a site_id column, plus sites and users themselves.
    const result = await platformDb().execute(sql`
      select c.relname as table_name,
             c.relrowsecurity as locked,
             exists (
               select 1 from pg_policies p
               where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'site_isolation'
             ) as has_policy
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where c.relkind = 'r'
        and (
          c.relname in ('sites', 'users')
          or exists (
            select 1 from information_schema.columns col
            where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'site_id'
          )
        )
      order by 1
    `);
    expect(result.rows.length).toBeGreaterThanOrEqual(14);
    const unlocked = result.rows.filter((r) => !r.locked || !r.has_policy).map((r) => r.table_name);
    expect(unlocked, `tables missing row-level security: ${unlocked.join(", ")}`).toEqual([]);
  });

  /**
   * The platform's own tables: they belong to no site, so the site door
   * has no business with them. A new table must be one or the other.
   */
  const PLATFORM_ONLY: Record<string, string> = {
    programs: "the meeting types, the same for every site",
    industries: "the industry list every site offers, kept by the super admin",
    integrations: "the list of services a chair can connect, with no keys in it",
    add_ons: "the add-ons the super admin promotes",
    add_on_asks: "when each site last asked about an add-on, read only by the platform",
    outreach_chairs: "the super admin's list of other chairs",
    outreach_messages: "what Chair outreach sent",
    outreach_settings: "Chair outreach's feedback questions",
    outreach_tokens: "the links in outreach messages, kept as hashes",
    platform_form_hits: "the limits on forms that belong to no site",
    impersonations: "who the super admin viewed as, and when, with each token kept as a hash",
    dashboards: "the dashboards the super admin keeps",
    dashboard_addresses: "each dashboard's addresses, with the records that connect them",
    dashboard_questions: "what each dashboard's invitation form asks",
    dashboard_group_types: "the group types each invitation form offers",
    dashboard_requests: "people who asked for an invitation to a dashboard",
    dashboard_slack: "the Slack channel each dashboard's requests are posted in",
    hostname_claims: "one register of every connected address, kept by the database itself",
    plans: "the packages a chair can enrol in, each with its Stripe price",
    plan_add_ons: "the add-ons each plan includes",
    add_on_prices: "what an add-on costs by itself",
    site_subscriptions: "the platform's copy of each Stripe subscription a chair site pays",
    site_add_on_choices: "the super admin's own word on an add-on for one chair site",
    payment_events: "the events Stripe sent that were acted on, so none is acted on twice",
    area_pages: "pages on the platform's own site that list the chairs in one place, made by the super admin",
    area_page_chairs: "the chairs the super admin put on each area page, in order",
  };

  it("has every table either locked to a site or listed as the platform's own", async () => {
    const result = await platformDb().execute(sql`
      select c.relname as table_name,
             c.relrowsecurity as locked,
             exists (
               select 1 from information_schema.columns col
               where col.table_schema = 'public' and col.table_name = c.relname and col.column_name = 'site_id'
             ) as has_site,
             exists (
               select 1 from pg_policies p
               where p.schemaname = 'public' and p.tablename = c.relname and p.policyname = 'site_isolation'
             ) as has_policy
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
      where c.relkind = 'r' and c.relname not like '__drizzle%'
      order by 1
    `);
    const tables = result.rows as { table_name: string; locked: boolean; has_site: boolean; has_policy: boolean }[];
    const neither = tables.filter((t) => !(t.locked && t.has_policy) && !PLATFORM_ONLY[t.table_name]).map((t) => t.table_name);
    expect(neither, `tables neither locked to a site nor listed as the platform's own: ${neither.join(", ")}`).toEqual([]);
    // A table that belongs to sites is never waved through as the platform's own.
    expect(tables.filter((t) => t.has_site && PLATFORM_ONLY[t.table_name]).map((t) => t.table_name)).toEqual([]);
    // And the list holds no table that no longer exists.
    const names = new Set(tables.map((t) => t.table_name));
    expect(Object.keys(PLATFORM_ONLY).filter((name) => !names.has(name))).toEqual([]);
  });

  it("gives the site door nothing from the platform's own tables that hold anything private", async () => {
    const site = await makeSite("alpha");
    await platformDb().insert(schema.platformFormHits).values({ form: "outreach_join", addressHash: "x".repeat(64) });
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const person = await makeUser("person@alpha.test");
    await platformDb().insert(schema.impersonations).values({ adminUserId: owner.id, targetUserId: person.id, tokenHash: "y".repeat(64), expiresAt: new Date(Date.now() + 60_000) });
    for (const table of ["outreach_chairs", "outreach_tokens", "outreach_messages", "platform_form_hits", "add_on_asks", "impersonations"]) {
      const seen = await siteDb(site.id, async (tx) => Number((await tx.execute(sql.raw(`select count(*)::int as n from ${table}`))).rows[0].n)).catch(() => 0);
      expect(seen, table).toBe(0);
    }
  });
});
