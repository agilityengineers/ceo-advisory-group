import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEST_DATABASE_URL } from "./env";

/**
 * Step 18 moves every existing chair site onto group records. This test
 * builds a database as it stood before the step (migrations up to 0034),
 * puts in a site shaped like Alpharetta today, then runs the step's
 * migrations and reads what they made.
 */

const BEFORE = 34;
const name = `${new URL(TEST_DATABASE_URL).pathname.slice(1)}_groups_migration`;
const url = (() => {
  const target = new URL(TEST_DATABASE_URL);
  target.pathname = `/${name}`;
  return target.toString();
})();

let folder = "";
let pool: Pool;

/** A copy of the migrations folder whose journal stops at migration `last`. */
function migrationsUpTo(last: number): string {
  const copy = mkdtempSync(path.join(tmpdir(), "groups-migration-"));
  cpSync("./drizzle", copy, { recursive: true });
  const journalPath = path.join(copy, "meta", "_journal.json");
  const journal = JSON.parse(readFileSync(journalPath, "utf8")) as { entries: { idx: number }[] };
  journal.entries = journal.entries.filter((entry) => entry.idx <= last);
  writeFileSync(journalPath, JSON.stringify(journal));
  return copy;
}

async function admin(sql: string) {
  const client = new Client({ connectionString: TEST_DATABASE_URL });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

const ids = {
  site: "11111111-1111-4111-8111-111111111111",
  other: "22222222-2222-4222-8222-222222222222",
  clarence: "33333333-3333-4333-8333-333333333333",
  laird: "44444444-4444-4444-8444-444444444444",
  clarenceUser: "55555555-5555-4555-8555-555555555555",
  lairdUser: "66666666-6666-4666-8666-666666666666",
  otherChair: "77777777-7777-4777-8777-777777777777",
  otherUser: "88888888-8888-4888-8888-888888888888",
  ce: "99999999-9999-4999-8999-999999999991",
  ceAgain: "99999999-9999-4999-8999-999999999992",
  meeting: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  smallBusiness: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
};

beforeAll(async () => {
  await admin(`DROP DATABASE IF EXISTS "${name}"`);
  await admin(`CREATE DATABASE "${name}"`);
  pool = new Pool({ connectionString: url, max: 1 });
  folder = migrationsUpTo(BEFORE);
  await migrate(drizzle(pool), { migrationsFolder: folder });

  // Alpharetta as it stands: Clarence chairs, Laird co-chairs, both listed the Chief Executive group,
  // the Trusted Advisor group was verified under its Vistage number, and the page printed it.
  const page = (doc: Record<string, unknown>) => JSON.stringify(doc);
  await pool.query(`
    INSERT INTO programs (id, name, short, label, headline, lead, who, format, blurb, explore_url, has_program, ask_revenue, sort) VALUES
      ('ce', 'Chief Executive Program', 'Chief Executive', '', '', '', '', '', '', 'https://vistage.com', true, true, 0),
      ('sb', 'Small Business Program', 'Small Business', '', '', '', '', '', '', 'https://vistage.com', true, true, 1),
      ('ta', 'Trusted Advisor Program', 'Trusted Advisor', '', '', '', '', '', '', 'https://vistage.com', true, false, 2),
      ('custom', 'Custom event', 'Custom event', '', '', '', '', '', '', 'https://vistage.com', false, false, 9);
    INSERT INTO sites (id, slug, name) VALUES ('${ids.site}', 'alpharetta', 'Alpharetta'), ('${ids.other}', 'bravo', 'Bravo');
    INSERT INTO users (id, email) VALUES ('${ids.clarenceUser}', 'clarence@alpha.test'), ('${ids.lairdUser}', 'laird@alpha.test'), ('${ids.otherUser}', 'bob@bravo.test');
    INSERT INTO site_members (id, site_id, user_id, role) VALUES
      ('${ids.clarence}', '${ids.site}', '${ids.clarenceUser}', 'chair'),
      ('${ids.laird}', '${ids.site}', '${ids.lairdUser}', 'co_chair'),
      ('${ids.otherChair}', '${ids.other}', '${ids.otherUser}', 'chair');
    INSERT INTO groups (id, site_id, member_id, name, program_id, description, links_to, sort) VALUES
      ('${ids.ce}', '${ids.site}', '${ids.clarence}', 'CE 7120', 'ce', 'For CEOs.', 'meeting', 0),
      ('${ids.ceAgain}', '${ids.site}', '${ids.laird}', 'Alpharetta CEOs', 'ce', null, 'meeting', 0),
      ('${ids.smallBusiness}', '${ids.other}', '${ids.otherChair}', 'SB 4410', 'sb', null, 'meeting', 0);
    INSERT INTO ta_verifications (site_id, group_name, status, requested_at, verified_at, how_verified) VALUES
      ('${ids.site}', 'TA 01533', 'verified', now(), now(), 'Confirmed with Vistage'),
      ('${ids.other}', null, 'none', null, null, null);
  `);
  await pool.query(`INSERT INTO advisor_pages (site_id, draft, published, members_key) VALUES ($1, $2, $2, 'key')`, [
    ids.site,
    page({ groupName: "TA 01533", headline: "Our advisors", sections: { why: true, filter: true, intro: true } }),
  ]);
  await pool.query(`INSERT INTO meeting_pages (id, site_id, program_id, slug, status, draft, published) VALUES ($1, $2, 'ce', 'january-19', 'published', $3, $3)`, [
    ids.meeting,
    ids.site,
    page({ programId: "ce", slug: "january-19", headline: "Join us", date: "2027-01-19" }),
  ]);

  // Now the step itself.
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
}, 120_000);

afterAll(async () => {
  await pool?.end();
  if (folder) rmSync(folder, { recursive: true, force: true });
  await admin(`DROP DATABASE IF EXISTS "${name}"`);
});

describe("moving existing sites onto group records", () => {
  it("makes one group per type in use, with every chair ticked and the public name left blank", async () => {
    const { rows } = await pool.query(`SELECT id, program_id, internal_name, public_name, description FROM groups WHERE site_id = $1 ORDER BY sort, program_id`, [ids.site]);
    expect(rows).toEqual([
      // The two lists that named the Chief Executive group are one group, keeping the first's name and description.
      { id: ids.ce, program_id: "ce", internal_name: "CE 7120", public_name: "", description: "For CEOs." },
      // The Trusted Advisor group, from the verification, under its Vistage number.
      { id: expect.any(String), program_id: "ta", internal_name: "TA 01533", public_name: "", description: null },
    ]);
    const chairs = await pool.query(`SELECT group_id, member_id FROM group_chairs WHERE site_id = $1 ORDER BY group_id, member_id`, [ids.site]);
    for (const group of rows) {
      expect(chairs.rows.filter((row) => row.group_id === group.id).map((row) => row.member_id).sort()).toEqual([ids.clarence, ids.laird].sort());
    }
  });

  it("records the merge for the report", async () => {
    const { rows } = await pool.query(`SELECT target_id, metadata FROM audit_log WHERE site_id = $1 AND action = 'group.merged_by_migration'`, [ids.site]);
    expect(rows).toEqual([{ target_id: ids.ce, metadata: { program: "ce", names: ["Alpharetta CEOs", "CE 7120"] } }]);
  });

  it("moves the verification to the Trusted Advisor group, and makes none for a site that never asked", async () => {
    const { rows } = await pool.query(
      `SELECT v.status, v.how_verified, g.program_id FROM group_verifications v JOIN groups g ON g.id = v.group_id WHERE v.site_id = $1`,
      [ids.site],
    );
    expect(rows).toEqual([{ status: "verified", how_verified: "Confirmed with Vistage", program_id: "ta" }]);
    expect((await pool.query(`SELECT * FROM groups WHERE site_id = $1 AND program_id = 'ta'`, [ids.other])).rows).toEqual([]);
  });

  it("ties the meeting page and the Trusted Advisors page to their groups, and takes the Vistage number off the page", async () => {
    const meeting = await pool.query(`SELECT group_id, draft, published FROM meeting_pages WHERE id = $1`, [ids.meeting]);
    expect(meeting.rows[0].group_id).toBe(ids.ce);
    expect(meeting.rows[0].draft.groupId).toBe(ids.ce);
    expect(meeting.rows[0].published.groupId).toBe(ids.ce);

    const advisors = await pool.query(`SELECT a.group_id, g.program_id, a.draft, a.published FROM advisor_pages a JOIN groups g ON g.id = a.group_id WHERE a.site_id = $1`, [ids.site]);
    expect(advisors.rows[0].program_id).toBe("ta");
    expect(advisors.rows[0].published.headline).toBe("Our advisors");
    expect(JSON.stringify(advisors.rows[0].draft)).not.toContain("01533");
    expect(JSON.stringify(advisors.rows[0].published)).not.toContain("01533");
  });

  it("leaves another site's groups as they were, under their own chair", async () => {
    const { rows } = await pool.query(`SELECT id, internal_name FROM groups WHERE site_id = $1`, [ids.other]);
    expect(rows).toEqual([{ id: ids.smallBusiness, internal_name: "SB 4410" }]);
    const chairs = await pool.query(`SELECT member_id FROM group_chairs WHERE group_id = $1`, [ids.smallBusiness]);
    expect(chairs.rows).toEqual([{ member_id: ids.otherChair }]);
  });

  it("drops the old columns and the site-wide verification table", async () => {
    const columns = await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'groups' AND column_name IN ('name', 'member_id')`);
    expect(columns.rows).toEqual([]);
    expect((await pool.query(`SELECT to_regclass('public.ta_verifications') AS found`)).rows[0].found).toBeNull();
  });
});
