import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { E2E_DATABASE_URL } from "../../playwright.config";
import { STARTING_ADD_ONS } from "../../src/features/add-ons/catalogue.data";
import { defaultSettings, FIRST_SITE_CHAIR, firstSiteSettings } from "../../src/features/front-page/settings";
import { PROGRAMS } from "../../src/features/programs/programs.data";
import { startingDoc as speakerStartingDoc } from "../../src/features/speakers/rules";
import { seedEveryPageWorld } from "./every-page-world";
import { seedLandingWorld } from "./landing-world";
import { startingQuestions } from "./starting-questions";

/**
 * Starts every run from the same small world:
 *
 *   alpha     chair alice, assistant amy; set to show co-chairs
 *   bravo     chair bob; has asked for Trusted Advisor verification
 *   clarence-williams
 *             the first chair site as the platform makes it: the Classic
 *             front page as drawn, with its chair's profile waiting on his
 *             invitation. Its old address, clarence, is sent on to it
 *   delta     chair dana, co-chair dev, assistant drew; the site the Front
 *             page tests change
 *   echo      chair erin, co-chair eli, assistant ezra; shows both chairs
 *             on a Modern front page; the site the Chair page tests change
 *   foxtrot   chair fay, co-chair finn, assistant flo; shows both chairs on
 *             a Modern front page; the site the meeting page and Guests &
 *             leads tests change
 *   golf      chair gus, with a booking link, on a Midnight front page
 *   hotel     chair hal, with no booking link
 *   india     chair ivy, co-chair ian, assistant iris; a Modern front page
 *             and three published meeting pages (two coming up, one that
 *             has taken place); the site the Speakers tests change
 *   juliet    chair jo, co-chair jay, assistant jen (the usual two screens)
 *             and assistant jill (given Events); Events switched on, Event
 *             partners off; a Modern front page and one published speaker
 *             page; the site the Events tests change
 *   kilo      chair kim, with a Vistage page; Events switched on; the chair
 *             from another group who co-hosts juliet's event
 *   lima      chair lee; has not asked for Trusted Advisor verification
 *   mike      chair mia (already signed up, with a chair page and a
 *             Trusted Advisor group card); Trusted Advisors verified, on and
 *             published, with advisors ann (contact shown), ben (contact
 *             private) and cal (members only), all invited
 *   november  chair nina (already signed up, with a city and a LinkedIn
 *             link), assistant nora (given Landing pages) and assistant ned
 *             (the usual two screens); AI landing pages switched on, no key
 *             yet; a Modern front page and one published Chief Executive
 *             meeting coming up; the site the Landing pages tests change
 *   oscar     chair oli; AI landing pages switched on, no key yet; the site
 *             the phone tests of Landing pages change
 *   quebec    chair quinn (a photo, a chair page on the site) and co-chair
 *             quade (no photo, his page on vistage.com), shown together on
 *             a Modern front page that reads one feed; AI landing pages
 *             switched on and one landing page published; the site the
 *             landing page tests change when they need two chairs
 *   papa      chair pam, on a Modern front page; the chair the main site
 *             tests pass a person on to, once Send to a chair is on
 *   victor    chair vera and assistant vic, who have both signed in
 *             before; the site the View as tests change
 *   kappa     chair kira, invited to the guided set-up with nothing filled
 *             in; the site the Get started tests take from a first sign-in
 *             to a published front page, chair page and meeting page
 *   lambda    chair lumi, with a profile, invited to the guided set-up; she
 *             invites her co-chair, levi, from Team & access during the tests
 *   sierra    chair sara and co-chair seth, both invited to the guided
 *             set-up with nothing filled in; Finish later, and the keyboard
 *   tango     chair tara and co-chair theo, both invited to the guided
 *             set-up with nothing filled in; skipping steps and finishing
 *             without publishing, and View as
 *   uniform   chair uma, with a profile, invited to the guided set-up;
 *             co-chair ursa, invited before the guided set-up existed; and
 *             assistant ugo, given Profile & integrations: who Get started
 *             is not for, and its switch
 *   omega     chair opal, invited to the guided set-up; the site the phone
 *             test of Get started changes
 *   owner     the super admin, with no site of their own
 *
 * lou@e2e.test belongs to no site: a chair invited to co-host who has no
 * site on the platform.
 *
 * romeo is landing-list.spec.ts's own: it makes the site and takes it away
 * again, so nothing here may use that name.
 *
 * zulu, yankee, xray and whiskey are every-page.spec.ts's own (see every-page-world.ts).
 * So is "main", the platform's own site: there can only be one, so
 * main-site.spec.ts uses it too, and adds only a person of its own.
 *
 * People are recorded as invitations; each becomes a member the first
 * time they sign in, exactly as in real use. An invitation written here by
 * hand carries no mark for the guided set-up, as one made before Get
 * started existed carries none: only the chairs of kappa to omega are
 * given it (inviteToSetUp), the way the app marks every chair it invites.
 */
