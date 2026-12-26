import { expect, test, type Browser, type Page } from "@playwright/test";
import { Pool } from "pg";
import { E2E_DATABASE_URL, E2E_PORT } from "../../playwright.config";
import { answered, expectAccessible, expectNotFound, expectToMatchDesign, fakeServices, open, sidebarLinks, signIn, type DesignPart } from "./helpers";

/**
 * The Guests & leads board, end to end: columns and cards, moving a card
 * by mouse, by touch and by keyboard, the person behind "Open", the
 * site's own stages, people who have left the board, and who may use it.
 *
 * Everything happens on "delta": chair dana, co-chair dev, assistant
 * drew. Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const BOARD = "/dashboard/delta/leads";
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

const column = (page: Page, name: string) => page.locator(".gl-col").filter({ has: page.getByRole("heading", { level: 2, name, exact: true }) });
const card = (page: Page, name: string) => page.locator(".gl-card").filter({ has: page.locator(".gl-name", { hasText: name }) });
const count = (page: Page, stage: string) => column(page, stage).locator(".gl-count");
const stageNames = (page: Page) => page.locator(".gl-col h2").allTextContents();
const stageInputs = (page: Page) => page.locator(".gl-stage-row input").evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const moveControl = (page: Page, name: string) => page.getByRole("combobox", { name: `Move ${name} to stage` });
const notice = (page: Page, text: string | RegExp) => page.locator(".gl-notice").filter({ hasText: text });
/** A move shows at once and is saved behind it: this waits until the server has answered. */
const saved = (page: Page) => expect(page.locator(".gl")).toHaveAttribute("data-saving", "false");

/** Runs one statement against the test database: for the one thing a browser cannot do, which is let time pass. */
async function sql(text: string, values: unknown[] = []) {
  const pool = new Pool({ connectionString: E2E_DATABASE_URL, max: 1 });
  try {
    return await pool.query(text, values);
  } finally {
    await pool.end();
  }
}

