import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { e2eDb, expectAccessible, expectNoSidewaysScroll, expectWithinScreen, open, phoneAt, signIn } from "./helpers";

/**
 * "Your landing pages": the list a chair has of every page they have
 * made. It sits above the form at the screen's full width; a chair can
 * find a page, show only some, arrange them under headings, and copy a
 * published page's link.
 *
 * It all happens on "romeo", a site this file makes for itself and takes
 * away again: chair rae, AI landing pages switched on, one Chief Executive
 * meeting coming up, and seven pages (five published, two drafts) across
 * three group types. One page promotes that meeting with wording written
 * for an earlier one. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const LIST = "/dashboard/romeo/landing-pages";
const CHAIR = "rae@e2e.test";

type Seed = {
  slug: string;
  industry: string;
  programId: string;
  area: string;
  revenue: string;
  employees: string;
  audience: string;
  status: "draft" | "published";
  visits: number;
  clicks: number;
  /** Days since it was made: the newest has the smallest. */
  age: number;
  /** Published, with a draft that says something else. */
  changed?: boolean;
  /** Promotes the next meeting, with wording that was written for another one. */
  oldWording?: boolean;
};

const PAGES: Seed[] = [
  { slug: "manufacturing-north-atlanta", industry: "Manufacturing", programId: "ce", area: "North Atlanta", revenue: "$5M to $20M", employees: "Any size", audience: "manufacturing CEOs", status: "published", visits: 214, clicks: 9, age: 40, oldWording: true },
  { slug: "manufacturing-marietta", industry: "Manufacturing", programId: "ce", area: "Marietta", revenue: "$5M to $20M", employees: "Any size", audience: "manufacturing CEOs", status: "published", visits: 61, clicks: 2, age: 30, changed: true },
  { slug: "construction-north-atlanta", industry: "Construction", programId: "ce", area: "North Atlanta", revenue: "Over $20M", employees: "Any size", audience: "construction CEOs", status: "published", visits: 132, clicks: 4, age: 25 },
  { slug: "home-services-gwinnett", industry: "Home services", programId: "sb", area: "Gwinnett County", revenue: "$1M to $4M", employees: "Any size", audience: "home services owners", status: "published", visits: 88, clicks: 6, age: 20 },
  { slug: "manufacturing-leaders-north-atlanta", industry: "Manufacturing", programId: "ke", area: "North Atlanta", revenue: "Any size", employees: "Any size", audience: "manufacturing executives", status: "published", visits: 17, clicks: 0, age: 10 },
  { slug: "healthcare-alpharetta", industry: "Healthcare", programId: "ce", area: "Alpharetta", revenue: "Any size", employees: "51 to 200", audience: "healthcare CEOs", status: "draft", visits: 0, clicks: 0, age: 3 },
  { slug: "restaurants-buckhead", industry: "Restaurants", programId: "sb", area: "Buckhead", revenue: "Under $1M", employees: "Any size", audience: "restaurant owners", status: "draft", visits: 0, clicks: 0, age: 1 },
];

function doc(page: Seed, headline: string) {
  return {
    slug: page.slug,
    industry: page.industry,
    programId: page.programId,
    area: page.area,
    revenue: page.revenue,
    employees: page.employees,
    angle: "",
    provider: "anthropic",
    meeting: { mode: page.oldWording ? "next" : "none", meetingId: "" },
    sections: { meeting: true, challenges: true, chair: true, videos: true, faq: true },
    // Wording with no meeting to its name: whatever meeting the page promotes now, it was not written for it.
    noteFor: null,
    copy: {
      meetingNote: page.oldWording ? "Last month the group worked through pricing. It is a working day with peers who run companies like yours." : "",
      audience: page.audience,
      areaName: page.area,
      headline,
      intro: "Running a company is lonely work. Meet other leaders who face the same questions every month.",
      challenges: [],
      faqs: [],
      towns: [],
      areaIntro: "Members run companies across the area.",
      seoTitle: `${page.industry} peer group in ${page.area}`,
      seoDescription: `A confidential peer group for ${page.audience} in ${page.area}.`,
    },
  };
}

async function removeRomeo() {
  await e2eDb().query(`delete from sites where slug = 'romeo'`);
  await e2eDb().query(`delete from users where email = $1`, [CHAIR]);
}