export default async function globalSetup() {
  const pool = new Pool({ connectionString: E2E_DATABASE_URL, max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
    await pool.query(`
      truncate table
        audit_log, email_log, site_program_pdfs, programs, site_integrations, integrations,
        site_email_settings, site_domains, site_addresses, dashboard_addresses, dashboards, hostname_claims, chair_profiles, files, group_verifications, group_chairs,
        site_features, invitations, site_members, users, site_feed_cache, site_front_pages,
        groups, chair_pages, public_form_hits, lead_events, leads, lead_board_settings, lead_stages,
        meeting_pages, speaker_attachments, speakers, speaker_access_tries, speaker_list_settings,
        event_signups, event_hosts, events, advisors, advisor_pages, landing_pages, landing_ai_keys, landing_page_deletions,
        payment_events, site_add_on_choices, site_subscriptions, add_on_prices, plan_add_ons, plans,
        add_on_asks, add_ons, outreach_messages, outreach_tokens, outreach_chairs, outreach_settings, platform_form_hits, impersonations, chair_onboarding, recipient_answers, site_slack, sites
      restart identity cascade
    `);
    // Chair Dashboard, exactly as the platform makes it: switched off, with two addresses that are not connected.
    await pool.query(`
      with made as (insert into dashboards (key, role, name, made_for) values ('chair', 'chair', 'Chair Dashboard', 'Chairs of peer groups') returning id)
      insert into dashboard_addresses (dashboard_id, hostname, is_main)
      select made.id, address.hostname, address.is_main from made, (values ('chair-dashboard.com', true), ('chairdashboard.com', false)) as address (hostname, is_main)
    `);
    await startingQuestions(pool);
    // The meeting types, exactly as the platform seeds them.
    for (const [index, program] of PROGRAMS.entries()) {
      await pool.query(
        `insert into programs (id, name, short, label, headline, lead, who, format, blurb, explore_url, has_program, ask_revenue, guest_form, sort)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          program.id,
          program.name,
          program.short,
          program.label,
          program.headline,
          program.lead,
          program.who,
          program.format,
          program.blurb,
          program.url,
          program.hasProgram,
          program.askRevenue,
          JSON.stringify(program.guestForm),
          index,
        ],
      );
    }
    await pool.query(`
      insert into integrations (key, name, switch_name, switch_description, chair_description, credential_label, credential_help, availability, is_addon, sort) values
        ('sendgrid', 'SendGrid', 'Connect SendGrid', 'Integration. The chair can connect their own SendGrid account and send email from their own domain.', 'Sends your email from your own domain.', 'SendGrid API key', 'Create a key in your own SendGrid account and paste it here.', 'available', false, 10),
        ('cloudflare', 'Cloudflare', 'Connect Cloudflare', 'Integration. The chair can connect their own Cloudflare account so their domain records are added for them.', 'Adds the records your domain needs, so you do not have to.', 'Cloudflare API token', 'Create a token in your own Cloudflare account that covers your domain and paste it here.', 'available', false, 20),
        ('slack', 'Slack', 'Connect Slack', 'Integration. The chair can connect a Slack channel that is told when someone new arrives on Guests & leads.', 'Posts new people on your Guests & leads board to a Slack channel.', 'Slack webhook address', 'In Slack, add an incoming webhook for the channel you want, then paste its address here. It starts with https://hooks.slack.com/.', 'available', false, 25),
        ('call_flow_tracker', 'Call Flow Tracker', 'Connect Call Flow Tracker', 'Add-on integration. The chair can connect a Call Flow Tracker account to their site.', 'Add-on. Tracks the phone calls your site brings in.', null, null, 'coming_soon', true, 30)
    `);
    // The add-ons the platform starts with, exactly as it seeds them.
    for (const addOn of STARTING_ADD_ONS) {
      await pool.query(
        `insert into add_ons (seed_key, name, description, link, picture_path, promoted, audience, sort) values ($1, $2, $3, $4, $5, $7, 'joined', $6)`,
        [addOn.seedKey, addOn.name, addOn.description, addOn.link, addOn.picturePath, addOn.sort, addOn.promoted],
      );
    }
    const site = async (slug: string, name: string) => {
      const created = await pool.query(`insert into sites (slug, name) values ($1, $2) returning id`, [slug, name]);
      const id = created.rows[0].id as string;
      await pool.query(`insert into site_email_settings (site_id) values ($1)`, [id]);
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
    // Bravo asked to have its Trusted Advisor group verified, under its Vistage number.
    {
      const asked = await pool.query(`insert into groups (site_id, internal_name, program_id, links_to, sort) values ($1, 'TA 04417', 'ta', 'advisors', 0) returning id`, [bravo]);
      await pool.query(`insert into group_verifications (group_id, site_id, status, requested_at) values ($1, $2, 'requested', now())`, [asked.rows[0].id, bravo]);
    }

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

    const clarence = await site("clarence-williams", "CEO Advisory Group");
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

    const foxtrot = await site("foxtrot", "Foxtrot CEO Group");
    await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [foxtrot]);
    await frontPage(foxtrot, { ...defaultSettings(), template: "modern", chairsMode: "co" });
    await inviteChair(foxtrot, "fay@e2e.test", "chair", "Fay Chair", {
      firstName: "Fay",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-6000",
      shortBio: "Fay has led chief executive groups since 2014.",
    });
    await inviteChair(foxtrot, "finn@e2e.test", "co_chair", "Finn Cochair", {
      firstName: "Finn",
      lastName: "Cochair",
      title: "Vistage Chair",
      phone: "(555) 010-6500",
      shortBio: "Finn ran a manufacturing company for fifteen years.",
    });
    await invite(foxtrot, "flo@e2e.test", "assistant", "Flo Assistant");

    // Who gets a page's requests (recipients.spec.ts): co-chair Remy accepts after Rory's pages are published.
    const redwood = await site("redwood", "Redwood CEO Group");
    await frontPage(redwood, defaultSettings());
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'events', true)`, [redwood]);
    await inviteChair(redwood, "rory@e2e.test", "chair", "Rory Chair", { firstName: "Rory", lastName: "Chair", title: "Vistage Chair" });
    await inviteChair(redwood, "remy@e2e.test", "co_chair", "Remy Cochair", { firstName: "Remy", lastName: "Cochair", title: "Vistage Chair" });

    const golf = await site("golf", "Golf Leaders");
    await frontPage(golf, { ...defaultSettings(), template: "midnight" });
    await inviteChair(golf, "gus@e2e.test", "chair", "Gus Chair", {
      firstName: "Gus",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-7000",
      shortBio: "Gus works with owners of growing companies.",
      bookingUrl: "https://calendly.com/gus-chair/15-minute-call",
    });

    const hotel = await site("hotel", "Hotel Peer Group");
    await frontPage(hotel, defaultSettings());
    await inviteChair(hotel, "hal@e2e.test", "chair", "Hal Chair", {
      firstName: "Hal",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-8000",
      shortBio: "Hal chairs a group of small business owners.",
    });

    const india = await site("india", "India CEO Group");
    await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [india]);
    await frontPage(india, { ...defaultSettings(), template: "modern", chairsMode: "co" });
    await inviteChair(india, "ivy@e2e.test", "chair", "Ivy Chair", {
      firstName: "Ivy",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 010-9000",
      shortBio: "Ivy has chaired groups of chief executives for twelve years.",
      bookingUrl: "https://calendly.com/ivy-chair/15-minute-call",
    });
    await inviteChair(india, "ian@e2e.test", "co_chair", "Ian Cochair", {
      firstName: "Ian",
      lastName: "Cochair",
      title: "Vistage Chair",
      phone: "(555) 010-9500",
      shortBio: "Ian ran a logistics company before he became a chair.",
    });
    await invite(india, "iris@e2e.test", "assistant", "Iris Assistant");
    // Published meeting pages for speakers to be attached to, dated from today.
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const meetingPage = (slug: string, programId: string, date: string, where: string) => {
      const doc = {
        programId,
        slug,
        headline: `Speaker day ${slug}`,
        lead: "A morning with a guest speaker.",
        who: "",
        format: "",
        date,
        startTime: "08:00",
        endTime: "12:00",
        attend: "in_person",
        where,
        guestSeats: null,
        sections: { location: false, about: true, agenda: false, speaker: true, program: false, chair: true },
        agenda: [],
        sendTo: [],
        ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
      };
      return pool.query(
        `insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, $2, $3, 'published', $4, $4, now())`,
        [india, programId, slug, JSON.stringify(doc)],
      );
    };
    await meetingPage("ce-coming", "ce", day(21), "Alpharetta Conference Center, 100 Main St");
    await meetingPage("ce-later", "ce", day(49), "Alpharetta Conference Center, 100 Main St");
    await meetingPage("ce-past", "ce", day(-14), "Alpharetta Conference Center, 100 Main St");

    const juliet = await site("juliet", "Juliet CEO Group");
    await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [juliet]);
    await frontPage(juliet, { ...defaultSettings(), template: "modern", chairsMode: "co" });
    await inviteChair(juliet, "jo@e2e.test", "chair", "Jo Chair", {
      firstName: "Jo",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 011-1000",
      shortBio: "Jo has chaired chief executive groups for nine years.",
    });
    await inviteChair(juliet, "jay@e2e.test", "co_chair", "Jay Cochair", {
      firstName: "Jay",
      lastName: "Cochair",
      title: "Vistage Chair",
      phone: "(555) 011-2000",
      shortBio: "Jay ran a software company before he became a chair.",
    });
    await invite(juliet, "jen@e2e.test", "assistant", "Jen Assistant");
    await pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, 'assistant', $3, $4)`, [
      juliet,
      "jill@e2e.test",
      "Jill Assistant",
      JSON.stringify({ capabilities: ["events.edit", "leads.work"] }),
    ]);
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'events', true)`, [juliet]);
    const talk = { id: "talkone01", title: "Leading through change", summary: "How leaders keep a team steady when the market moves.", about: "", takeaways: [], bestFor: "" };
    const speakerDoc = {
      ...speakerStartingDoc("Sam Speaker", []),
      slug: "sam-speaker",
      role: "Founder, Steady Co",
      talks: [talk],
      next: { seat: false, meetingLink: true, interview: false, sendTo: [] },
    };
    await pool.query(
      `insert into speakers (site_id, slug, status, draft, published, published_at, members_key, access_secret) values ($1, 'sam-speaker', 'published', $2, $2, now(), $3, $4)`,
      [juliet, JSON.stringify(speakerDoc), "members-key-for-sam-speaker-0001", "access-secret-for-sam-speaker-0000000001"],
    );

    const kilo = await site("kilo", "Kilo Leaders");
    await frontPage(kilo, { ...defaultSettings(), template: "modern" });
    await inviteChair(kilo, "kim@e2e.test", "chair", "Kim Chair", {
      firstName: "Kim",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 012-1000",
      shortBio: "Kim leads a group of owners of growing companies.",
      vistageUrl: "https://www.vistage.com/chairs/kim.chair",
    });
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'events', true)`, [kilo]);

    // Trusted Advisors. lima has not asked to be verified; mike is verified,
    // switched on and published, with three advisors waiting to sign in.
    const lima = await site("lima", "Lima CEO Group");
    await frontPage(lima, { ...defaultSettings(), template: "modern" });
    await inviteChair(lima, "lee@e2e.test", "chair", "Lee Chair", {
      firstName: "Lee",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(555) 013-1000",
      shortBio: "Lee chairs a group of chief executives.",
    });

    const mike = await site("mike", "Mike CEO Group");
    await frontPage(mike, { ...defaultSettings(), template: "modern" });
    const mia = (await pool.query(`insert into users (email, first_name, last_name) values ('mia@e2e.test', 'Mia', 'Chair') returning id`)).rows[0].id as string;
    const miaMember = (await pool.query(`insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id`, [mike, mia])).rows[0].id as string;
    await pool.query(
      `insert into chair_profiles (site_id, member_id, first_name, last_name, title, phone, short_bio, city_state) values ($1, $2, 'Mia', 'Chair', 'Vistage Chair', '(555) 014-1000', 'Mia chairs two groups.', 'Atlanta, Georgia')`,
      [mike, miaMember],
    );
    await pool.query(`insert into chair_pages (site_id, member_id, mode, slug, tagline) values ($1, $2, 'own', 'mia-chair', 'Chair of two groups')`, [mike, miaMember]);
    const mikeGroup = (
      await pool.query(
        `insert into groups (site_id, internal_name, public_name, program_id, description, links_to, sort) values ($1, 'TA 05521', 'Mike Trusted Advisors', 'ta', 'Professional service leaders.', 'advisors', 0) returning id`,
        [mike],
      )
    ).rows[0].id as string;
    await pool.query(`insert into group_chairs (site_id, group_id, member_id) values ($1, $2, $3)`, [mike, mikeGroup, miaMember]);
    await pool.query(
      `insert into group_verifications (group_id, site_id, status, requested_at, verified_at, how_verified) values ($1, $2, 'verified', now(), now(), 'Confirmed with Vistage')`,
      [mikeGroup, mike],
    );
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'trusted_advisors', true)`, [mike]);
    const taPage = {
      headline: "",
      intro: "",
      professions: ["Accounting and tax", "Business law", "Banking and lending", "HR and benefits", "Marketing", "Insurance and risk"],
      sections: { why: true, filter: true, intro: true },
      membersOnly: false,
      introTo: "both",
      brands: { vistage: true, own: true },
      disclaimer: "Trusted Advisors are independent professionals and are responsible for their own services.",
    };
    await pool.query(`insert into advisor_pages (site_id, draft, published, published_at, members_key) values ($1, $2, $2, now(), 'mike-members-key-000000000000000001')`, [mike, JSON.stringify(taPage)]);
    const advisor = async (input: { email: string; slug: string; name: string; profession: string; contactShown: boolean; membersOnly: boolean; sort: number; profile: object }) => {
      const invitation = (
        await pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, 'advisor', $3, $4) returning id`, [
          mike,
          input.email,
          input.name,
          JSON.stringify({ profession: input.profession }),
        ])
      ).rows[0].id as string;
      await pool.query(
        `insert into advisors (site_id, slug, email, invitation_id, profile, contact_shown, members_only, sort) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [mike, input.slug, input.email, invitation, JSON.stringify({ name: input.name, profession: input.profession, ...input.profile }), input.contactShown, input.membersOnly, input.sort],
      );
    };
    await advisor({
      email: "ann@e2e.test",
      slug: "ann-adams",
      name: "Ann Adams",
      profession: "Accounting and tax",
      contactShown: true,
      membersOnly: false,
      sort: 1,
      profile: {
        title: "Partner",
        firm: "Adams CPA",
        line: "Helps owners keep more of what they earn.",
        about: "Ann has advised family-owned companies on tax for twenty years.",
        services: ["Tax planning", "Audits", "Succession planning"],
        referral: { kind: "Family-owned companies", size: "$5M to $50M in revenue", situation: "Planning a sale or a handover" },
        contact: { email: "ann@adamscpa.example", phone: "(404) 555-0110", booking: "https://cal.example/ann-adams", website: "https://adamscpa.example/", linkedin: "https://www.linkedin.com/in/ann-adams-example" },
        resources: [{ id: "annlink01", title: "Year-end tax checklist", type: "article", url: "https://adamscpa.example/checklist" }],
        quote: { text: "Ann found savings our old firm missed for years.", by: "Sam Lee, CEO, Lee Logistics" },
      },
    });
    await advisor({
      email: "ben@e2e.test",
      slug: "ben-brooks",
      name: "Ben Brooks",
      profession: "Business law",
      contactShown: false,
      membersOnly: false,
      sort: 2,
      profile: {
        title: "Founding partner",
        firm: "Brooks Law",
        line: "Contracts and deals for growing companies.",
        referral: { kind: "Companies raising money or buying a business" },
        contact: { email: "ben.secret@brookslaw.example", phone: "(404) 555-0142", booking: "https://cal.example/ben-secret", website: "https://brookslaw.example/", linkedin: "https://www.linkedin.com/in/ben-secret-example" },
      },
    });
    await advisor({
      email: "cal@e2e.test",
      slug: "cal-carter",
      name: "Cal Carter",
      profession: "Insurance and risk",
      contactShown: true,
      membersOnly: true,
      sort: 3,
      profile: { title: "Principal", firm: "Carter Risk", line: "Keeps owners covered.", contact: { email: "cal@carterrisk.example" } },
    });

    // AI landing pages: switched on for november, with no key connected yet.
    const november = await site("november", "November CEO Group");
    await frontPage(november, { ...defaultSettings(), template: "modern" });
    const nina = (await pool.query(`insert into users (email, first_name, last_name) values ('nina@e2e.test', 'Nina', 'Chair') returning id`)).rows[0].id as string;
    const ninaMember = (await pool.query(`insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id`, [november, nina])).rows[0].id as string;
    await pool.query(
      `insert into chair_profiles (site_id, member_id, first_name, last_name, title, phone, short_bio, city_state, linkedin_url, booking_url)
       values ($1, $2, 'Nina', 'Chair', 'Vistage Chair', '(404) 555-0123', 'Nina brings together chief executives from non-competing companies.', 'Alpharetta, GA', 'https://www.linkedin.com/in/nina-chair-example', 'https://calendly.com/nina-chair/15-minute-call')`,
      [november, ninaMember],
    );
    await pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, 'assistant', $3, $4)`, [
      november,
      "nora@e2e.test",
      "Nora Assistant",
      JSON.stringify({ capabilities: ["landing_pages.edit", "leads.work"] }),
    ]);
    await invite(november, "ned@e2e.test", "assistant", "Ned Assistant");
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'ai_landing_pages', true)`, [november]);
    const ceDoc = {
      programId: "ce",
      slug: "ce-november",
      headline: "Join us as a guest at our next Chief Executive group meeting",
      lead: "Spend a day with a confidential group of CEOs.",
      who: "",
      format: "",
      date: day(21),
      startTime: "08:00",
      endTime: "16:00",
      attend: "in_person",
      where: "Alpharetta Conference Center, 100 Main St",
      guestSeats: 6,
      sections: { location: false, about: true, agenda: false, speaker: false, program: true, chair: true },
      agenda: [],
      sendTo: [ninaMember],
      ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
    };
    await pool.query(
      `insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'ce-november', 'published', $2, $2, now())`,
      [november, JSON.stringify(ceDoc)],
    );

    const oscar = await site("oscar", "Oscar CEO Group");
    await frontPage(oscar, { ...defaultSettings(), template: "midnight" });
    await inviteChair(oscar, "oli@e2e.test", "chair", "Oli Chair", {
      firstName: "Oli",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(404) 555-0177",
      shortBio: "Oli chairs a group of chief executives.",
    });
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'ai_landing_pages', true)`, [oscar]);

    const papa = await site("papa", "Papa CEO Group");
    await frontPage(papa, { ...defaultSettings(), template: "modern" });
    await inviteChair(papa, "pam@e2e.test", "chair", "Pam Chair", {
      firstName: "Pam",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(404) 555-0178",
      shortBio: "Pam chairs a group of chief executives.",
    });

    // The View as tests' own site. Its people have already signed in, so People lists them.
    const victor = await site("victor", "Victor CEO Group");
    for (const [email, first, last, role] of [
      ["vera@e2e.test", "Vera", "Chair", "chair"],
      ["vic@e2e.test", "Vic", "Assistant", "assistant"],
    ]) {
      const user = (await pool.query(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`, [email, first, last])).rows[0].id as string;
      await pool.query(`insert into site_members (site_id, user_id, role) values ($1, $2, $3)`, [victor, user, role]);
    }

    // Get started. These chairs are invited as the app invites a chair today: their
    // invitation asks for the guided set-up, which begins the first time they sign in.
    const inviteToSetUp = (siteId: string, email: string, role: string, name: string, profile?: object) =>
      pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, $3, $4, $5)`, [
        siteId,
        email,
        role,
        name,
        JSON.stringify({ onboarding: true, ...(profile ? { profile } : {}) }),
      ]);

    const kappa = await site("kappa", "Kappa CEO Group");
    await inviteToSetUp(kappa, "kira@e2e.test", "chair", "Kira Newchair");

    const lambda = await site("lambda", "Lambda CEO Group");
    await inviteToSetUp(lambda, "lumi@e2e.test", "chair", "Lumi Chair", {
      firstName: "Lumi",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(404) 555-0141",
      shortBio: "Lumi chairs a group of chief executives.",
    });

    const sierra = await site("sierra", "Sierra CEO Group");
    await inviteToSetUp(sierra, "sara@e2e.test", "chair", "Sara Chair");
    await inviteToSetUp(sierra, "seth@e2e.test", "co_chair", "Seth Cochair");

    const tango = await site("tango", "Tango CEO Group");
    await inviteToSetUp(tango, "tara@e2e.test", "chair", "Tara Chair");
    await inviteToSetUp(tango, "theo@e2e.test", "co_chair", "Theo Cochair");

    const uniform = await site("uniform", "Uniform CEO Group");
    await inviteToSetUp(uniform, "uma@e2e.test", "chair", "Uma Chair", {
      firstName: "Uma",
      lastName: "Chair",
      title: "Vistage Chair",
      phone: "(404) 555-0142",
      shortBio: "Uma chairs a group of business owners.",
    });
    // Invited before the guided set-up existed: no mark, so none begins.
    await invite(uniform, "ursa@e2e.test", "co_chair", "Ursa Cochair");
    await pool.query(`insert into invitations (site_id, email, role, name, meta) values ($1, $2, 'assistant', $3, $4)`, [
      uniform,
      "ugo@e2e.test",
      "Ugo Assistant",
      JSON.stringify({ capabilities: ["site.settings", "meetings.edit", "leads.work"] }),
    ]);

    const omega = await site("omega", "Omega CEO Group");
    await inviteToSetUp(omega, "opal@e2e.test", "chair", "Opal Chair");

    // slack.spec.ts's own site, as in the Slack acceptance check: Clarence the chair, Laird his
    // co-chair and Abeera their assistant, and a January 19 meeting page that sends its requests to all three.
    const alpharetta = await site("alpharetta", "Alpharetta CEO Group");
    await frontPage(alpharetta, { ...defaultSettings(), template: "modern" });
    const alpharettaMember = async (email: string, first: string, last: string, role: string) => {
      const user = (await pool.query(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`, [email, first, last])).rows[0].id as string;
      const member = (await pool.query(`insert into site_members (site_id, user_id, role) values ($1, $2, $3) returning id`, [alpharetta, user, role])).rows[0].id as string;
      if (role !== "assistant") {
        await pool.query(`insert into chair_profiles (site_id, member_id, first_name, last_name, title) values ($1, $2, $3, $4, 'Vistage Chair')`, [alpharetta, member, first, last]);
      }
      return member;
    };
    const clarenceChair = await alpharettaMember("clarence@e2e.test", "Clarence", "Chair", "chair");
    const lairdCochair = await alpharettaMember("laird@e2e.test", "Laird", "Cochair", "co_chair");
    const abeeraAssistant = await alpharettaMember("abeera@e2e.test", "Abeera", "Assistant", "assistant");
    const today = new Date().toISOString().slice(0, 10);
    const january19 = `${Number(today.slice(0, 4)) + (today.slice(5) < "01-19" ? 0 : 1)}-01-19`;
    const january = {
      programId: "ce",
      slug: "january-19",
      headline: "Leading through a slow year",
      lead: "Spend a morning with a confidential group of CEOs.",
      who: "",
      format: "",
      date: january19,
      startTime: "08:00",
      endTime: "12:00",
      attend: "in_person",
      where: "Alpharetta Conference Center, 100 Main St",
      guestSeats: 6,
      sections: { location: false, about: true, agenda: false, speaker: false, program: true, chair: true },
      agenda: [],
      sendTo: [clarenceChair, lairdCochair, abeeraAssistant],
      ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
    };
    await pool.query(
      `insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'january-19', 'published', $2, $2, now())`,
      [alpharetta, JSON.stringify(january)],
    );

    // quebec: two co-chairs and a published landing page (landing-world.ts).
    await seedLandingWorld(pool);

    // zulu, yankee, xray, whiskey, the main site and the outreach links that every-page.spec.ts walks.
    await seedEveryPageWorld(pool);
  } finally {
    await pool.end();
  }
}