async function addPerson(page: Page, person: { name: string; kind?: string; company?: string; stage?: string; employees?: string; revenue?: string; note?: string }) {
  await page.getByRole("button", { name: "Add a person" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Add a person" })).toBeVisible();
  await dialog.getByLabel("Full name").fill(person.name);
  if (person.company) await dialog.getByLabel("Company").fill(person.company);
  if (person.kind) await dialog.getByLabel("Kind").selectOption({ label: person.kind });
  if (person.stage) await dialog.getByLabel("Stage").selectOption({ label: person.stage });
  if (person.employees) await dialog.getByLabel("Number of employees").selectOption(person.employees);
  if (person.revenue) await dialog.getByLabel("Annual revenue").selectOption(person.revenue);
  if (person.note) await dialog.getByLabel("Note").fill(person.note);
  await dialog.getByRole("button", { name: "Add person" }).click();
  await expect(dialog).toBeHidden();
  await expect(card(page, person.name)).toBeVisible();
}

async function switchFeature(browser: Browser, name: string, site: string, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: `${name} for ${site}.localhost` });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

/* ------------------------------------------------------------------ who may open it */

test("the board is for the people who may work this site's guests and leads", async ({ page, browser }) => {
  for (const email of ["dana@e2e.test", "dev@e2e.test", "drew@e2e.test"]) await signIn(page, email);

  // An assistant has the board from the start.
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await open(page, BOARD);
  await expect(page.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();

  // Another site's chair; a signed-out visitor; the site's own address.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, BOARD);
  await page.context().clearCookies();
  await page.goto(BOARD);
  await expect(page).toHaveURL(/\/sign-in/);
  const guest = await (await browser.newContext()).newPage();
  expect((await guest.goto(at("delta", BOARD)))?.status()).toBe(404);
  await guest.context().close();

  // The chair takes the board away from the assistant, and gives it back.
  await signIn(page, "dana@e2e.test");
  await open(page, "/dashboard/delta/team");
  const grant = page.getByRole("switch", { name: /^Guests & leads for / });
  await expect(grant).toBeChecked();
  await grant.click();
  await expect(grant).not.toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");
  const assistant = await (await browser.newContext()).newPage();
  await signIn(assistant, "drew@e2e.test");
  expect(await sidebarLinks(assistant)).toEqual(["Group meeting pages"]);
  await expectNotFound(assistant, BOARD);
  // Without the board she is not sent its email either, and the board says why.
  await open(page, BOARD);
  const told = page.getByRole("group", { name: "Email when someone new arrives" });
  await expect(told.locator("label")).toHaveText(["Dana Chair · Chair", "Dev Cochair · Co-chair", "drew@e2e.test · Assistant (cannot use this board)"]);
  await expect(told.getByRole("checkbox").nth(2)).toBeDisabled();
  await expect(told.getByRole("checkbox").nth(2)).not.toBeChecked();

  await open(page, "/dashboard/delta/team");
  await grant.click();
  await expect(grant).toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");
  await open(assistant, BOARD);
  await expect(assistant.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();
  await assistant.context().close();
});

/* ------------------------------------------------------------------ the board, as drawn */

test("a new board has the eight stages, empty, and everything drawn around them", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);

  await expect(page.locator(".page-kicker")).toHaveText("delta.localhost");
  await expect(page.getByRole("link", { name: "Edit stages" })).toHaveAttribute("href", "#stages");
  await expect(page.locator(".gl-lead")).toHaveText(
    "Everyone who asks for a guest seat, a CEO interview, an event place or an introduction lands here, whichever page they came from. Drag a card from stage to stage as you work with them.",
  );
  await expect(page.getByLabel("Find a person")).toHaveAttribute("placeholder", "Name or company");
  await expect(page.getByLabel("Came from").locator("option")).toHaveText([
    "Every page",
    "Group meeting pages",
    "Landing pages",
    "Speaker pages",
    "Event pages",
    "Trusted Advisors page",
    "Chair page",
    "Front page",
  ]);
  await expect(page.getByLabel("Group", { exact: true }).locator("option").first()).toHaveText("Every group");

  expect(await stageNames(page)).toEqual([
    "New request",
    "Initial call",
    "Information exchange",
    "Invited to a meeting",
    "Selection interview",
    "Signed member",
    "Holding pattern",
    "Not a fit",
  ]);
  await expect(page.locator(".gl-count")).toHaveText(["0", "0", "0", "0", "0", "0", "0", "0"]);
  await expect(page.locator(".gl-empty")).toHaveCount(8);
  await expect(page.locator(".gl-empty").first()).toHaveText("No one at this stage. Drag a card here.");
  await expect(page.getByText("Anyone placed in Not a fit leaves the board 14 days later and stays in your records.")).toBeVisible();

  await expect(page.locator("#stages .h2")).toHaveText("Your stages");
  await expect(page.getByText("Every chair has their own process. Rename, reorder, add or remove stages to match yours. This changes only your board.")).toBeVisible();
  expect(await stageInputs(page)).toEqual(await stageNames(page));
  for (let stage = 1; stage <= 8; stage += 1) {
    await expect(page.getByLabel(`Stage ${stage} name`)).toBeVisible();
    await expect(page.getByRole("button", { name: `Remove stage ${stage}`, exact: true })).toBeVisible();
  }
  await expect(page.getByLabel("People in Not a fit leave the board after")).toHaveValue("14");

  await expect(page.locator(".gl-who li")).toHaveText([
    "Guests: a guest seat request from a group meeting page or a speaker page.",
    "Leads: a CEO interview request from a landing page, your chair page or your front page.",
    "Event sign-ups: anyone who signs up for one of your events.",
    "Introductions: a request to be introduced to one of your Trusted Advisors.",
  ]);
  await expect(page.getByText("Each new person starts in your first stage.")).toBeVisible();
  const told = page.getByRole("group", { name: "Email when someone new arrives" });
  await expect(told.locator("label")).toHaveText(["Dana Chair · Chair", "Dev Cochair · Co-chair", "drew@e2e.test · Assistant"]);
  for (const box of await told.getByRole("checkbox").all()) await expect(box).toBeChecked();
  await expect(page.locator(".gl-who-can")).toHaveText("You, your co-chair and any assistant you added under Team & access.");
  await expect(page.locator(".gl-who-can a")).toHaveAttribute("href", "/dashboard/delta/team");
  await expectAccessible(page);
});

/* ------------------------------------------------------------------ people arrive */

test("people arrive from a meeting page, from the interview form, and by hand", async ({ page, browser, request }) => {
  await signIn(page, "dana@e2e.test");

  // A published meeting page for guests to ask about.
  await open(page, "/dashboard/delta/meetings/new");
  await page.getByLabel("Date").fill(dateIn(30));
  await page.getByLabel("Guest seats").fill("2");
  await page.locator("#u-slug").fill("delta-guest-day");
  await page.getByRole("button", { name: "Publish page" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();

  const guest = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.61" } })).newPage();
  await guest.goto(at("delta", "/meetings/delta-guest-day"));
  await guest.waitForLoadState("networkidle");
  await expect(guest.locator('[data-fact="seats"] .mtg-fact-value')).toHaveText("2");
  await guest.getByLabel("Full name").fill("Gail Guest");
  await guest.getByLabel("Email").fill("gail@example.com");
  await guest.getByLabel("Mobile phone").fill("(404) 555-0111");
  await guest.getByLabel("Company").fill("Gail & Sons");
  await guest.getByLabel("Title").fill("President");
  await guest.getByLabel("Number of employees").selectOption("51 to 200");
  await guest.getByLabel("Annual revenue").selectOption("Over $20M");
  await guest.getByLabel(/Anything we should know/).fill("I was referred by a member.");
  await guest.getByLabel("I agree to be contacted about this meeting.").check();
  await guest.getByRole("button", { name: "Request my seat" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();

  // The interview form: a lead, from the chair page. Wherever it hands off to, the lead is on the board first.
  const before = (await fakeServices(request)).sent.length;
  await guest.route("https://booking.example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Booking</h1>" }));
  await guest.goto(at("delta", "/interview?from=chair"));
  await guest.waitForLoadState("networkidle");
  await guest.getByLabel("Full name").fill("Leo Lead");
  await guest.getByLabel("Email").fill("leo@example.com");
  await guest.getByLabel("Mobile phone").fill("(404) 555-0122");
  await guest.getByLabel("Company").fill("Leo Logistics");
  await guest.getByLabel("Title").fill("Owner");
  await guest.getByLabel("Number of employees").selectOption("11 to 50");
  await guest.getByLabel("Annual revenue").selectOption("$1M to $4M");
  await guest.getByLabel("I agree to be contacted about this call.").check();
  await guest.getByRole("button", { name: "Continue to pick a time" }).click();
  // The new-person email goes to everyone ticked on the board: both chairs and the assistant.
  await expect
    .poll(async () => (await fakeServices(request)).sent.slice(before).map((mail) => `${mail.to} | ${mail.subject}`).sort())
    .toEqual([
      "dana@e2e.test | New CEO interview request: Leo Lead",
      "dev@e2e.test | New CEO interview request: Leo Lead",
      "drew@e2e.test | New CEO interview request: Leo Lead",
      // And Leo is told his request arrived.
      "leo@example.com | We have your request for a CEO interview",
    ]);
  await guest.context().close();

  await open(page, BOARD);
  await expect(count(page, "New request")).toHaveText("2");
  const gail = card(page, "Gail Guest");
  await expect(gail.locator(".gl-kind")).toHaveText("Guest");
  await expect(gail.locator(".gl-company")).toHaveText("Gail & Sons");
  await expect(gail.locator(".gl-source")).toHaveText("Group meeting page · Chief Executive");
  await expect(gail.locator(".gl-size")).toHaveText("51 to 200 employees · Over $20M");
  await expect(gail.getByRole("link", { name: "Open Gail Guest" })).toHaveText("Open");
  const leo = card(page, "Leo Lead");
  await expect(leo.locator(".gl-kind")).toHaveText("Lead");
  await expect(leo.locator(".gl-source")).toHaveText("Chair page");

  // "Add a person", for someone met another way. Only the name is needed.
  await page.getByRole("button", { name: "Add a person" }).click();
  const dialog = page.getByRole("dialog");
  await expectAccessible(page);
  await dialog.getByRole("button", { name: "Add person" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Nobody was added yet. Check the fields marked below.");
  await expect(dialog.getByText("Enter the person's name.")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await addPerson(page, { name: "Eve Event", kind: "Event", company: "Eventful Inc", stage: "Initial call" });
  await addPerson(page, { name: "Ian Intro", kind: "Introduction", stage: "Information exchange", note: "Asked to meet our banker." });
  await addPerson(page, { name: "Hana Hand", kind: "Lead", company: "Hand Tools", employees: "1 to 10", revenue: "Under $1M" });
  await expect(notice(page, "Hana Hand was added to New request.")).toBeVisible();
  await expect(card(page, "Eve Event").locator(".gl-kind")).toHaveText("Event");
  await expect(card(page, "Ian Intro").locator(".gl-kind")).toHaveText("Introduction");
  await expect(card(page, "Hana Hand").locator(".gl-source")).toHaveText("Added by hand");
  await expect(column(page, "Initial call").locator(".gl-name")).toHaveText(["Eve Event"]);
  await expect(page.locator(".gl-count")).toHaveText(["3", "1", "1", "0", "0", "0", "0", "0"]);
  // The drawn colours for each kind.
  const colours = await page.locator(".gl-kind").evaluateAll((pills) =>
    Object.fromEntries(pills.map((pill) => [pill.textContent, [getComputedStyle(pill).backgroundColor, getComputedStyle(pill).color]])),
  );
  expect(colours).toEqual({
    Guest: ["rgb(253, 241, 214)", "rgb(107, 74, 0)"],
    Lead: ["rgb(225, 238, 246)", "rgb(10, 79, 120)"],
    Event: ["rgb(228, 243, 234)", "rgb(28, 107, 60)"],
    Introduction: ["rgb(233, 238, 242)", "rgb(59, 77, 92)"],
  });
});

/* ------------------------------------------------------------------ moving cards */

test("a card is dragged to another stage with the mouse, and the move is saved and recorded", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const dragged = card(page, "Leo Lead");
  const target = column(page, "Invited to a meeting");
  const from = await dragged.locator(".gl-name").boundingBox();
  const to = await target.boundingBox();

  await page.mouse.move(from!.x + 20, from!.y + 6);
  await page.mouse.down();
  await page.mouse.move(from!.x + 60, from!.y + 40, { steps: 4 });
  // Lifted: it follows the pointer, and the stage under it lights up.
  await expect(dragged).toHaveAttribute("data-lifted", "true");
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 60, { steps: 12 });
  await expect(target).toHaveAttribute("data-hot", "true");
  await page.mouse.up();

  await expect(target.locator(".gl-name")).toHaveText(["Leo Lead"]);
  await expect(count(page, "Invited to a meeting")).toHaveText("1");
  await expect(count(page, "New request")).toHaveText("2");
  await expect(notice(page, "Moved Leo Lead to Invited to a meeting.")).toBeVisible();
  await expect(page.locator("[data-lifted]")).toHaveCount(0);
  await expect(page.locator("[data-hot]")).toHaveCount(0);

  // Saved on the server: it is still there after the page is read again.
  await saved(page);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(column(page, "Invited to a meeting").locator(".gl-name")).toHaveText(["Leo Lead"]);

  // A press that starts on "Open" opens the person rather than lifting the card, and the move is in their history.
  await card(page, "Leo Lead").getByRole("link", { name: "Open Leo Lead" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { level: 2, name: "Leo Lead" })).toBeVisible();
  await expect(dialog.locator(".gl-history-what")).toHaveText(["Moved from New request to Invited to a meeting", "Sent their request. Started in New request"]);
  await expect(dialog.locator(".gl-history-when").first()).toContainText("dana@e2e.test");
  await dialog.getByRole("button", { name: "Close" }).click();

  // Held near the bottom edge, a card makes the page scroll, so stages further down can be reached.
  const stay = card(page, "Hana Hand");
  const box = await stay.locator(".gl-name").boundingBox();
  const height = page.viewportSize()!.height;
  await page.mouse.move(box!.x + 20, box!.y + 6);
  await page.mouse.down();
  await page.mouse.move(box!.x + 30, height - 20, { steps: 8 });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  // Dropped outside every stage, it goes back where it was.
  await page.mouse.move(box!.x + 30, height / 2, { steps: 4 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.move(box!.x + 30, 4, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator("[data-lifted]")).toHaveCount(0);
  await expect(column(page, "New request").locator(".gl-name")).toContainText(["Hana Hand"]);
  await expect(count(page, "New request")).toHaveText("2");
});

test("a card is dragged by its grip on a touch screen", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch: true });
  const page = await context.newPage();
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const touch = await context.newCDPSession(page);
  const point = (x: number, y: number) => [{ x: Math.round(x), y: Math.round(y), id: 1 }];

  const grip = await card(page, "Hana Hand").locator(".gl-handle").boundingBox();
  const target = await column(page, "Initial call").boundingBox();
  const start = { x: grip!.x + grip!.width / 2, y: grip!.y + grip!.height / 2 };
  const end = { x: target!.x + target!.width / 2, y: target!.y + 70 };

  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(start.x, start.y) });
  for (let step = 1; step <= 10; step += 1) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: point(start.x + ((end.x - start.x) * step) / 10, start.y + ((end.y - start.y) * step) / 10),
    });
  }
  await expect(card(page, "Hana Hand")).toHaveAttribute("data-lifted", "true");
  await expect(column(page, "Initial call")).toHaveAttribute("data-hot", "true");
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

  await expect(column(page, "Initial call").locator(".gl-name").filter({ hasText: "Hana Hand" })).toHaveCount(1);
  await expect(count(page, "Initial call")).toHaveText("2");
  await expect(notice(page, "Moved Hana Hand to Initial call.")).toBeVisible();
  // The grip is the part a finger drags; the rest of the card is left for scrolling the page.
  expect(await card(page, "Hana Hand").locator(".gl-handle").evaluate((grip) => getComputedStyle(grip).touchAction)).toBe("none");
  expect(await card(page, "Hana Hand").evaluate((element) => getComputedStyle(element).touchAction)).toBe("auto");
  await saved(page);
  await page.reload();
  await expect(column(page, "Initial call").locator(".gl-name")).toContainText(["Hana Hand"]);
  await context.close();
});