test.beforeAll(async () => {
  const db = e2eDb();
  await removeRomeo();
  const site = (await db.query(`insert into sites (slug, name) values ('romeo', 'Romeo CEO Group') returning id`)).rows[0].id as string;
  await db.query(`insert into site_email_settings (site_id) values ($1)`, [site]);
  await db.query(`insert into ta_verifications (site_id) values ($1)`, [site]);
  await db.query(`insert into site_features (site_id, feature_key, enabled) values ($1, 'ai_landing_pages', true)`, [site]);
  const user = (await db.query(`insert into users (email, first_name, last_name) values ($1, 'Rae', 'Chair') returning id`, [CHAIR])).rows[0].id as string;
  const member = (await db.query(`insert into site_members (site_id, user_id, role) values ($1, $2, 'chair') returning id`, [site, user])).rows[0].id as string;
  await db.query(`insert into chair_profiles (site_id, member_id, first_name, last_name, title) values ($1, $2, 'Rae', 'Chair', 'Vistage Chair')`, [site, member]);
  // The meeting a page with "Next meeting of this group type" promotes.
  const meeting = {
    programId: "ce",
    slug: "romeo-coming",
    headline: "Join us as a guest at our next Chief Executive group meeting",
    lead: "Spend a morning with a confidential group of chief executives.",
    who: "",
    format: "",
    date: new Date(Date.now() + 21 * 86_400_000).toISOString().slice(0, 10),
    startTime: "08:00",
    endTime: "12:00",
    attend: "in_person",
    where: "Alpharetta Conference Center, 100 Main St",
    guestSeats: 6,
    sections: { location: true, about: true, agenda: true, speaker: true, program: true, chair: true },
    agenda: [{ time: "08:00", text: "Welcome" }],
    sendTo: [member],
    ask: { phone: true, company: true, title: true, employees: true, revenue: true, message: true },
  };
  await db.query(`insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'romeo-coming', 'published', $2, $2, now())`, [
    site,
    JSON.stringify(meeting),
  ]);
  for (const page of PAGES) {
    const headline = `A peer group for ${page.audience} in ${page.area}`;
    const made = new Date(Date.now() - page.age * 86_400_000);
    await db.query(
      `insert into landing_pages (site_id, slug, status, draft, published, published_at, visits, interview_clicks, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        site,
        page.slug,
        page.status,
        JSON.stringify(doc(page, page.changed ? `${headline} and nearby` : headline)),
        page.status === "published" ? JSON.stringify(doc(page, headline)) : null,
        page.status === "published" ? made : null,
        page.visits,
        page.clicks,
        made,
      ],
    );
  }
});

test.afterAll(removeRomeo);

const list = (page: Page) => page.locator("#your-pages");
const rows = (page: Page) => list(page).locator("tr[data-page]");
const row = (page: Page, slug: string) => list(page).locator(`tr[data-page="${slug}"]`);
const titles = (page: Page) => rows(page).locator(".row-title").allTextContents();
const headings = (page: Page) => list(page).locator(".ll-group th").evaluateAll((cells) => cells.map((cell) => [...cell.children].map((part) => part.textContent).join(" · ")));
const summary = (page: Page) => list(page).locator(".ll-summary");

test("the list has the screen's full width above the form, with the pages under their group types", async ({ page }) => {
  await signIn(page, CHAIR);
  await open(page, LIST);
  await expect(page.getByRole("heading", { level: 2, name: "Your landing pages" })).toBeVisible();
  await expect(list(page).getByText("Review a draft, edit any of its wording, then publish it.")).toBeVisible();
  await expect(summary(page)).toHaveText("7 pages: 5 published, 2 drafts.");

  // Above the form, and as wide as the two columns under it together.
  const listBox = (await list(page).boundingBox())!;
  const form = (await page.locator("#generate").boundingBox())!;
  const side = (await page.locator('[aria-labelledby="ai-h"]').boundingBox())!;
  expect(listBox.y + listBox.height).toBeLessThanOrEqual(form.y);
  expect(Math.round(listBox.x)).toBe(Math.round(form.x));
  expect(Math.round(listBox.x + listBox.width)).toBe(Math.round(side.x + side.width));

  // A table with all six columns in view: nothing is cut off and nothing scrolls sideways.
  const table = page.getByRole("table", { name: "Your landing pages" });
  await expect(table.getByRole("columnheader")).toHaveText(["Page", "Audience", "Status", "Visits", "Interview clicks", "Open"]);
  expect(await list(page).locator(".ll-wrap").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectWithinScreen(page, "#your-pages .lp-review, #your-pages .ll-copy, #your-pages .ll-delete");
  await expectNoSidewaysScroll(page);

  // Group types in the platform's order, pages by name under each.
  expect(await headings(page)).toEqual(["Chief Executive · 4 pages", "Small Business · 2 pages", "Key Executive · 1 page"]);
  expect(await titles(page)).toEqual([
    "Construction CEOs · North Atlanta",
    "Healthcare CEOs · Alpharetta",
    "Manufacturing CEOs · Marietta",
    "Manufacturing CEOs · North Atlanta",
    "Home services owners · Gwinnett County",
    "Restaurant owners · Buckhead",
    "Manufacturing executives · North Atlanta",
  ]);

  // Each row says what the drawing says: who it is for, whether it is live, and its counts.
  const live = row(page, "manufacturing-north-atlanta");
  await expect(live).toContainText("Chief Executive · $5M to $20M");
  await expect(live.locator(".pill")).toHaveText("Published");
  await expect(live.locator('[data-count="visits"]')).toHaveText("214");
  await expect(live.locator('[data-count="clicks"]')).toHaveText("9");
  await expect(live.getByRole("link", { name: "romeo.localhost/for/manufacturing-north-atlanta (opens in a new tab)" })).toHaveAttribute(
    "href",
    `http://romeo.localhost:${E2E_PORT}/for/manufacturing-north-atlanta`,
  );
  await expect(row(page, "manufacturing-marietta")).toContainText("Changes not published");
  // The page whose meeting wording was written for another meeting says so, and only that page.
  await expect(list(page).locator('[data-note="wording"]')).toHaveCount(1);
  await expect(live.locator('[data-note="wording"]')).toHaveText("Meeting wording needs a refresh");
  const draft = row(page, "healthcare-alpharetta");
  await expect(draft.locator(".pill")).toHaveText("Draft");
  await expect(draft.locator('[data-count="visits"]')).toHaveText("Not live");
  // A draft's address is where it will be, not a link: nobody can open it yet.
  await expect(draft.locator(".lp-address")).toHaveText("romeo.localhost/for/healthcare-alpharetta");
  await expect(draft.locator(".lp-address a")).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Edit / })).toHaveCount(7);
  await expect(page.getByRole("button", { name: /^Delete / })).toHaveCount(7);
  await expectAccessible(page);

  // "New landing page" leads down to the form.
  await page.getByRole("link", { name: "New landing page" }).click();
  await expect(page).toHaveURL(/#generate$/);
  await expect(page.locator("#generate")).toBeInViewport();

  // Edit opens the page.
  await row(page, "restaurants-buckhead").getByRole("link", { name: "Edit Restaurant owners · Buckhead" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Review landing page" })).toBeVisible();
  await expect(page.getByLabel("Page name")).toHaveValue("restaurants-buckhead");
});

test("a chair shows only some pages, finds one by a word, and arranges the list another way", async ({ page }) => {
  await signIn(page, CHAIR);
  await open(page, LIST);
  const show = page.getByLabel("Show", { exact: true });
  const find = page.getByLabel("Find a page");
  const arrange = page.getByLabel("Arrange by");
  await expect(show.locator("option")).toHaveText(["Every page (7)", "Published (5)", "Drafts (2)", "Changes not published (1)"]);
  await expect(arrange.locator("option")).toHaveText(["Group type", "Industry", "Local area", "Newest first", "Most visits", "Most interview clicks"]);
  await expect(arrange).toHaveValue("group");

  // Show: a heading with nothing left under it goes too.
  await show.selectOption({ label: "Drafts (2)" });
  await expect(summary(page)).toHaveText("Showing 2 of 7 pages.");
  expect(await headings(page)).toEqual(["Chief Executive · 1 page", "Small Business · 1 page"]);
  expect(await titles(page)).toEqual(["Healthcare CEOs · Alpharetta", "Restaurant owners · Buckhead"]);
  await show.selectOption({ label: "Changes not published (1)" });
  expect(await titles(page)).toEqual(["Manufacturing CEOs · Marietta"]);
  await show.selectOption({ label: "Published (5)" });
  await expect(rows(page)).toHaveCount(5);

  // Find works with what is showing.
  await find.fill("north atlanta");
  await expect(summary(page)).toHaveText("Showing 3 of 7 pages.");
  expect(await titles(page)).toEqual(["Construction CEOs · North Atlanta", "Manufacturing CEOs · North Atlanta", "Manufacturing executives · North Atlanta"]);
  await find.fill("small business");
  expect(await titles(page)).toEqual(["Home services owners · Gwinnett County"]);

  // Nothing found: said plainly, with the way back.
  await find.fill("plumbing");
  await expect(summary(page)).toHaveText("Showing 0 of 7 pages.");
  await expect(list(page).getByText("No page matches that.")).toBeVisible();
  await expect(page.getByRole("table", { name: "Your landing pages" })).toHaveCount(0);
  await expectAccessible(page);
  await page.getByRole("button", { name: "Show every page" }).click();
  await expect(find).toHaveValue("");
  await expect(show).toHaveValue("all");
  await expect(rows(page)).toHaveCount(7);
  await expect(summary(page)).toHaveText("7 pages: 5 published, 2 drafts.");

  // Arrange by industry: one heading for the three manufacturing pages, by area.
  await arrange.selectOption({ label: "Industry" });
  expect(await headings(page)).toEqual(["Construction · 1 page", "Healthcare · 1 page", "Home services · 1 page", "Manufacturing · 3 pages", "Restaurants · 1 page"]);
  expect((await titles(page)).slice(3, 6)).toEqual(["Manufacturing CEOs · Marietta", "Manufacturing CEOs · North Atlanta", "Manufacturing executives · North Atlanta"]);
  await arrange.selectOption({ label: "Local area" });
  expect(await headings(page)).toEqual(["Alpharetta · 1 page", "Buckhead · 1 page", "Gwinnett County · 1 page", "Marietta · 1 page", "North Atlanta · 3 pages"]);

  // The last three are one list, with no headings.
  await arrange.selectOption({ label: "Newest first" });
  expect(await headings(page)).toEqual([]);
  expect((await titles(page)).slice(0, 3)).toEqual(["Restaurant owners · Buckhead", "Healthcare CEOs · Alpharetta", "Manufacturing executives · North Atlanta"]);
  await arrange.selectOption({ label: "Most visits" });
  expect(await titles(page)).toEqual([
    "Manufacturing CEOs · North Atlanta",
    "Construction CEOs · North Atlanta",
    "Home services owners · Gwinnett County",
    "Manufacturing CEOs · Marietta",
    "Manufacturing executives · North Atlanta",
    "Healthcare CEOs · Alpharetta",
    "Restaurant owners · Buckhead",
  ]);
  await arrange.selectOption({ label: "Most interview clicks" });
  expect((await titles(page)).slice(0, 2)).toEqual(["Manufacturing CEOs · North Atlanta", "Home services owners · Gwinnett County"]);
  await expectAccessible(page);
});

test("Copy link puts a published page's address on the clipboard, and a draft has none to copy", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, CHAIR);
  await open(page, LIST);

  await expect(page.getByRole("button", { name: /^Copy link: / })).toHaveCount(5);
  await expect(row(page, "healthcare-alpharetta").getByRole("button", { name: /^Copy link/ })).toHaveCount(0);
  await expect(row(page, "healthcare-alpharetta").getByRole("button", { name: "Delete Healthcare CEOs · Alpharetta" })).toBeVisible();

  const live = row(page, "manufacturing-north-atlanta");
  const button = live.locator(".ll-copy");
  const width = (await button.boundingBox())!.width;
  await page.getByRole("button", { name: "Copy link: Manufacturing CEOs · North Atlanta" }).click();
  await expect(button).toHaveText("Copied");
  await expect(page.getByRole("status").filter({ hasText: "Copied the link to Manufacturing CEOs · North Atlanta." })).toHaveCount(1);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`http://romeo.localhost:${E2E_PORT}/for/manufacturing-north-atlanta`);
  // The button keeps its width while it says so, so nothing in the row moves.
  expect((await button.boundingBox())!.width).toBe(width);
  // Only that row says so, and it goes back to Copy link by itself.
  await expect(row(page, "construction-north-atlanta").locator(".ll-copy")).toHaveText("Copy link");
  await expect(button).toHaveText("Copy link");

  // A browser that will not let the page copy: said plainly, and the address is there to select.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error("not allowed"));
  });
  await page.getByRole("button", { name: "Copy link: Construction CEOs · North Atlanta" }).click();
  await expect(row(page, "construction-north-atlanta").locator(".ll-copy")).toHaveText("Not copied");
  await expect(page.getByRole("status").filter({ hasText: "The link to Construction CEOs · North Atlanta was not copied. Select the address and copy it." })).toHaveCount(1);
});

