import { createCipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { E2E_ENV } from "../../playwright.config";
import { FEATURES, MAIN_SITE_FEATURES } from "../../src/features/access/registry";
import {
  CUSTOM_SECTION_KINDS,
  defaultSettings,
  mainSiteSettings,
  newCustomSection,
  type CustomSectionId,
  type FrontPageSettings,
  type Video,
} from "../../src/features/front-page/settings";
import { startingDoc as eventStartingDoc } from "../../src/features/events/rules";
import { MAIN_SITE_STAGES } from "../../src/features/leads/rules";
import { startingDoc as speakerStartingDoc } from "../../src/features/speakers/rules";

/**
 * The sites every-page.spec.ts walks, made at the start of each run and
 * touched by no other test, so the walk sees the same pages whatever ran
 * before it.
 *
 *   zulu     chair zed, co-chair zia, assistant zack; every feature on, and
 *            something on every screen: a chair page, meeting pages (one
 *            coming up, one past, one draft), a speaker with an access code,
 *            an event with sign-ups and a co-host (cora, who has no site),
 *            the question about zia, who joined after the meeting coming
 *            up and the event were published,
 *            a Trusted Advisors page with one advisor (abe), two published
 *            landing pages (the co-chairs together, with two rows of its
 *            own videos and articles below, and the co-chairs side by
 *            side), and one custom section of each kind and two rows of
 *            member videos on its Modern front page. Slack is connected,
 *            and its last post failed. Two domains beside its starter
 *            address: one shows zia's own page, one waits for its records
 *   yankee   chair yara; the features a new site starts with, and nothing
 *            made yet: the empty states, the screens and pages of the
 *            features that start off, and the Classic front page with its
 *            one row of member videos
 *   xray     chair xena, on the Midnight front page, with one custom
 *            section of each kind and two rows of member videos. Her guided
 *            set-up is open, three steps in: three groups, a meeting page
 *            it drafted, one drafted on Group meeting pages, and a front
 *            page change waiting to be published. Co-chair xia has
 *            finished hers, and has a chair page. Co-chair xan has only
 *            just begun his: no profile and no group yet
 *   whiskey  chair wes, on the Classic front page, with one custom section
 *            of each kind and two rows of member videos. His guided set-up
 *            is open, and Get started is switched off for the site. Slack
 *            is switched on and not connected yet
 *   vega     chair vesna, on a free account: one page of her own, at its
 *            address on the main site, and a short dashboard with "Ask
 *            about upgrading"
 *   main     the platform's own site, as a first publish makes it: the
 *            Classic front page with no chair, only its front page and its
 *            board switched on, Send to a chair off, and two people who
 *            asked there: one new, one the super admin took to Vistage
 *
 * Chair outreach's links are added only while the walk runs (addOutreachLinks).
 */
export const EVERY_PAGE = {
  speakerCode: "zulu-code-1",
  /** Zulu's groups' Vistage numbers: no page a visitor can open may print them, in its text, its source or its tags. */
  privateNumbers: ["08812", "01533"],
  joinToken: "every-page-join-token-000000000000000000001",
  feedbackToken: "every-page-feedback-token-0000000000000001",
  unsubscribeToken: "every-page-unsubscribe-token-00000000000001",
  membersKey: "zulu-members-key-0000000000000000000001",
  advisorsKey: "zulu-advisors-key-000000000000000000001",
  /** Invitation links on xray, one for each state of the page (advisors, so Team & access lists none). */
  inviteOpen: "every-page-invite-open-00000000000000000001",
  inviteExpired: "every-page-invite-expired-000000000000000001",
  inviteUsed: "every-page-invite-used-00000000000000000001",
  /** The feed zulu's landing page reads for itself. Its posts are kept with the site, so nothing is fetched. */
  landingFeed: "https://articles.example.com/feed.xml",
  /** A picture anyone may see, and a speaker's file that only its own route may send. */
  publicFile: "00000000-0000-4000-8000-00000000f001",
  /** Xia's photo on xray, shown round at the top of her chair page. */
  xiaPhoto: "00000000-0000-4000-8000-00000000f003",
  privateFile: "00000000-0000-4000-8000-00000000f002",
} as const;

/**
 * One custom front page section of each kind, exactly as "Add section"
 * makes them, so the walk reads them in all three templates. The text and
 * image one is given a button, as a chair would add.
 */
function customSections() {
  return CUSTOM_SECTION_KINDS.map((kind, index) => {
    const section = newCustomSection(kind, `custom:00000000-0000-4000-8000-0000000000c${index + 1}` as CustomSectionId);
    return section.kind === "text-image" ? { ...section, buttonLabel: "Book a CEO Interview", buttonLink: "/interview" } : section;
  });
}

/** One more video for a Videos list. Every other one has a picture; the rest show "No preview". */
function story(n: number, placement: Video["placement"]): Video {
  return {
    id: `00000000-0000-4000-8000-0000000000e${n}`,
    provider: "youtube",
    videoId: `everyPage0${n}`,
    title: `Member story ${n}: what a peer group changed for one chief executive`,
    channel: "Zulu CEO Group",
    thumbnail: n % 2 === 0 ? "/front-page/video-CtKW6apsGS4.jpg" : "",
    placement,
  };
}

/** Four more Testimonials videos, and three kept for landing pages only. */
const MORE_TESTIMONIALS = [1, 2, 3, 4].map((n) => story(n, "testimonials"));
const LANDING_ONLY = [5, 6, 7].map((n) => story(n, "landing"));

/**
 * A front page with two rows of member videos: seven Testimonials videos,
 * so each visit is dealt six of them, and three more videos that only a
 * landing page shows. The walk reads the two rows in all three templates.
 */
function withTwoRowsOfVideos<T extends FrontPageSettings>(settings: T): T {
  return { ...settings, videos: [...settings.videos, ...MORE_TESTIMONIALS, ...LANDING_ONLY], testimonials: { count: 6 } };
}

// A real one-pixel PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

/** The speaker code's stored form, as src/features/speakers/access.ts writes it. */
function hashCode(code: string): string {
  const salt = randomBytes(16);
  const key = scryptSync(code.normalize("NFKC"), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return ["s1", salt.toString("base64url"), key.toString("base64url")].join("$");
}

const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

export async function seedEveryPageWorld(pool: Pool) {
  const one = async <T = string>(sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0] as T;
  const site = async (slug: string, name: string) => {
    const { id } = await one<{ id: string }>(`insert into sites (slug, name) values ($1, $2) returning id`, [slug, name]);
    await pool.query(`insert into site_email_settings (site_id) values ($1)`, [id]);
    return id;
  };
  const member = async (siteId: string, email: string, first: string, last: string, role: string, profile = true) => {
    const user = await one<{ id: string }>(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`, [email, first, last]);
    const row = await one<{ id: string }>(`insert into site_members (site_id, user_id, role) values ($1, $2, $3) returning id`, [siteId, user.id, role]);
    if (profile) {
      await pool.query(
        `insert into chair_profiles (site_id, member_id, first_name, last_name, title, phone, short_bio, city_state, booking_url)
         values ($1, $2, $3, $4, 'Vistage Chair', '(404) 555-0170', $5, 'Alpharetta, GA', 'https://calendly.com/zed-chair/15-minute-call')`,
        [siteId, row.id, first, last, `${first} chairs a group of chief executives.`],
      );
    }
    return { userId: user.id, memberId: row.id };
  };

  /** A key stored as the app stores it (src/server/crypto.ts), with the walk's own encryption key. */
  const encrypted = (plain: string) => {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", Buffer.from(E2E_ENV.SECRETS_ENCRYPTION_KEY, "base64"), nonce);
    const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
    return ["v1", nonce.toString("base64url"), body.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(".");
  };

  /* ---------------------------------------------------------------- zulu: everything */
  const zulu = await site("zulu", "Zulu CEO Group");
  await pool.query(`update sites set chairs_mode = 'co' where id = $1`, [zulu]);
  for (const feature of ["events", "event_partners", "speaker_prework", "ai_landing_pages", "trusted_advisors", "more_domains", "domain_pages", "site_names"]) {
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, $2, true)`, [zulu, feature]);
  }
  const settings = { ...withTwoRowsOfVideos(defaultSettings()), template: "modern", chairsMode: "co", customSections: customSections() };
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [zulu, JSON.stringify(settings)]);
  const zed = await member(zulu, "zed@e2e.test", "Zed", "Chair", "chair");
  // Slack, connected through Slack's own screen, and the last post Slack refused.
  await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'integration:slack', true)`, [zulu]);
  await pool.query(
    `insert into site_integrations (site_id, integration_key, secret_ciphertext, secret_last4, meta, connected_by_user_id) values ($1, 'slack', $2, 'zU1u', $3, $4)`,
    [zulu, encrypted(["https://hooks.slack.com/services", "TZULU0001", "BZULU0001", "zulusecretzU1u"].join("/")), JSON.stringify({ how: "oauth", team: "Zulu Workspace", channel: "#zulu-guests" }), zed.userId],
  );
  await pool.query(
    `insert into site_slack (site_id, post_kinds, last_post_at, last_post_ok, last_post_error) values ($1, '{guest,lead}', now(), false, 'The channel has been archived in Slack.')`,
    [zulu],
  );
  const zia = await member(zulu, "zia@e2e.test", "Zia", "Cochair", "co_chair");
  await member(zulu, "zack@e2e.test", "Zack", "Assistant", "assistant", false);

  // The chair page, and the groups it lists.
  await pool.query(
    // In its own Classic design on a Modern site, with a picture beside the story (the stored public file below).
    `insert into chair_pages (site_id, member_id, mode, slug, tagline, story, approach, experience, show_quote, quote_text, quote_name, quote_title, quote_company,
                              about_media, about_picture_file_id, about_picture_alt, design, photo_shape)
     values ($1, $2, 'own', 'zed-chair', 'Chair of two groups', 'Zed ran a distribution company for twenty years.',
             'Our group meets every month.

Between meetings, I meet one-to-one with each member.', $3, true, 'Zed made our group what it is.', 'Pat Lee', 'CEO', 'Lee Logistics',
             'picture', null, 'Members of the group at a monthly meeting', 'classic', 'square')`,
    [zulu, zed.memberId, JSON.stringify(["Ran a distribution company", "Vistage Chair since 2015"])],
  );
  await pool.query(`insert into chair_pages (site_id, member_id, mode, slug) values ($1, $2, 'own', 'zia')`, [zulu, zia.memberId]);
  // Two domains beside the starter address: one that shows Zia's page alone, and one still waiting for its records.
  const ziaDomain = await one<{ id: string }>(
    `insert into site_addresses (site_id, position, base_domain, shows, member_id) values ($1, 1, 'zia-cochair.localhost', 'chair_page', $2) returning id`,
    [zulu, zia.memberId],
  );
  // And a name under the main domain, for the group.
  await pool.query(`insert into site_addresses (site_id, position, label) values ($1, 4, 'zulu-ridge')`, [zulu]);
  const waiting = await one<{ id: string }>(`insert into site_addresses (site_id, position, base_domain) values ($1, 2, 'zulu-group.test') returning id`, [zulu]);
  await pool.query(`insert into site_domains (site_id, site_address_id, hostname, status, activated_at) values ($1, $2, 'zia-cochair.localhost', 'active', now())`, [zulu, ziaDomain.id]);
  for (const [hostname, name] of [["www.zulu-group.test", "www"], ["zulu-group.test", "@"]]) {
    await pool.query(`insert into site_domains (site_id, site_address_id, hostname, records) values ($1, $2, $3, $4)`, [
      zulu,
      waiting.id,
      hostname,
      JSON.stringify([{ type: "CNAME", name, value: "customers.localhost", status: "waiting", stage: "pending_dns" }]),
    ]);
  }
  // Zulu's groups: the Chief Executive group led by both chairs, the Trusted Advisor group by Zed alone.
  // Each has a Vistage number that must never reach a visitor (`EVERY_PAGE.privateNumbers`).
  const zuluCe = await one<{ id: string }>(
    `insert into groups (site_id, internal_name, public_name, program_id, description, links_to, sort) values
       ($1, 'CE 08812', 'Zulu Chief Executives', 'ce', 'Chief executives of companies over $5M.', 'meeting', 0) returning id`,
    [zulu],
  );
  const zuluTa = await one<{ id: string }>(
    `insert into groups (site_id, internal_name, public_name, program_id, description, links_to, sort) values
       ($1, 'TA 01533', 'Zulu Trusted Advisors', 'ta', 'Professional service leaders.', 'advisors', 1) returning id`,
    [zulu],
  );
  await pool.query(`insert into group_chairs (site_id, group_id, member_id, sort) values ($1, $2, $3, 0), ($1, $2, $4, 0), ($1, $5, $3, 1)`, [
    zulu,
    zuluCe.id,
    zed.memberId,
    zia.memberId,
    zuluTa.id,
  ]);

  // Meeting pages: one coming up, one that has taken place, one never published.
  const meeting = (slug: string, date: string) => ({
    programId: "ce",
    slug,
    headline: "Join us as a guest at our next Chief Executive group meeting",
    lead: "Spend a morning with a confidential group of chief executives.",
    who: "",
    format: "",
    date,
    startTime: "08:00",
    endTime: "12:00",
    attend: "in_person",
    where: "Alpharetta Conference Center, 100 Main St",
    guestSeats: 6,
    sections: { location: true, about: true, agenda: true, speaker: true, program: true, chair: true },
    agenda: [{ time: "08:00", text: "Welcome" }],
    sendTo: [zed.memberId],
    ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
  });
  const coming = await one<{ id: string }>(
    `insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'zulu-coming', 'published', $2, $2, now()) returning id`,
    [zulu, JSON.stringify(meeting("zulu-coming", day(21)))],
  );
  await pool.query(`insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'zulu-past', 'published', $2, $2, now())`, [
    zulu,
    JSON.stringify(meeting("zulu-past", day(-14))),
  ]);
  await pool.query(`insert into meeting_pages (site_id, program_id, slug, status, draft) values ($1, 'ce', 'zulu-draft', 'draft', $2)`, [
    zulu,
    JSON.stringify(meeting("zulu-draft", day(35))),
  ]);
  // A Trusted Advisor meeting: its own guest form, with a firm, a profession and the industries served.
  const advisorsDay = {
    ...meeting("zulu-advisors", day(28)),
    programId: "ta",
    headline: "Join us as a guest at our next Trusted Advisor group meeting",
    ask: { phone: true, company: true, title: true, employees: false, revenue: false, profession: true, industries: true, idealClient: true, referredBy: true, message: true },
  };
  const advisorsMeeting = await one<{ id: string }>(
    `insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ta', 'zulu-advisors', 'published', $2, $2, now()) returning id`,
    [zulu, JSON.stringify(advisorsDay)],
  );

  // A speaker, published, attached to the meeting coming up, with access on.
  const talk = { id: "zulutalk01", title: "Pricing with confidence", summary: "How to raise prices without losing customers.", about: "", takeaways: ["Know your value"], bestFor: "" };
  const speakerDoc = { ...speakerStartingDoc("Sky Speaker", [zed.memberId]), slug: "sky-speaker", role: "Founder, Sky Co", talks: [talk] };
  const speaker = await one<{ id: string }>(
    `insert into speakers (site_id, slug, status, draft, published, published_at, members_key, access_on, access_code_hash, access_code_set_at, access_secret)
     values ($1, 'sky-speaker', 'published', $2, $2, now(), $3, true, $4, now(), $5) returning id`,
    [zulu, JSON.stringify(speakerDoc), EVERY_PAGE.membersKey, hashCode(EVERY_PAGE.speakerCode), randomBytes(24).toString("base64url")],
  );
  await pool.query(`insert into speaker_attachments (site_id, speaker_id, kind, meeting_page_id, talk_id) values ($1, $2, 'meeting', $3, 'zulutalk01')`, [zulu, speaker.id, coming.id]);

  // An event, published, with sign-ups and a co-host from outside the site.
  const eventDoc = {
    ...eventStartingDoc([zed.memberId]),
    slug: "zulu-summit",
    name: "Zulu Leadership Summit",
    description: "A day for chief executives and their leadership teams.",
    startDate: day(30),
    endDate: day(30),
    startTime: "09:00",
    endTime: "16:00",
    where: "Alpharetta Conference Center, 100 Main St",
    signup: { mode: "instant", limitSeats: true, seats: 40, waitlist: true },
  };
  const event = await one<{ id: string }>(
    `insert into events (site_id, slug, status, draft, published, published_at) values ($1, 'zulu-summit', 'published', $2, $2, now()) returning id`,
    [zulu, JSON.stringify(eventDoc)],
  );
  await pool.query(
    `insert into event_signups (site_id, event_id, name, email, phone, company, title, attendee_type, status, consent_at) values
       ($1, $2, 'Sam Signup', 'sam@example.com', '(404) 555-0181', 'Signup Co', 'CEO', 'guest', 'confirmed', now()),
       ($1, $2, 'Wren Waiting', 'wren@example.com', '(404) 555-0182', 'Waiting Co', 'President', 'guest', 'requested', now())`,
    [zulu, event.id],
  );
  // Zia took the co-chair role after the meeting coming up and the summit were published, and neither sends
  // Zia its requests: Group meeting pages and Events each ask whether to.
  await pool.query(`update site_members set role_since = clock_timestamp() where id = $1`, [zia.memberId]);

  const cora = await one<{ id: string }>(`insert into users (email, first_name, last_name) values ('cora@e2e.test', 'Cora', 'Cohost') returning id`);
  await pool.query(
    `insert into event_hosts (site_id, event_id, email, user_id, name, status, invited_by_user_id, accepted_at) values ($1, $2, 'cora@e2e.test', $3, 'Cora Cohost', 'accepted', $4, now())`,
    [zulu, event.id, cora.id, zed.userId],
  );

  // Guests & leads: the stages every board starts with, and two people on it.
  const stages: string[] = [];
  for (const [index, name] of ["New request", "Initial call", "Information exchange", "Invited to a meeting", "Selection interview", "Signed member", "Holding pattern", "Not a fit"].entries()) {
    stages.push((await one<{ id: string }>(`insert into lead_stages (site_id, name, sort, is_not_a_fit) values ($1, $2, $3, $4) returning id`, [zulu, name, index, name === "Not a fit"])).id);
  }
  await pool.query(
    `insert into leads (site_id, kind, stage_id, name, email, phone, company, title, employees, revenue, source, source_label, program_id, meeting_page_id, consent_at) values
       ($1, 'guest', $2, 'Gina Guest', 'gina@example.com', '(404) 555-0183', 'Guest Co', 'CEO', '11 to 50', '$5M to $20M', 'meeting', 'Group meeting page · Chief Executive', 'ce', $4, now()),
       ($1, 'lead', $3, 'Lou Lead', 'lou.lead@example.com', '(404) 555-0184', 'Lead Co', 'President', '51 to 200', 'Over $20M', 'front', 'Front page', null, null, now())`,
    [zulu, stages[0], stages[1], coming.id],
  );
  await pool.query(
    `insert into leads (site_id, kind, stage_id, name, email, phone, company, title, profession, industries, ideal_client, referred_by, details, source, source_label, program_id, meeting_page_id, consent_at) values
       ($1, 'guest', $2, 'Tara Advisor', 'tara@example.com', '(404) 555-0185', 'Ledger and Co', 'Managing partner', 'Accounting and tax', '["Manufacturing","Construction","Healthcare","Real estate"]',
        'Family-owned manufacturers', 'Sam Member', '{"firm":true}', 'meeting', 'Group meeting page · Trusted Advisor', 'ta', $3, now())`,
    [zulu, stages[0], advisorsMeeting.id],
  );

  // Two people who did not come from Zulu's own pages, as the home site's board holds them: one who asked on
  // the platform's own site, and a copy of a request sent from a free chair's page.
  await pool.query(
    `insert into leads (site_id, kind, stage_id, name, email, company, city, state, source, source_label, came_through, via_chair, consent_at) values
       ($1, 'lead', $2, 'Gail General', 'gail@example.com', 'General Co', 'Atlanta', 'GA', 'front', 'Front page · main.localhost', 'general', null, now()),
       ($1, 'lead', $2, 'Otis Other', 'otis@example.com', 'Other Co', 'Savannah', 'GA', 'chair', 'Chair page · Vesna Free', 'other_chair', 'Vesna Free', now())`,
    [zulu, stages[0]],
  );

  // Trusted Advisors: verified, on, published, with one advisor invited.
  await pool.query(
    `insert into group_verifications (group_id, site_id, status, requested_at, verified_at, how_verified) values ($1, $2, 'verified', now(), now(), 'Confirmed with Vistage')`,
    [zuluTa.id, zulu],
  );
  const taPage = {
    headline: "",
    intro: "",
    professions: ["Accounting and tax", "Business law"],
    sections: { why: true, filter: true, intro: true },
    membersOnly: false,
    introTo: "both",
    brands: { vistage: true, own: true },
    disclaimer: "Trusted Advisors are independent professionals and are responsible for their own services.",
  };
  await pool.query(`insert into advisor_pages (site_id, group_id, draft, published, published_at, members_key) values ($1, $4, $2, $2, now(), $3)`, [
    zulu,
    JSON.stringify(taPage),
    EVERY_PAGE.advisorsKey,
    zuluTa.id,
  ]);
  const invitation = await one<{ id: string }>(`insert into invitations (site_id, email, role, name, meta) values ($1, 'abe@e2e.test', 'advisor', 'Abe Abbott', $2) returning id`, [
    zulu,
    JSON.stringify({ profession: "Accounting and tax" }),
  ]);
  const abeProfile = {
    name: "Abe Abbott",
    profession: "Accounting and tax",
    title: "Partner",
    firm: "Abbott CPA",
    line: "Helps owners keep more of what they earn.",
    about: "Abe has advised family-owned companies for fifteen years.",
    services: ["Tax planning", "Audits"],
    contact: { email: "abe@abbottcpa.example", phone: "(404) 555-0190", website: "https://abbottcpa.example/" },
  };
  await pool.query(
    `insert into advisors (site_id, slug, email, invitation_id, profile, contact_shown, members_only, sort) values ($1, 'abe-abbott', 'abe@e2e.test', $2, $3, true, false, 1)`,
    [zulu, invitation.id, JSON.stringify(abeProfile)],
  );

  // A landing page, published, with meeting wording written for the meeting coming up and its speaker,
  // the two co-chairs together, and articles from a feed of its own.
  const landing = {
    slug: "manufacturing-north-atlanta",
    industry: "Manufacturing",
    programId: "ce",
    area: "North Atlanta",
    revenue: "$5M to $20M",
    employees: "51 to 200",
    angle: "Growth without losing the family culture",
    provider: "anthropic",
    meeting: { mode: "next", meetingId: "" },
    sections: { meeting: true, challenges: true, chair: true, videos: true, faq: true },
    // Its own videos, two rows of them: seven chosen, so each visit is dealt six.
    memberVideos: { count: 6, ids: [...LANDING_ONLY, ...MORE_TESTIMONIALS].map((video) => video.id) },
    noteFor: { meetingId: coming.id, speaker: "sky speaker | pricing with confidence" },
    chairs: { order: [], hidden: [], look: "together" },
    articles: { on: true, source: "own", url: EVERY_PAGE.landingFeed },
    answers: [{ question: "What kinds of companies are already in the group?", answer: "Makers of industrial parts and packaging." }],
    copy: {
      meetingNote: "Sky Speaker leads a session on pricing, and the group then works on the issues members bring. It is a working day with peers who run companies like yours.",
      audience: "manufacturing CEOs",
      areaName: "North Atlanta",
      headline: "A peer group for manufacturing CEOs in North Atlanta",
      intro: "Running a manufacturing company is lonely work. Meet other chief executives who face the same questions every month.",
      challenges: [
        { title: "Finding people", text: "Skilled workers are hard to find and harder to keep in a tight market." },
        { title: "Rising costs", text: "Materials and energy cost more every quarter, and customers push back on price." },
        { title: "Planning ahead", text: "Long lead times make every decision about capacity a bet on the future." },
      ],
      faqs: [
        { question: "Who is in the group?", answer: "Chief executives of companies that do not compete with each other." },
        { question: "How often does it meet?", answer: "Once a month for a full day, with a one-to-one session in between." },
        { question: "What does it cost?", answer: "Ask the chair on a short call; it depends on the group." },
      ],
      towns: ["Alpharetta", "Roswell", "Marietta"],
      areaIntro: "Members run companies across the northern suburbs of Atlanta.",
      seoTitle: "Manufacturing CEO peer group in North Atlanta",
      seoDescription: "A confidential peer group for manufacturing chief executives in North Atlanta.",
    },
  };
  await pool.query(
    `insert into landing_pages (site_id, slug, status, draft, published, published_at) values ($1, 'manufacturing-north-atlanta', 'published', $2, $2, now())`,
    [zulu, JSON.stringify(landing)],
  );
  // What the page's feed last said, kept as the app keeps it and good for the whole run, so the walk asks no feed.
  const posts = [
    { title: "Three numbers every CEO should watch", link: "https://articles.example.com/three-numbers", excerpt: "Most dashboards show too much. These three tell you whether the business is getting stronger.", image: null, date: day(-9) },
    { title: "What a peer group hears that your team will not say", link: "https://articles.example.com/peer-group", excerpt: "The people who report to you have a stake in your decisions. A room of peers does not.", image: null, date: day(-24) },
    { title: "Pricing with confidence when costs keep moving", link: "https://articles.example.com/pricing", excerpt: "Raising prices is a decision most owners put off for too long.", image: null, date: day(-38) },
  ];
  await pool.query(`insert into site_feed_cache (site_id, url, title, items, status, fetched_at) values ($1, $2, 'Zulu Articles', $3, 'ok', now() + interval '1 day')`, [
    zulu,
    EVERY_PAGE.landingFeed,
    JSON.stringify(posts),
  ]);
  // A second landing page: the co-chairs side by side, the co-chair first, and no articles.
  const side = {
    ...landing,
    slug: "construction-north-atlanta",
    industry: "Construction",
    chairs: { order: [zia.memberId, zed.memberId], hidden: [], look: "side" },
    articles: { on: false, source: "front", url: "" },
    // Its own design: Classic on a Modern site.
    design: "classic",
    copy: { ...landing.copy, audience: "construction CEOs", headline: "A peer group for construction CEOs in North Atlanta", seoTitle: "Construction CEO peer group in North Atlanta" },
  };
  await pool.query(
    `insert into landing_pages (site_id, slug, status, draft, published, published_at) values ($1, 'construction-north-atlanta', 'published', $2, $2, now())`,
    [zulu, JSON.stringify(side)],
  );

  // Two stored files, kept where the app's local storage keeps them.
  for (const [id, visibility, purpose, name, type, body] of [
    [EVERY_PAGE.publicFile, "public", "profile_photo", "zed.png", "image/png", PNG],
    [EVERY_PAGE.privateFile, "private", "resource", "notes.pdf", "application/pdf", Buffer.from("%PDF-1.7\n%private notes\n")],
  ] as const) {
    const key = `${zulu}/${purpose}/${id}/${name}`;
    const file = path.resolve(E2E_ENV.STORAGE_LOCAL_DIR, key);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, body);
    await pool.query(
      `insert into files (id, site_id, storage_key, filename, content_type, size_bytes, visibility, purpose) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, zulu, key, name, type, body.length, visibility, purpose],
    );
  }
  // The public picture is also the one beside Zed's story on his chair page.
  await pool.query(`update chair_pages set about_picture_file_id = $1 where slug = 'zed-chair'`, [EVERY_PAGE.publicFile]);

  /* ---------------------------------------------------------------- yankee: empty and off */
  const yankee = await site("yankee", "Yankee CEO Group");
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [yankee, JSON.stringify(defaultSettings())]);
  await member(yankee, "yara@e2e.test", "Yara", "Chair", "chair");

  /* ---------------------------------------------------------------- xray: the Midnight template */
  const xray = await site("xray", "Xray CEO Group");
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [
    xray,
    JSON.stringify({ ...withTwoRowsOfVideos(defaultSettings()), template: "midnight", customSections: customSections() }),
  ]);
  const xena = await member(xray, "xena@e2e.test", "Xena", "Chair", "chair");
  await seedSetUp(pool, xray, xena.memberId);
  // A co-chair who has finished: the screen then says so, and lists what is live.
  const xia = await member(xray, "xia@e2e.test", "Xia", "Cochair", "co_chair");
  // On the Midnight site, with a round photo, and her video beside her story instead of in its own section.
  await pool.query(
    `insert into chair_pages (site_id, member_id, mode, slug, story, approach, show_video, video, about_media, photo_shape)
     values ($1, $2, 'own', 'xia-cochair', 'Xia led a family business for ten years.', 'We meet once a month.', true, $3, 'video', 'round')`,
    [xray, xia.memberId, JSON.stringify({ provider: "youtube", videoId: "xiaVIDEO001", title: "Meet Xia", channel: "Xray CEO Group", thumbnail: "" })],
  );
  {
    const key = `${xray}/profile_photo/${EVERY_PAGE.xiaPhoto}/xia.png`;
    const file = path.resolve(E2E_ENV.STORAGE_LOCAL_DIR, key);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, PNG);
    await pool.query(
      `insert into files (id, site_id, storage_key, filename, content_type, size_bytes, visibility, purpose) values ($1, $2, $3, 'xia.png', 'image/png', $4, 'public', 'profile_photo')`,
      [EVERY_PAGE.xiaPhoto, xray, key, PNG.length],
    );
    await pool.query(`update chair_profiles set photo_file_id = $1 where member_id = $2`, [EVERY_PAGE.xiaPhoto, xia.memberId]);
  }
  await pool.query(
    `insert into chair_onboarding (site_id, member_id, status, completed_steps, completed_at) values ($1, $2, 'completed', '{about,groups,logistics,website,review}', now())`,
    [xray, xia.memberId],
  );
  // A co-chair who has only just begun: nothing on his profile yet, and no group.
  const xan = await member(xray, "xan@e2e.test", "Xan", "Cochair", "co_chair", false);
  await pool.query(`insert into chair_onboarding (site_id, member_id) values ($1, $2)`, [xray, xan.memberId]);
  const xrayInvite = (email: string, token: string, status: "pending" | "accepted", expiresInDays: number) =>
    pool.query(`insert into invitations (site_id, email, role, status, token_hash, expires_at) values ($1, $2, 'advisor', $3, $4, $5)`, [
      xray,
      email,
      status,
      hashToken(token),
      new Date(Date.now() + expiresInDays * 86_400_000),
    ]);
  await xrayInvite("xavi@e2e.test", EVERY_PAGE.inviteOpen, "pending", 30);
  await xrayInvite("xola@e2e.test", EVERY_PAGE.inviteExpired, "pending", -1);
  await xrayInvite("xeno@e2e.test", EVERY_PAGE.inviteUsed, "accepted", 30);

  /* ---------------------------------------------------------------- whiskey: Classic, with custom sections */
  const whiskey = await site("whiskey", "Whiskey CEO Group");
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [
    whiskey,
    JSON.stringify({ ...withTwoRowsOfVideos(defaultSettings()), customSections: customSections() }),
  ]);
  const wes = await member(whiskey, "wes@e2e.test", "Wes", "Chair", "chair");
  // A set-up left open on a site whose switch is then turned off: the screen is "not found".
  await pool.query(`insert into chair_onboarding (site_id, member_id) values ($1, $2)`, [whiskey, wes.memberId]);
  await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'onboarding', false)`, [whiskey]);
  await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'integration:slack', true)`, [whiskey]);

  /* ---------------------------------------------------------------- vega: a free account */
  const vega = await site("vega", "Vega CEO Group");
  await pool.query(`update sites set account_level = 'free' where id = $1`, [vega]);
  const vesna = await member(vega, "vesna@e2e.test", "Vesna", "Free", "chair");
  await pool.query(`insert into chair_pages (site_id, member_id, mode, slug, story) values ($1, $2, 'own', 'vesna-free', 'Vesna has chaired a group for ten years.')`, [vega, vesna.memberId]);
  // Where her group meets, and the address on the main domain that it gives her page.
  const vegaGroup = await one<{ id: string }>(`insert into groups (site_id, city, state, program_id) values ($1, 'Savannah', 'GA', 'ce') returning id`, [vega]);
  await pool.query(`insert into group_chairs (site_id, group_id, member_id) values ($1, $2, $3)`, [vega, vegaGroup.id, vesna.memberId]);
  await pool.query(`insert into free_page_addresses (site_id, member_id, path) values ($1, $2, 'ga/savannah/chief-executive/vesna-free')`, [vega, vesna.memberId]);
  // An area page the super admin published, with a free chair and a chair with a site of their own on it.
  const savannah = await one<{ id: string }>(
    `insert into area_pages (path, title, intro, published) values ('ga/savannah', 'CEO peer groups in Savannah, Georgia', 'Meet the chairs who lead peer groups in Savannah.', true) returning id`,
  );
  await pool.query(`insert into area_page_chairs (area_page_id, chair_site_id, member_id, sort) values ($1, $2, $3, 0), ($1, $4, $5, 1)`, [savannah.id, vega, vesna.memberId, zulu, zed.memberId]);
  await pool.query(`insert into area_pages (path, title) values ('ga/savannah/chief-executive', 'Chief executive groups in Savannah, Georgia')`);

  /* ---------------------------------------------------------------- main: the platform's own site */
  const main = (await one<{ id: string }>(`insert into sites (slug, name, kind) values ('main', 'CEO Advisory Group', 'main') returning id`)).id;
  await pool.query(`insert into site_email_settings (site_id) values ($1)`, [main]);
  for (const feature of FEATURES.filter((candidate) => candidate.startsWith !== "always_on" && !MAIN_SITE_FEATURES.includes(candidate.key))) {
    await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, $2, false)`, [main, feature.key]);
  }
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [main, JSON.stringify(mainSiteSettings())]);
  const mainStages: string[] = [];
  for (const [index, name] of MAIN_SITE_STAGES.entries()) {
    mainStages.push((await one<{ id: string }>(`insert into lead_stages (site_id, name, sort, is_not_a_fit) values ($1, $2, $3, $4) returning id`, [main, name, index, name === "Not a fit"])).id);
  }
  await pool.query(
    `insert into leads (site_id, kind, stage_id, name, email, phone, company, title, city, state, employees, revenue, message, source, source_label, consent_at) values
       ($1, 'lead', $2, 'Wanda Waiting', 'wanda@example.com', '(404) 555-0191', 'Waiting Works', 'CEO', 'Atlanta', 'GA', '11 to 50', '$5M to $20M', 'I would like to hear how a group works.', 'front', 'Front page', now()),
       ($1, 'lead', $3, 'Vera Vistage', 'vera@example.com', '(503) 555-0192', 'Vera & Sons', 'President', 'Portland', 'OR', '51 to 200', 'Over $20M', null, 'front', 'Front page', now())`,
    [main, mainStages[0], mainStages[MAIN_SITE_STAGES.indexOf("Submitted to Vistage")]],
  );

  /* ---------------------------------------------------------------- zulu again: a list of landing pages */
  // Two more, so "Your landing pages" has something to find, show and arrange: a draft, and a page for another group type.
  const another = (slug: string, industry: string, programId: string, area: string, audience: string) => ({
    ...landing,
    slug,
    industry,
    programId,
    area,
    copy: { ...landing.copy, audience, areaName: area, headline: `A peer group for ${audience} in ${area}` },
  });
  // The draft's meeting wording was written before the meeting had its speaker, so its row says "Meeting wording needs a refresh".
  await pool.query(`insert into landing_pages (site_id, slug, status, draft) values ($1, 'healthcare-alpharetta', 'draft', $2)`, [
    zulu,
    JSON.stringify({ ...another("healthcare-alpharetta", "Healthcare", "ce", "Alpharetta", "healthcare CEOs"), noteFor: { meetingId: coming.id, speaker: "" } }),
  ]);
  await pool.query(
    `insert into landing_pages (site_id, slug, status, draft, published, published_at, visits, interview_clicks) values ($1, 'home-services-gwinnett', 'published', $2, $2, now(), 88, 6)`,
    [zulu, JSON.stringify(another("home-services-gwinnett", "Home services", "sb", "Gwinnett County", "home services owners"))],
  );
}