test("a card is moved from the keyboard with its Move to control, which keeps the keyboard's place", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const control = moveControl(page, "Eve Event");
  await expect(control.locator("option")).toHaveText([
    "New request",
    "Move to",
    "Information exchange",
    "Invited to a meeting",
    "Selection interview",
    "Signed member",
    "Holding pattern",
    "Not a fit",
  ]);

  // Reached with the Tab key, straight after the card's Open link.
  await card(page, "Eve Event").getByRole("link", { name: "Open Eve Event" }).focus();
  await page.keyboard.press("Tab");
  await expect(control).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(column(page, "Information exchange").locator(".gl-name")).toContainText(["Eve Event"]);
  await expect(page.getByRole("status").filter({ hasText: "Moved Eve Event to Information exchange." })).toBeVisible();
  await expect(moveControl(page, "Eve Event")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(column(page, "Invited to a meeting").locator(".gl-name")).toContainText(["Eve Event"]);
  await expect(moveControl(page, "Eve Event")).toBeFocused();

  // Chosen from the list, as a screen reader or a mouse would.
  await moveControl(page, "Eve Event").selectOption({ label: "Signed member" });
  await expect(column(page, "Signed member").locator(".gl-name")).toHaveText(["Eve Event"]);
  await saved(page);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(column(page, "Signed member").locator(".gl-name")).toHaveText(["Eve Event"]);
  await expect(page.locator(".gl-count")).toHaveText(["1", "1", "1", "1", "0", "1", "0", "0"]);
});