test("the table is drawn only where its six columns have room, with Copy link, Edit and Delete on one line", async ({ page }) => {
  await signIn(page, CHAIR);
  // A laptop: still a table.
  await page.setViewportSize({ width: 1366, height: 768 });
  await open(page, LIST);
  const live = row(page, "manufacturing-north-atlanta");
  const header = list(page).locator("thead");
  expect((await header.boundingBox())!.width).toBeGreaterThan(900);
  await expect(live.locator(".ll-label").first()).toBeHidden();
  const sameLine = async () => {
    const copy = (await live.locator(".ll-copy").boundingBox())!;
    const edit = (await live.locator(".lp-review").boundingBox())!;
    const del = (await live.locator(".ll-delete").boundingBox())!;
    return (
      Math.round(copy.y) === Math.round(edit.y) &&
      Math.round(edit.y) === Math.round(del.y) &&
      copy.x + copy.width <= edit.x &&
      edit.x + edit.width <= del.x
    );
  };
  expect(await sameLine()).toBe(true);
  expect(await list(page).locator(".ll-wrap").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoSidewaysScroll(page);

  // A little narrower and the columns would be squeezed: one card for each page instead.
  await page.setViewportSize({ width: 1240, height: 768 });
  await expect(live.locator(".ll-label").first()).toBeVisible();
  expect((await header.boundingBox())!.width).toBeLessThanOrEqual(1);
  expect(await sameLine()).toBe(true);
  await expectWithinScreen(page, "#your-pages tr[data-page], #your-pages .btn");
  await expectNoSidewaysScroll(page);
  await expectAccessible(page);
});

test.describe("at 390 pixels wide", () => {
  test.use(phoneAt(390));

  test("each page is a card with its values named, and it is still read as a table", async ({ page }) => {
    await signIn(page, CHAIR);
    await open(page, LIST);
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, "#your-pages, #your-pages .field, #your-pages tr[data-page], #your-pages .ll-group th, #your-pages .lp-address, #your-pages .btn");

    // One card under another, each as wide as the list.
    const boxes = await rows(page).evaluateAll((cards) => cards.map((card) => card.getBoundingClientRect()).map((rect) => ({ left: Math.round(rect.left), width: Math.round(rect.width), top: rect.top })));
    expect(new Set(boxes.map((box) => box.left)).size).toBe(1);
    expect(new Set(boxes.map((box) => box.width)).size).toBe(1);
    expect(boxes.map((box) => box.top)).toEqual([...boxes.map((box) => box.top)].sort((a, b) => a - b));

    // The header row is out of sight, so each card names its own values.
    const card = row(page, "manufacturing-north-atlanta");
    await expect(card.locator(".ll-label")).toHaveText(["Audience", "Status", "Visits", "Interview clicks"]);
    await expect(card.locator('[data-note="wording"]')).toBeVisible();
    await expectWithinScreen(page, '#your-pages [data-note="wording"], #your-pages .row-note');
    for (const label of await card.locator(".ll-label").all()) await expect(label).toBeVisible();
    expect(await list(page).locator("thead").evaluate((head) => head.getBoundingClientRect().width)).toBeLessThanOrEqual(1);

    // A screen reader still gets a table: its name, its columns, and a row for each page.
    const table = page.getByRole("table", { name: "Your landing pages" });
    await expect(table.getByRole("columnheader")).toHaveCount(6);
    await expect(table.getByRole("rowheader", { name: /Manufacturing CEOs · North Atlanta/ })).toHaveCount(1);
    await expect(table.getByRole("row").filter({ has: page.getByRole("cell") })).toHaveCount(7);

    // Everything to press is a finger wide and tall.
    for (const control of await list(page).locator(".field, .btn").all()) {
      expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expectAccessible(page);

    // Finding still works, and "New landing page" still leads to the form.
    await page.getByLabel("Find a page").fill("marietta");
    await expect(rows(page)).toHaveCount(1);
    await expectNoSidewaysScroll(page);
    await page.getByRole("link", { name: "New landing page" }).click();
    await expect(page.locator("#generate")).toBeInViewport();
  });
});

test("deleting a page from the list removes it and redirects its old URL to the chair's primary domain", async ({ page, browser }) => {
  const deletedSlug = "construction-north-atlanta";
  const atRomeo = (pathname = "/") => `http://romeo.localhost:${E2E_PORT}${pathname}`;
  await signIn(page, CHAIR);
  await open(page, LIST);

  // Dismissing confirmation leaves the page in place.
  page.once("dialog", (dialog) => {
    expect(dialog.message()).toContain("romeo.localhost");
    void dialog.dismiss();
  });
  await row(page, deletedSlug).getByRole("button", { name: "Delete Construction CEOs · North Atlanta" }).click();
  await expect(row(page, deletedSlug)).toBeVisible();

  // Confirming deletes the page, refreshes the list, and shows status feedback.
  page.once("dialog", (dialog) => void dialog.accept());
  await row(page, deletedSlug).getByRole("button", { name: "Delete Construction CEOs · North Atlanta" }).click();
  await expect(list(page).getByRole("status").filter({ hasText: "Deleted. Visitors who open its old link are sent to your main site." })).toBeVisible();
  await expect(row(page, deletedSlug)).toHaveCount(0);
  await expect(summary(page)).toHaveText("6 pages: 4 published, 2 drafts.");

  // Visiting the deleted slug redirects (307) to the starter domain when no custom domain is active.
  const guest = await browser.newContext();
  const visitorPage = await guest.newPage();
  let redirectStatus: number | null = null;
  let redirectLocation: string | null = null;
  visitorPage.on("response", (response) => {
    if (response.url() === atRomeo(`/for/${deletedSlug}`)) {
      redirectStatus = response.status();
      redirectLocation = response.headers()["location"] ?? null;
    }
  });
  await visitorPage.goto(atRomeo(`/for/${deletedSlug}`));
  expect(redirectStatus).toBe(307);
  expect(redirectLocation).toBe(atRomeo("/"));
  await expect(visitorPage).toHaveURL(atRomeo("/"));

  // Unknown slugs and drafts still return 404.
  expect((await visitorPage.goto(atRomeo("/for/never-existed-slug")))?.status()).toBe(404);
  expect((await visitorPage.goto(atRomeo("/for/healthcare-alpharetta")))?.status()).toBe(404);

  // When an active primary custom domain is configured, the deleted slug redirects there instead.
  await e2eDb().query(
    `insert into site_domains (site_id, hostname, status, is_primary, activated_at)
     values ((select id from sites where slug = 'romeo'), 'romeo-custom.localhost', 'active', true, now())`,
  );
  try {
    redirectStatus = null;
    redirectLocation = null;
    await visitorPage.goto(atRomeo(`/for/${deletedSlug}`));
    expect(redirectStatus).toBe(307);
    expect(redirectLocation).toBe(`http://romeo-custom.localhost:${E2E_PORT}/`);
    await expect(visitorPage).toHaveURL(`http://romeo-custom.localhost:${E2E_PORT}/`);
  } finally {
    await e2eDb().query(`delete from site_domains where hostname = 'romeo-custom.localhost'`);
    await guest.close();
  }
});

test("with one page there is nothing to find or arrange, and with none the list says where to start", async ({ page }) => {
  await e2eDb().query(`delete from landing_pages where slug <> 'manufacturing-north-atlanta' and site_id = (select id from sites where slug = 'romeo')`);
  await signIn(page, CHAIR);
  await open(page, LIST);
  await expect(summary(page)).toHaveText("1 page, published.");
  await expect(rows(page)).toHaveCount(1);
  expect(await headings(page)).toEqual(["Chief Executive · 1 page"]);
  for (const name of ["Find a page", "Show", "Arrange by"]) await expect(page.getByLabel(name, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "New landing page" })).toBeVisible();
  await expectAccessible(page);

  await e2eDb().query(`delete from landing_pages where site_id = (select id from sites where slug = 'romeo')`);
  await open(page, LIST);
  await expect(list(page).getByText("No landing pages yet. Describe who a page is for below, then choose Generate draft.")).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  // The form is right under the list, so there is no button to lead to it.
  await expect(page.getByRole("link", { name: "New landing page" })).toHaveCount(0);
  const listBox = (await list(page).boundingBox())!;
  const form = (await page.locator("#generate").boundingBox())!;
  expect(form.y).toBeGreaterThan(listBox.y + listBox.height - 1);
  await expectAccessible(page);
});