/**
 * A guided set-up left open three steps in, as Get started itself would
 * have stored it: the chair's groups, how they usually meet, the meeting
 * page drafted for the first group's next date, a page of another group's
 * type drafted on Group meeting pages, and a front page change that
 * visitors cannot see yet. Every state of each step is on screen at once.
 */
async function seedSetUp(pool: Pool, siteId: string, memberId: string) {
  const one = async <T = string>(sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0] as T;
  const group = async (name: string, programId: string | null, customType: string | null, sort: number) => {
    const made = await one<{ id: string }>(
      `insert into groups (site_id, internal_name, program_id, custom_type, description, links_to, sort) values ($1, $2, $3, $4, $5, 'meeting', $6) returning id`,
      [siteId, name, programId, customType, "Leaders of growing companies. Second Tuesday of each month.", sort],
    );
    await pool.query(`insert into group_chairs (site_id, group_id, member_id, sort) values ($1, $2, $3, $4)`, [siteId, made.id, memberId, sort]);
    return made;
  };
  // None of them is a Chief Executive group, the type a chair with no group is first offered:
  // a co-chair who has just begun is then asked for a first meeting of his own.
  const smallBusiness = await group("Xray Small Business", "sb", null, 0);
  await group("Xray Key Executives", "ke", null, 1);
  await group("Xray Peer Circle", null, "Peer circle", 2);

  const page = (programId: string, slug: string, headline: string, date: string) =>
    one<{ id: string }>(`insert into meeting_pages (site_id, program_id, slug, status, draft) values ($1, $2, $3, 'draft', $4) returning id`, [
      siteId,
      programId,
      slug,
      JSON.stringify({
        programId,
        slug,
        headline,
        lead: "Spend a morning with a confidential group of leaders.",
        who: "",
        format: "",
        date,
        startTime: "08:00",
        endTime: "12:00",
        attend: "in_person",
        where: "The Commerce Club, 34 Broad St NW, Atlanta, GA",
        guestSeats: null,
        sections: { location: false, about: true, agenda: true, speaker: true, program: true, chair: true },
        agenda: [{ time: "", text: "Welcome" }],
        sendTo: [memberId],
        ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
      }),
    ]);
  const next = day(28);
  const made = await page("sb", `small-business-${next}`, "Join us as a guest at our next Small Business group meeting", next);
  // Made on Group meeting pages: the set-up leaves it to that screen.
  await page("ke", "xray-key-executives", "Join us as a guest at our next Key Executive group meeting", day(42));

  await pool.query(`insert into chair_onboarding (site_id, member_id, completed_steps, answers) values ($1, $2, '{about,groups,logistics}', $3)`, [
    siteId,
    memberId,
    JSON.stringify({
      usual: {
        cadence: "monthly",
        ordinal: "second",
        weekday: "tuesday",
        note: "",
        startTime: "08:00",
        endTime: "12:00",
        venueName: "The Commerce Club",
        venueAddress: "34 Broad St NW, Atlanta, GA",
      },
      meetings: { [smallBusiness.id]: { pageId: made.id, date: next } },
    }),
  ]);
  await pool.query(`update site_front_pages set draft = jsonb_set(draft, '{footer,businessLine}', '"an Xray Advisory, LLC Brand"') where site_id = $1`, [siteId]);
}