/* ------------------------------------------------------------------ filters */

test("the board is searched by name or company and narrowed by where people came from and by group", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const names = () => page.locator(".gl-name").allTextContents();
  expect((await names()).sort()).toEqual(["Eve Event", "Gail Guest", "Hana Hand", "Ian Intro", "Leo Lead"]);

  await page.getByLabel("Find a person").fill("gail");
  await expect(page.locator(".gl-name")).toHaveText(["Gail Guest"]);
  await expect(count(page, "New request")).toHaveText("1");
  await expect(column(page, "Signed member").locator(".gl-empty")).toHaveText("No one at this stage matches.");
  await page.getByLabel("Find a person").fill("LOGISTICS");
  await expect(page.locator(".gl-name")).toHaveText(["Leo Lead"]);
  await page.getByLabel("Find a person").fill("");

  await page.getByLabel("Came from").selectOption({ label: "Group meeting pages" });
  await expect(page.locator(".gl-name")).toHaveText(["Gail Guest"]);
  await page.getByLabel("Came from").selectOption({ label: "Chair page" });
  await expect(page.locator(".gl-name")).toHaveText(["Leo Lead"]);
  await page.getByLabel("Came from").selectOption({ label: "Front page" });
  await expect(page.locator(".gl-name")).toHaveCount(0);
  await page.getByLabel("Came from").selectOption({ label: "Every page" });

  // The groups offered are the programs this site's meetings and people belong to.
  await expect(page.getByLabel("Group", { exact: true }).locator("option")).toHaveText(["Every group", "Chief Executive"]);
  await page.getByLabel("Group", { exact: true }).selectOption({ label: "Chief Executive" });
  await expect(page.locator(".gl-name")).toHaveText(["Gail Guest"]);
  await page.getByLabel("Group", { exact: true }).selectOption({ label: "Every group" });
  expect((await names()).sort()).toEqual(["Eve Event", "Gail Guest", "Hana Hand", "Ian Intro", "Leo Lead"]);
});

/* ------------------------------------------------------------------ the person behind Open */

