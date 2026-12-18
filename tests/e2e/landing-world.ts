import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Pool } from "pg";
import { E2E_ENV } from "../../playwright.config";
import { defaultSettings } from "../../src/features/front-page/settings";

/**
 * quebec: the site the landing page tests change when they need two
 * chairs. Chair quinn (a photo, and a chair page on the site) and
 * co-chair quade (no photo, and his page on vistage.com), both already
 * signed up, shown together on a Modern front page that reads one feed.
 * AI landing pages is switched on, and one landing page is published:
 * the two chairs together, no meeting, no articles yet.
 */

export const QUEBEC = {
  /** The feed quebec's front page reads. Its posts are kept with the site, so nothing is fetched. */
  frontFeed: "https://news.quebec.example.com/feed.xml",
  photoFile: "00000000-0000-4000-8000-00000000f101",
} as const;

// A real one-pixel PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export async function seedLandingWorld(pool: Pool) {
  const one = async <T = string>(sql: string, values: unknown[] = []) => (await pool.query(sql, values)).rows[0] as T;
  const { id: quebec } = await one<{ id: string }>(`insert into sites (slug, name, chairs_mode) values ('quebec', 'Quebec CEO Group', 'co') returning id`);
  await pool.query(`insert into site_email_settings (site_id) values ($1)`, [quebec]);
  await pool.query(`insert into ta_verifications (site_id) values ($1)`, [quebec]);
  await pool.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'ai_landing_pages', true)`, [quebec]);

  const settings = {
    ...defaultSettings(),
    template: "modern",
    chairsMode: "co",
    feeds: [{ id: "00000000-0000-4000-8000-00000000fe01", url: QUEBEC.frontFeed, title: "Quebec News" }],
  };
  await pool.query(`insert into site_front_pages (site_id, draft, published, published_at) values ($1, $2, $2, now())`, [quebec, JSON.stringify(settings)]);
  // What the front page's feed last said: four posts, so a landing page shows the three latest.
  const posts = [
    ["Hiring when nobody is looking", -40],
    ["Three numbers every CEO should watch", -5],
    ["What a peer group hears first", -12],
    ["Pricing when costs keep moving", -20],
  ].map(([title, offset]) => ({
    title,
    link: `https://news.quebec.example.com/${String(title).toLowerCase().replace(/[^a-z]+/g, "-")}`,
    excerpt: `About: ${title}.`,
    image: null,
    date: day(Number(offset)),
  }));
  await pool.query(`insert into site_feed_cache (site_id, url, title, items, status, fetched_at) values ($1, $2, 'Quebec News', $3, 'ok', now() + interval '1 day')`, [
    quebec,
    QUEBEC.frontFeed,
    JSON.stringify(posts),
  ]);

  const member = async (email: string, first: string, last: string, role: string) => {
    const user = await one<{ id: string }>(`insert into users (email, first_name, last_name) values ($1, $2, $3) returning id`, [email, first, last]);
    return (await one<{ id: string }>(`insert into site_members (site_id, user_id, role) values ($1, $2, $3) returning id`, [quebec, user.id, role])).id;
  };
  const quinn = await member("quinn@e2e.test", "Quinn", "Chair", "chair");
  const quade = await member("quade@e2e.test", "Quade", "Cochair", "co_chair");

  // Quinn's photo, kept where the app's local storage keeps files.
  const key = `${quebec}/profile_photo/${QUEBEC.photoFile}/quinn.png`;
  const file = path.resolve(E2E_ENV.STORAGE_LOCAL_DIR, key);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, PNG);
  await pool.query(
    `insert into files (id, site_id, storage_key, filename, content_type, size_bytes, visibility, purpose) values ($1, $2, $3, 'quinn.png', 'image/png', $4, 'public', 'profile_photo')`,
    [QUEBEC.photoFile, quebec, key, PNG.length],
  );
  await pool.query(
    `insert into chair_profiles (site_id, member_id, photo_file_id, first_name, last_name, title, phone, short_bio, city_state, linkedin_url, booking_url)
     values ($1, $2, $3, 'Quinn', 'Chair', 'Vistage Chair', '(404) 555-0191', 'Quinn has chaired peer groups of chief executives for a decade.', 'Alpharetta, GA', 'https://www.linkedin.com/in/quinn-chair-example', 'https://calendly.com/quinn-chair/15-minute-call')`,
    [quebec, quinn, QUEBEC.photoFile],
  );
  await pool.query(
    `insert into chair_profiles (site_id, member_id, first_name, last_name, title, phone, short_bio, city_state, vistage_url)
     values ($1, $2, 'Quade', 'Cochair', 'Vistage Chair', '(404) 555-0192', 'Quade built and sold two companies before he became a chair.', 'Roswell, GA', 'https://www.vistage.com/chairs/quade.cochair')`,
    [quebec, quade],
  );
  await pool.query(`insert into chair_pages (site_id, member_id, mode, slug, tagline, story) values ($1, $2, 'own', 'quinn-chair', 'Chair of two groups', 'Quinn ran a logistics company for twenty years.')`, [quebec, quinn]);
  await pool.query(`insert into chair_pages (site_id, member_id, mode, slug) values ($1, $2, 'vistage', 'quade-cochair')`, [quebec, quade]);

  const landing = {
    slug: "manufacturing-north-atlanta",
    industry: "Manufacturing",
    programId: "ce",
    area: "North Atlanta",
    revenue: "$5M to $20M",
    employees: "Any size",
    angle: "",
    provider: "anthropic",
    meeting: { mode: "none", meetingId: "" },
    sections: { meeting: true, challenges: true, chair: true, videos: true, faq: true },
    chairs: { order: [], hidden: [], look: "together" },
    articles: { on: false, source: "front", url: "" },
    copy: {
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
        { question: "Is my company the right size?", answer: "Ask in your CEO interview." },
      ],
      towns: ["Alpharetta", "Roswell", "Marietta"],
      areaIntro: "Members run companies across the northern suburbs of Atlanta.",
      seoTitle: "Manufacturing CEO peer group in North Atlanta",
      seoDescription: "A confidential peer group for manufacturing chief executives in North Atlanta.",
      meetingNote: "",
    },
  };
  await pool.query(
    `insert into landing_pages (site_id, slug, status, draft, published, published_at) values ($1, 'manufacturing-north-atlanta', 'published', $2, $2, now())`,
    [quebec, JSON.stringify(landing)],
  );
}
