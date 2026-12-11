import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { E2E_DATABASE_URL } from "../../playwright.config";
import { defaultSettings, FIRST_SITE_CHAIR, firstSiteSettings } from "../../src/features/front-page/settings";

/**
 * Starts every run from the same small world:
 *
 *   alpha     chair alice, assistant amy; set to show co-chairs
 *   bravo     chair bob; has asked for Trusted Advisor verification
 *   clarence  the first site as the platform makes it: the Classic front
 *             page as drawn, with its chair's profile waiting on his invitation
 *   delta     chair dana, co-chair dev, assistant drew; the site the Front
 *             page tests change
 *   echo      chair erin, co-chair eli, assistant ezra; shows both chairs
 *             on a Modern front page; the site the Chair page tests change
 *   owner     the super admin, with no site of their own
 *
 * People are recorded as invitations; each becomes a member the first
 * time they sign in, exactly as in real use.
 */
export default async function globalSetup() {
  const pool = new Pool({ connectionString: E2E_DATABASE_URL, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    await pool.query(`
      truncate table
        audit_log, email_log, site_program_pdfs, programs, site_integrations, integrations,
        site_email_settings, site_domains, chair_profiles, files, ta_verifications,
        site_features, invitations, site_members, users, site_feed_cache, site_front_pages,
        groups, chair_pages, sites
      restart identity cascade
    `);
    const programs = [
      ["ce", "Chief Executive Program", "Chief Executive", true],
      ["sb", "Small Business Program", "Small Business", true],
      ["ta", "Trusted Advisor Program", "Trusted Advisor", true],
    ];
    for (const [index, [id, name, short, hasProgram]] of programs.entries()) {
      await pool.query(
        `insert into programs (id, name, short, label, headline, lead, who, format, blurb, explore_url, has_program, ask_revenue, sort)
         values ($1, $2, $3, '', '', '', '', '', '', '', $4, true, $5)`,
        [id, name, short, hasProgram, index],
      );
    }
    await pool.query(`
      insert into integrations (key, name, switch_name, switch_description, chair_description, credential_label, credential_help, availability, is_addon, sort) values
        ('sendgrid', 'SendGrid', 'Connect SendGrid', 'Integration. The chair can connect their own SendGrid account and send email from their own domain.', 'Sends your email from your own domain.', 'SendGrid API key', 'Create a key in your own SendGrid account and paste it here.', 'available', false, 10),
        ('cloudflare', 'Cloudflare', 'Connect Cloudflare', 'Integration. The chair can connect their own Cloudflare account so their domain records are added for them.', 'Adds the records your domain needs, so you do not have to.', 'Cloudflare API token', 'Create a token in your own Cloudflare account that covers your domain and paste it here.', 'available', false, 20),
        ('call_flow_tracker', 'Call Flow Tracker', 'Connect Call Flow Tracker', 'Add-on integration. The chair can connect a Call Flow Tracker account to their site.', 'Add-on. Tracks the phone calls your site brings in.', null, null, 'coming_soon', true, 30)
    `);
    const site = async (slug: string, name: string) => {
      const created = await pool.query(`insert into sites (slug, name) values ($1, $2) returning id`, [slug, name]);
      const id = created.rows[0].id as string;
      await pool.query(`insert into site_email_settings (site_id) values ($1)`, [id]);
      await pool.query(`insert into ta_verifications (site_id) values ($1)`, [id]);
      return id;
    };
    const invite = (siteId: string, email: string, role: string, name: string) =>
      pool.query(`insert into invitations (site_id, email, role, name) values ($1, $2, $3, $4)`, [siteId, email, role, name]);

    const alpha = await site("alpha", "Alpha CEO Group");
    const bravo = await site("bravo", "Bravo Leaders");
    // The Front page setting (built in a later step) that Team & access reports on.
    await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [alpha]);
    await invite(alpha, "alice@e2e.test", "chair", "Alice Chair");
    await invite(alpha, "amy@e2e.test", "assistant", "Amy Assistant");
    await invite(bravo, "bob@e2e.test", "chair", "Bob Chair");
    await pool.query(
      `update ta_verifications set status = 'requested', group_name = 'Bravo Trusted Advisors', requested_at = now() where site_id = $1`,
      [bravo],
    );

    const frontPage = (siteId: string, settings: object) =>
      pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [
        siteId,
        JSON.stringify(settings),
      ]);
    const inviteChair = (siteId: string, email: string, role: string, name: string, profile: object) =>
      pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, $3, $4, $5)`, [
        siteId,
        email,
        role,
        name,
        JSON.stringify({ profile }),
      ]);

    const clarence = await site("clarence", "CEO Advisory Group");
    await frontPage(clarence, firstSiteSettings());
    await inviteChair(clarence, "clarence@e2e.test", "chair", "Clarence Williams", FIRST_SITE_CHAIR);

    const delta = await site("delta", "Delta CEO Group");
    await frontPage(delta, defaultSettings());
    await inviteChair(delta, "dana@e2e.test", "chair", "Dana Chair", {
      firstName: "Dana",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-2000",
      shortBio: "Dana brings leaders together to solve their hardest problems.",
      linkedinUrl: "https://www.linkedin.com/in/dana-chair-example",
      vistageUrl: "https://vistage.com/chairs/dana.chair",
    });
    await inviteChair(delta, "dev@e2e.test", "co_chair", "Dev Cochair", {
      firstName: "Dev",
      lastName: "Cochair",
      title: "Vistage Chair",
      phone: "(555) 010-3000",
      shortBio: "Dev spent twenty years running companies before becoming a chair.",
      linkedinUrl: "https://www.linkedin.com/in/dev-cochair-example",
    });
    await invite(delta, "drew@e2e.test", "assistant", "Drew Assistant");

    const echo = await site("echo", "Echo CEO Group");
    await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [echo]);
    await frontPage(echo, { ...defaultSettings(), template: "modern", chairsMode: "co" });
    await inviteChair(echo, "erin@e2e.test", "chair", "Erin Chair", {
      firstName: "Erin",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-4000",
      shortBio: "Erin has chaired peer groups of chief executives for a decade.",
      vistageUrl: "https://www.vistage.com/chairs/erin.chair",
    });
    await inviteChair(echo, "eli@e2e.test", "co_chair", "Eli Cochair", {
      firstName: "Eli",
      lastName: "Cochair",
      title: "Vistage Chair",
      phone: "(555) 010-5000",
      shortBio: "Eli built and sold two companies before he became a chair.",
    });
    await invite(echo, "ezra@e2e.test", "assistant", "Ezra Assistant");
  } finally {
    await pool.end();
  }
}