test("Open shows a person's answers, where they came from, their meeting, notes and history, and confirms their seat", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  await card(page, "Gail Guest").getByRole("link", { name: "Open Gail Guest" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { level: 2, name: "Gail Guest" })).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard\/delta\/leads\?person=[0-9a-f-]{36}$/);
  const personUrl = page.url();

  await expect(dialog.locator(".gl-kind")).toHaveText("Guest");
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Their answers", "Where they came from", "The meeting they asked about", "Notes", "History"]);
  const fact = (label: string) => dialog.locator(".gl-facts div").filter({ has: page.locator("dt", { hasText: new RegExp(`^${label}$`) }) }).locator("dd");
  await expect(fact("Email").getByRole("link")).toHaveAttribute("href", "mailto:gail@example.com");
  await expect(fact("Mobile phone")).toHaveText("(404) 555-0111");
  await expect(fact("Company")).toHaveText("Gail & Sons");
  await expect(fact("Title")).toHaveText("President");
  await expect(fact("Number of employees")).toHaveText("51 to 200");
  await expect(fact("Annual revenue")).toHaveText("Over $20M");
  await expect(dialog.locator(".gl-message").first()).toHaveText("I was referred by a member.");
  await expect(fact("Came from")).toHaveText("Group meeting page · Chief Executive");
  await expect(fact("Stage")).toHaveText("New request");
  await expect(fact("Group")).toHaveText("Chief Executive");
  // Dates are shown in the site's time zone.
  await expect(fact("Arrived")).toHaveText(/^[A-Z][a-z]{2} \d{1,2}, \d{4}, \d{1,2}:\d{2} [AP]M$/);
  await expect(dialog.getByRole("link", { name: "Join us as a guest at our next Chief Executive group meeting" })).toHaveAttribute(
    "href",
    /\/dashboard\/delta\/meetings\/[0-9a-f-]{36}$/,
  );
  await expectAccessible(page);

  // A note.
  await expect(dialog.getByRole("button", { name: "Add note" })).toBeDisabled();
  await dialog.getByLabel("Add a note").fill("Called on Tuesday. Wants to visit in person.");
  await dialog.getByRole("button", { name: "Add note" }).click();
  await expect(dialog.locator(".gl-history li").first()).toContainText("Called on Tuesday. Wants to visit in person.");
  await expect(dialog.locator(".gl-history li").first()).toContainText("dana@e2e.test");

  // Seat confirmed for this meeting: one guest seat fewer shows on the public page.
  const seat = dialog.getByRole("switch", { name: "Seat confirmed for this meeting" });
  await expect(seat).not.toBeChecked();
  await seat.click();
  await expect(seat).toBeChecked();
  await expect(dialog.locator(".gl-history-what").first()).toHaveText("Seat confirmed");
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(at("delta", "/meetings/delta-guest-day"));
  await expect(guest.locator('[data-fact="seats"] .mtg-fact-value')).toHaveText("1");
  await seat.click();
  await expect(seat).not.toBeChecked();
  await guest.reload();
  await expect(guest.locator('[data-fact="seats"] .mtg-fact-value')).toHaveText("2");
  await seat.click();
  await expect(seat).toBeChecked();
  await guest.context().close();

  // Move to stage, from the person view.
  await expect(dialog.getByRole("button", { name: "Move", exact: true })).toBeDisabled();
  await dialog.getByLabel("Move to stage").selectOption({ label: "Initial call" });
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("Moved to Initial call.");
  await expect(fact("Stage")).toHaveText("Initial call");
  await expect(dialog.locator(".gl-history-what").first()).toHaveText("Moved from New request to Initial call");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/dashboard\/delta\/leads$/);
  await expect(column(page, "Initial call").locator(".gl-name").filter({ hasText: "Gail Guest" })).toHaveCount(1);

  // A lead has no meeting and no seat to confirm.
  await card(page, "Leo Lead").getByRole("link", { name: "Open Leo Lead" }).click();
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["Their answers", "Where they came from", "Notes", "History"]);
  await expect(dialog.getByRole("switch")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Close" }).click();

  // The link in the new-person email opens the person straight away; on another site's board it opens nobody.
  await page.goto(personUrl);
  await expect(page.getByRole("dialog").getByRole("heading", { level: 2, name: "Gail Guest" })).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "bob@e2e.test");
  await expectNotFound(other, new URL(personUrl).pathname + new URL(personUrl).search);
  await open(other, `/dashboard/bravo/leads${new URL(personUrl).search}`);
  await expect(other.getByRole("heading", { level: 1, name: "Guests & leads" })).toBeVisible();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await expect(other.locator(".gl-card")).toHaveCount(0);
  await other.context().close();
});

/* ------------------------------------------------------------------ your stages */