/**
 * olga@chairs.test on Chair outreach, with a join, a feedback and an
 * unsubscribe link whose raw tokens are in EVERY_PAGE. Added before the
 * walk and taken away after it, so the outreach tests' counts never see her.
 */
export async function addOutreachLinks(pool: Pool) {
  const olga = (await pool.query(`insert into outreach_chairs (name, email, city, state) values ('Olga Outreach', 'olga@chairs.test', 'Macon', 'GA') returning id`)).rows[0] as { id: string };
  const expires = new Date(Date.now() + 30 * 86_400_000);
  for (const [purpose, token] of [
    ["join", EVERY_PAGE.joinToken],
    ["feedback", EVERY_PAGE.feedbackToken],
    ["unsubscribe", EVERY_PAGE.unsubscribeToken],
  ]) {
    await pool.query(`insert into outreach_tokens (chair_id, purpose, token_hash, expires_at) values ($1, $2, $3, $4)`, [olga.id, purpose, hashToken(token), expires]);
  }
}

export async function removeOutreachLinks(pool: Pool) {
  await pool.query(`delete from outreach_tokens where chair_id in (select id from outreach_chairs where email = 'olga@chairs.test')`);
  await pool.query(`delete from outreach_chairs where email = 'olga@chairs.test'`);
}