test("stages are renamed, added, reordered and removed, and a stage with people in it stays", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const message = page.locator(".gl-stage-message");

  // Rename: the column takes the new name as soon as the field is left.
  await page.getByLabel("Stage 2 name").fill("Discovery call");
  await page.getByLabel("Stage 2 name").press("Enter");
  await expect(message).toHaveText("Stage renamed.");
  await expect(page.locator(".gl-col h2").nth(1)).toHaveText("Discovery call");
  await expect(count(page, "Discovery call")).toHaveText("2");

  // Add: the new stage goes in before the last one, ready to be named.
  await page.getByRole("button", { name: "Add a stage" }).click();
  await expect(message).toHaveText("Stage added. Give it a name.");
  await expect(page.getByLabel("Stage 8 name")).toHaveValue("New stage");
  await expect(page.getByLabel("Stage 8 name")).toBeFocused();
  await page.keyboard.type("Second visit");
  await page.keyboard.press("Tab");
  await expect(message).toHaveText("Stage renamed.");
  expect(await stageNames(page)).toEqual([
    "New request",
    "Discovery call",
    "Information exchange",
    "Invited to a meeting",
    "Selection interview",
    "Signed member",
    "Holding pattern",
    "Second visit",
    "Not a fit",
  ]);

  // Reorder from the keyboard: the grip is a button that the arrow keys move.
  const grip = page.getByRole("button", { name: /^Reorder stage 8, Second visit\./ });
  await grip.focus();
  await page.keyboard.press("ArrowUp");
  await expect(message).toHaveText("Stages reordered.");
  await expect(page.getByRole("button", { name: /^Reorder stage 7, Second visit\./ })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: /^Reorder stage 6, Second visit\./ })).toBeFocused();
  await expect(page.locator(".gl-col h2").nth(5)).toHaveText("Second visit");

  // Reorder by dragging the grip.
  const from = await page.getByRole("button", { name: /^Reorder stage 6, Second visit\./ }).boundingBox();
  const to = await page.getByRole("button", { name: /^Reorder stage 3, Information exchange\./ }).boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect(page.locator(".gl-col h2").nth(2)).toHaveText("Second visit");
  expect(await stageInputs(page)).toEqual(await stageNames(page));
  await page.reload();
  await page.waitForLoadState("networkidle");
  expect(await stageNames(page)).toEqual([
    "New request",
    "Discovery call",
    "Second visit",
    "Information exchange",
    "Invited to a meeting",
    "Selection interview",
    "Signed member",
    "Holding pattern",
    "Not a fit",
  ]);

  // Remove: refused, plainly, while people are in the stage; and never for the stage people leave the board from.
  await page.getByRole("button", { name: "Remove stage 2", exact: true }).click();
  await expect(page.locator(".gl-stage-message[role='alert']")).toHaveText("Discovery call has 2 people in it. Move them to another stage first, then remove it.");
  await page.getByRole("button", { name: "Remove stage 9", exact: true }).click();
  await expect(page.locator(".gl-stage-message[role='alert']")).toHaveText(
    "Not a fit is the stage people leave the board from. You can rename it, but it cannot be removed.",
  );
  expect(await stageNames(page)).toHaveLength(9);
  // An empty stage goes.
  await page.getByRole("button", { name: "Remove stage 8", exact: true }).click();
  await expect(message).toHaveText("Stage removed.");
  await expect(page.locator(".gl-col h2")).toHaveCount(8);
  expect(await stageNames(page)).not.toContain("Holding pattern");
  // Once its people are moved, so does one that had people.
  await moveControl(page, "Gail Guest").selectOption({ label: "Second visit" });
  await expect(count(page, "Second visit")).toHaveText("1");
  await moveControl(page, "Hana Hand").selectOption({ label: "Second visit" });
  await expect(count(page, "Second visit")).toHaveText("2");
  await expect(count(page, "Discovery call")).toHaveText("0");
  await saved(page);
  await page.getByRole("button", { name: "Remove stage 2", exact: true }).click();
  await expect(page.locator(".gl-col h2")).toHaveText([
    "New request",
    "Second visit",
    "Information exchange",
    "Invited to a meeting",
    "Selection interview",
    "Signed member",
    "Not a fit",
  ]);
  await expect(message).toHaveText("Stage removed.");
});

/* ------------------------------------------------------------------ not a fit, and leaving the board */

test("someone in Not a fit leaves the board after the set number of days, stays in the records, and can be brought back", async ({ page }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);

  // The flag follows the stage, whatever it is called.
  await page.getByLabel("Stage 7 name").fill("Passed for now");
  await page.getByLabel("Stage 7 name").press("Enter");
  await expect(page.locator(".gl-stage-message")).toHaveText("Stage renamed.");
  await expect(page.getByText("Anyone placed in Passed for now leaves the board 14 days later and stays in your records.")).toBeVisible();
  await expect(page.getByLabel("People in Passed for now leave the board after")).toHaveValue("14");

  await moveControl(page, "Ian Intro").selectOption({ label: "Passed for now" });
  await expect(card(page, "Ian Intro").locator(".gl-leaving")).toHaveText("Leaves the board in 14 days");
  await moveControl(page, "Hana Hand").selectOption({ label: "Passed for now" });
  await expect(count(page, "Passed for now")).toHaveText("2");
  await saved(page);

  // The number of days is the chair's to set.
  const days = page.getByLabel("People in Passed for now leave the board after");
  await days.fill("0");
  await days.press("Enter");
  await expect(page.locator(".gl-stage-message[role='alert']")).toHaveText("Enter 1 day or more.");
  await expect(days).toHaveValue("14");
  await days.fill("21");
  await days.press("Enter");
  await expect(page.locator(".gl-stage-message")).toHaveText("Saved. People leave the board after 21 days.");
  await expect(card(page, "Ian Intro").locator(".gl-leaving")).toHaveText("Leaves the board in 21 days");
  await expect(page.getByText("Anyone placed in Passed for now leaves the board 21 days later and stays in your records.")).toBeVisible();

  // Nobody has left yet.
  const left = page.getByRole("button", { name: /people who have left the board/ });
  await expect(left).toHaveText("See people who have left the board (0)");

  // Eighteen days pass for Ian, twenty-two for Hana. Nothing runs in the background: the board works it out when it is read.
  await sql(`update leads set stage_entered_at = now() - interval '18 days' where name = 'Ian Intro'`);
  await sql(`update leads set stage_entered_at = now() - interval '22 days' where name = 'Hana Hand'`);
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(card(page, "Ian Intro").locator(".gl-leaving")).toHaveText("Leaves the board in 3 days");
  await expect(card(page, "Hana Hand")).toHaveCount(0);
  await expect(count(page, "Passed for now")).toHaveText("1");
  // Hidden, not deleted.
  expect((await sql(`select count(*)::int as people from leads where name = 'Hana Hand'`)).rows[0].people).toBe(1);

  await expect(left).toHaveText("See people who have left the board (1)");
  await left.click();
  const gone = page.locator("#gl-left");
  await expect(gone.getByRole("heading", { level: 2 })).toHaveText("People who have left the board");
  await expect(gone.locator("tbody tr")).toHaveCount(1);
  await expect(gone.locator("tbody tr")).toContainText("Hana Hand");
  await expect(gone.locator("tbody tr")).toContainText("Hand Tools");
  await expect(gone.locator("tbody tr")).toContainText("Added by hand");
  await expectAccessible(page);

  // Their record is whole: opened from the list, it says when they left.
  await gone.getByRole("button", { name: "Open Hana Hand" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/^Left the board on .+\. Still in your records\.$/)).toBeVisible();
  await expect(dialog.locator(".gl-history-what").first()).toHaveText("Moved from Second visit to Passed for now");
  await dialog.getByRole("button", { name: "Close" }).click();

  // Brought back: on the board again, in the first stage, and it is recorded.
  await gone.getByRole("button", { name: "Bring back Hana Hand" }).click();
  await expect(notice(page, "Back on the board, in New request.")).toBeVisible();
  await expect(column(page, "New request").locator(".gl-name")).toContainText(["Hana Hand"]);
  await expect(gone.getByText("Nobody has left the board.")).toBeVisible();
  await expect(page.getByRole("button", { name: /people who have left the board/ })).toHaveText("Hide people who have left the board (0)");
  await card(page, "Hana Hand").getByRole("link", { name: "Open Hana Hand" }).click();
  await expect(dialog.locator(".gl-history-what").first()).toHaveText("Moved from Passed for now to New request");
  await dialog.getByRole("button", { name: "Close" }).click();
});

/* ------------------------------------------------------------------ who is told, and the switch */

test("the new-person email goes to the people ticked, and an assistant can work the whole board", async ({ page, browser, request }) => {
  await signIn(page, "dana@e2e.test");
  await open(page, BOARD);
  const told = page.getByRole("group", { name: "Email when someone new arrives" });
  await told.getByLabel(/Dev Cochair/).uncheck();
  await expect(notice(page, "They will no longer get an email when someone new arrives.")).toBeVisible();
  await told.getByLabel(/drew@e2e\.test/).uncheck();
  await expect(told.getByLabel(/drew@e2e\.test/)).not.toBeChecked();
  await page.waitForLoadState("networkidle");
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(told.getByLabel(/Dana Chair/)).toBeChecked();
  await expect(told.getByLabel(/Dev Cochair/)).not.toBeChecked();
  await expect(told.getByLabel(/drew@e2e\.test/)).not.toBeChecked();

  const before = (await fakeServices(request)).sent.length;
  const guest = await (await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "203.0.113.62" } })).newPage();
  await guest.route("https://booking.example.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Booking</h1>" }));
  await guest.goto(at("delta", "/interview"));
  await guest.waitForLoadState("networkidle");
  await guest.getByLabel("Full name").fill("Lars Later");
  await guest.getByLabel("Email").fill("lars@example.com");
  await guest.getByLabel("Mobile phone").fill("(404) 555-0133");
  await guest.getByLabel("Company").fill("Later Ltd");
  await guest.getByLabel("Title").fill("CEO");
  await guest.getByLabel("Number of employees").selectOption("201 to 500");
  await guest.getByLabel("Annual revenue").selectOption("Over $20M");
  await guest.getByLabel("I agree to be contacted about this call.").check();
  await guest.getByRole("button", { name: "Continue to pick a time" }).click();
  await expect.poll(async () => (await fakeServices(request)).sent.slice(before).map((mail) => mail.to)).toEqual(["dana@e2e.test", "lars@example.com"]);
  await guest.context().close();
  await told.getByLabel(/Dev Cochair/).check();
  await expect(notice(page, "They will get an email when someone new arrives.")).toBeVisible();
  await told.getByLabel(/drew@e2e\.test/).check();
  await page.waitForLoadState("networkidle");

  // The assistant sees the same board and can move people, add notes and edit stages.
  const assistant = await (await browser.newContext()).newPage();
  await signIn(assistant, "drew@e2e.test");
  await open(assistant, BOARD);
  await expect(card(assistant, "Lars Later").locator(".gl-source")).toHaveText("Front page");
  await moveControl(assistant, "Lars Later").selectOption({ label: "Second visit" });
  await expect(column(assistant, "Second visit").locator(".gl-name")).toContainText(["Lars Later"]);
  await card(assistant, "Lars Later").getByRole("link", { name: "Open Lars Later" }).click();
  await expect(assistant.getByRole("dialog").locator(".gl-history-when").first()).toContainText("drew@e2e.test");
  // Team & access is not one of her screens, so its name is not a link for her.
  await assistant.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  await expect(assistant.locator(".gl-who-can a")).toHaveCount(0);
  await assistant.context().close();
});

test("with Guests & leads switched off there is no board, and the interview button goes straight to the booking link", async ({ page, browser, request }) => {
  await switchFeature(browser, "Guests & leads", "delta", false);
  await signIn(page, "dana@e2e.test");
  expect(await sidebarLinks(page)).not.toContain("Guests & leads");
  await expectNotFound(page, BOARD);

  // Step 4's behaviour comes back: no form, straight to the booking link, or the number to call.
  const response = await request.get("/interview", { headers: { "x-site-host": "delta.localhost", "x-edge-secret": "edge-secret-for-e2e" }, maxRedirects: 0 });
  if (response.status() === 307) {
    expect(response.headers().location).toBe("https://booking.example.com/dana");
  } else {
    expect(response.status()).toBe(200);
    const body = await response.text();
    expect(body).toContain("Book a CEO Interview");
    expect(body).toContain("(555) 010-2000");
    expect(body).not.toContain("Continue to pick a time");
  }

  await switchFeature(browser, "Guests & leads", "delta", true);
  await open(page, BOARD);
  // Nothing was lost while it was off.
  await expect(card(page, "Gail Guest")).toBeVisible();
  const back = await request.get("/interview", { headers: { "x-site-host": "delta.localhost", "x-edge-secret": "edge-secret-for-e2e" }, maxRedirects: 0 });
  expect(back.status()).toBe(200);
  expect(await back.text()).toContain("Continue to pick a time");
});

/* ------------------------------------------------------------------ against the drawing */