/**
 * What chairs can pay for, for the walk alone: two plans, one add-on with
 * a price of its own, and a subscription that zulu pays. Made before the
 * walk and taken away after it, so no other file sees a plan on offer.
 */
export async function addBilling(pool: Pool) {
  await removeBilling(pool);
  const addOn = async (name: string) => ((await pool.query(`select id from add_ons where name = $1`, [name])).rows[0] as { id: string }).id;
  const plan = async (name: string, price: string, amount: number, sort: number) =>
    ((await pool.query(`insert into plans (name, note, stripe_price_id, amount, currency, every, sort) values ($1, 'For the walk.', $2, $3, 'usd', 'month', $4) returning id`, [name, price, amount, sort])).rows[0] as { id: string }).id;
  await plan("Growth Track", "price_walkGrowth", 79500, 0);
  const authority = await plan("Authority Track", "price_walkAuthority", 149700, 1);
  await pool.query(`insert into plan_add_ons (plan_id, add_on_id) values ($1, $2)`, [authority, await addOn("Insta Newsletter")]);
  await pool.query(`insert into add_on_prices (add_on_id, stripe_price_id, amount, currency, every) values ($1, 'price_walkLeads', 19700, 'usd', 'month')`, [await addOn("Premium Leads")]);
  await pool.query(
    `insert into site_subscriptions (stripe_subscription_id, owner_site_id, stripe_customer_id, status, price_ids, period_end)
     select 'sub_walk_zulu', id, 'cus_walk_zulu', 'active', '["price_walkAuthority"]'::jsonb, now() + interval '20 days' from sites where slug = 'zulu'`,
  );
}

export async function removeBilling(pool: Pool) {
  await pool.query(`truncate table payment_events, site_add_on_choices, site_subscriptions, add_on_prices, plan_add_ons, plans`);
}