const PARTS: DesignPart[] = [
  { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
  { name: "edit stages", design: "main header a.btn", built: ".gl-head-actions a.btn", props: ["minHeight", "fontSize", "fontWeight", "color", "backgroundColor", "borderTopLeftRadius", "paddingLeft"] },
  { name: "add a person", design: "main header button.btn", built: ".gl-head-actions .btn-primary", props: ["backgroundColor", "color", "minHeight", "fontSize", "fontWeight"] },
  { name: "lead", design: "main > p", built: ".gl-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
  { name: "find field", design: "#gl-find", built: "#gl-find", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "width"] },
  { name: "came from", design: "#gl-src", built: "#gl-src", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "width", "paddingLeft"] },
  { name: "filter label", design: 'label[for="gl-find"]', built: 'label[for="gl-find"]', props: ["fontSize", "fontWeight", "color", "marginBottom"] },
  { name: "column", design: "[data-stage]", built: ".gl-col", props: ["backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "width", "minWidth"] },
  { name: "column heading", design: "[data-stage] h2", built: ".gl-col h2", props: ["fontSize", "fontWeight", "lineHeight", "color"] },
  { name: "column count", design: "[data-stage] h2 + span", built: ".gl-count", props: ["fontSize", "fontWeight", "color", "backgroundColor", "minWidth", "paddingLeft", "borderTopLeftRadius"] },
  { name: "card", design: "[data-stage] > div:last-child > div", built: ".gl-card", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "boxShadow", "paddingTop", "paddingLeft", "paddingBottom", "cursor", "userSelect", "width"] },
  { name: "kind pill", design: "[data-stage] > div:last-child > div > div:first-child > span:first-child", built: '.gl-card .gl-kind[data-kind="guest"]', props: ["fontSize", "fontWeight", "paddingLeft", "paddingTop", "borderTopLeftRadius", "backgroundColor", "color"] },
  { name: "grip", design: '[title="Drag to move"]', built: ".gl-handle", props: ["width", "height", "color", "touchAction"] },
  { name: "name", design: "[data-stage] > div:last-child > div > div:nth-child(2)", built: ".gl-name", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "company", design: "[data-stage] > div:last-child > div > div:nth-child(3)", built: ".gl-company", props: ["fontSize", "color"] },
  { name: "source", design: "[data-stage] > div:last-child > div > div:nth-child(4)", built: ".gl-source", props: ["fontSize", "lineHeight", "color", "marginTop"] },
  { name: "size", design: "[data-stage] > div:last-child > div > div:nth-child(5)", built: ".gl-size", props: ["fontSize", "lineHeight", "color"] },
  { name: "leaving note", design: '[data-stage="7"] > div:last-child > div > div:nth-child(6)', built: ".gl-leaving", props: ["fontSize", "fontWeight", "color", "marginTop"] },
  { name: "open link", design: '[data-stage] a[href="#person"]', built: ".gl-open", props: ["minHeight", "fontSize", "fontWeight", "color"] },
  { name: "empty stage", design: "[data-stage] > div:last-child > div:last-child", built: ".gl-empty", props: ["paddingTop", "paddingLeft", "borderTopColor", "borderTopStyle", "borderTopLeftRadius", "fontSize", "color", "textAlign"] },
  { name: "stages card", design: "#stages", built: "#stages", props: ["backgroundColor", "borderTopColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "boxShadow", "width"] },
  { name: "card heading", design: "#stages .h2", built: "#stages .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
  { name: "stage row", design: "#stages > div > div", built: ".gl-stage-row", props: ["columnGap", "width", "height"] },
  { name: "stage field", design: "#stages input[type=text]", built: ".gl-stage-row input", props: ["minHeight", "fontSize", "color", "borderTopColor", "borderTopLeftRadius", "width"] },
  { name: "stage grip", design: '[title="Drag to reorder"]', built: ".gl-stage-handle", props: ["color", "cursor", "width"] },
  { name: "remove stage", design: "#stages .iconbtn", built: ".gl-stage-row .iconbtn", props: ["width", "height", "color"] },
  { name: "add a stage", design: "#stages button.btn", built: "#stages button.btn", props: ["minHeight", "fontSize", "fontWeight", "borderTopColor"] },
  { name: "days label", design: 'label[for="sg-days"]', built: 'label[for="sg-days"]', props: ["fontSize", "fontWeight", "color"] },
  { name: "days field", design: "#sg-days", built: "#sg-days", props: ["width", "minHeight"] },
  { name: "who lands here list", design: '[aria-labelledby="wf-h"] ul', built: ".gl-who", props: ["fontSize", "lineHeight", "color", "paddingLeft", "marginTop"] },
  { name: "who lands here kind", design: '[aria-labelledby="wf-h"] strong', built: ".gl-who strong", props: ["color", "fontWeight"] },
  { name: "email choice", design: '[aria-labelledby="em-h"] label', built: ".gl-check", props: ["minHeight", "fontSize", "color", "columnGap"] },
  { name: "email checkbox", design: '[aria-labelledby="em-h"] input', built: ".gl-check input", props: ["width", "height", "marginLeft"] },
  { name: "who can update", design: '[aria-labelledby="wb-h"] p', built: ".gl-who-can", props: ["fontSize", "lineHeight", "color", "marginTop"] },
];

test("matches the design: GuestsLeads.dc.html", async ({ page, browser }) => {
  await signIn(page, "dana@e2e.test");
  // A wide window, so the four columns of the drawing fit beside the sidebar as drawn.
  await open(page, BOARD);
  await expect(page.locator(".gl-leaving")).toHaveCount(1);
  await expectAccessible(page);
  await expectToMatchDesign(page, browser, "GuestsLeads.dc.html", PARTS);
});
