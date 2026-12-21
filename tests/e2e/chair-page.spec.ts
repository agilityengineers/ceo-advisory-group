import { expect, test, type Browser, type Page } from "@playwright/test";
import path from "node:path";
import { E2E_PORT } from "../../playwright.config";
import {
  answered,
  drawnWith,
  expectAccessible,
  expectNoSidewaysScroll,
  expectNotFound,
  expectToMatchDesign,
  expectWithinScreen,
  open,
  phoneAt,
  sidebarLinks,
  signIn,
  type DesignPart,
} from "./helpers";

/**
 * The chair page, end to end: the Chair page screen in the dashboard, the
 * public page at /chair/<page name>, and the links to it from the front page.
 *
 * Everything happens on "echo": chair erin, co-chair eli, assistant ezra,
 * with both chairs shown on a Modern front page. Runs in order; each test
 * builds on the one before, and the last state is what the phone tests see.
 */
test.describe.configure({ mode: "serial" });

const SETUP = "/dashboard/echo/chair-page";
/** A chair site's public address in this test world. */
const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;
const asset = (name: string) => path.resolve("design/assets", name);
const ERIN_VISTAGE = "https://www.vistage.com/chairs/erin.chair";

/** A visitor: a fresh browser with nobody signed in. */
async function visitor(browser: Browser, width = 1440) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  return context.newPage();
}

const choice = (page: Page, name: "A page on my own site" | "The page Vistage provides") =>
  page.getByRole("radio", { name: new RegExp(`^${name}`) });
const saveButton = (page: Page) => page.getByRole("button", { name: "Save", exact: true });
const toggle = (page: Page, name: string) => page.getByRole("switch", { name, exact: true });

async function save(page: Page, message = "Saved. Your chair page is live.") {
  await saveButton(page).click();
  await expect(page.getByRole("status").filter({ hasText: message })).toBeVisible();
  await expect(page.locator(".cp")).toHaveAttribute("data-dirty", "false");
}

async function setToggle(page: Page, name: string, on: boolean) {
  const control = toggle(page, name);
  if ((await control.getAttribute("aria-checked")) !== String(on)) await control.click();
  await expect(control).toHaveAttribute("aria-checked", String(on));
}

async function addGroup(
  page: Page,
  group: { name: string; publicName?: string; type: string; typeName?: string; about?: string; linksTo?: string; ledBy?: string[] },
) {
  await page.getByRole("button", { name: "Add a group" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Add a group" })).toBeVisible();
  await dialog.getByLabel("Vistage group name or number").fill(group.name);
  if (group.publicName) await dialog.getByLabel("Name visitors see").fill(group.publicName);
  await dialog.getByLabel("Type", { exact: true }).selectOption({ label: group.type });
  if (group.typeName) await dialog.getByLabel("Type name").fill(group.typeName);
  if (group.about) await dialog.getByLabel("Who this group is for and when it meets").fill(group.about);
  if (group.linksTo) await dialog.getByLabel("Links to").selectOption({ label: group.linksTo });
  if (group.ledBy) {
    // Every chair starts ticked: untick the ones who do not lead this group.
    for (const box of await dialog.getByRole("group", { name: "Led by" }).getByRole("checkbox").all()) {
      const label = (await box.evaluate((input) => input.closest("label")?.textContent ?? "")).trim();
      if (group.ledBy.some((name) => label.startsWith(name))) await box.check();
      else await box.uncheck();
    }
  }
  await dialog.getByRole("button", { name: "Add group" }).click();
  await expect(dialog).toBeHidden();
}

const groupRows = (page: Page) => page.locator(".cp-groups tbody tr");
const rowTexts = async (page: Page) =>
  groupRows(page).evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll("th, td")].slice(0, 3).map((cell) => (cell.querySelector(".row-title") ?? cell).textContent?.trim())),
  );

/** The chair names on the front page that are links, with where each goes and how it opens. */
const nameLinks = (page: Page, within: string) =>
  page.locator(`${within} a.chair-link`).evaluateAll((links) =>
    links.map((link) => ({
      // The words a visitor sees, without the note for screen readers.
      name: [...link.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(""),
      href: link.getAttribute("href"),
      target: link.getAttribute("target"),
    })),
  );

async function switchFeature(browser: Browser, on: boolean) {
  const admin = await browser.newContext();
  const owner = await admin.newPage();
  await signIn(owner, "owner@e2e.test");
  await open(owner, "/admin/sites");
  const feature = owner.getByRole("switch", { name: "Chair page for echo.localhost" });
  if ((await feature.getAttribute("aria-checked")) !== String(on)) await answered(owner, () => feature.click());
  await expect(feature).toHaveAttribute("aria-checked", String(on));
  await expect(feature).not.toHaveAttribute("data-busy", "true");
  await admin.close();
}

/* ------------------------------------------------------------------ who may open it */

test("the Chair page screen is for the people who may edit this site's chair pages", async ({ page, browser }) => {
  // Each person signs in once, which makes them a member of the site.
  for (const email of ["erin@e2e.test", "eli@e2e.test", "ezra@e2e.test"]) await signIn(page, email);

  // An assistant starts without this screen.
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expectNotFound(page, SETUP);

  // Another site's chair.
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, SETUP);
  await expectNotFound(page, `${SETUP}?chair=anything`);

  // Signed out: sent to sign in.
  await page.context().clearCookies();
  await page.goto(SETUP);
  await expect(page).toHaveURL(/\/sign-in/);

  // The dashboard does not exist on a site's own address.
  const guest = await visitor(browser);
  const response = await guest.goto(at("echo", SETUP));
  expect(response?.status()).toBe(404);
  await guest.context().close();

  // The chair gives the assistant this screen, and the assistant can then open it for either chair.
  await signIn(page, "erin@e2e.test");
  await open(page, "/dashboard/echo/team");
  const grant = page.getByRole("switch", { name: /^Chair page for / });
  await expect(grant).toHaveCount(1);
  await grant.click();
  await expect(grant).toBeChecked();
  await expect(grant).not.toHaveAttribute("data-busy", "true");

  await signIn(page, "ezra@e2e.test");
  expect(await sidebarLinks(page)).toEqual(["Chair page", "Group meeting pages", "Guests & leads"]);
  await open(page, SETUP);
  await expect(page.getByRole("heading", { level: 1, name: "Chair page" })).toBeVisible();
  const editing = page.getByRole("combobox", { name: "Chair you are editing" });
  await expect(editing.locator("option")).toHaveText(["Erin Chair", "Eli Cochair"]);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erin Chair");
  // The assistant still has none of the chair's other screens.
  await expectNotFound(page, "/dashboard/echo/profile");
  await expectNotFound(page, "/dashboard/echo/front-page");
});

/* ------------------------------------------------------------------ the screen, before anything is saved */

test("the screen opens as drawn, and nothing is live until Save", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Chair page" }).click();
  await expect(page).toHaveURL(new RegExp(`${SETUP}$`));
  await expect(page.getByRole("heading", { level: 1, name: "Chair page" })).toBeVisible();
  await expect(page.locator(".page-kicker")).toHaveText("echo.localhost");
  await expect(page.locator(".page-lead")).toHaveText(
    'Wherever your site says "About the chair", it sends people to your chair page. Choose where that goes. With co-chairs, each chair chooses for themselves.',
  );
  // A chair starts on their own page.
  await expect(page.getByRole("combobox", { name: "Chair you are editing" })).toHaveValue(/.+/);
  await expect(page.getByRole("combobox", { name: "Chair you are editing" }).locator("option:checked")).toHaveText("Erin Chair");

  await expect(choice(page, "A page on my own site")).toBeChecked();
  await expect(choice(page, "A page on my own site")).toContainText("Build your chair page here. It lives on your domain and matches the rest of your site.");
  await expect(choice(page, "The page Vistage provides")).toContainText("Send people to your chair page on vistage.com. Nothing to build or keep up to date here.");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "Where your chair page lives",
    "1. About you",
    "2. Experience",
    // The owner's addition: what fills the space beside the story.
    "Picture or video",
    "3. Groups you chair",
    "Page address",
    "Page options",
    // The owner's addition: the page's own design.
    "Page design",
    "Main button",
  ]);
  await expect(page.getByRole("radio", { name: /^Nothing/ })).toBeChecked();
  await expect(page.getByRole("group", { name: "Chair page design" }).getByRole("radio", { name: "Same as my front page" })).toBeChecked();

  // The same fields as the profile, already filled in.
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erin Chair");
  await expect(page.getByLabel("City and state")).toHaveValue("");
  await expect(page.getByText("The same photo is used in the chair bubble on your front page.")).toBeVisible();
  for (const label of ["One line under your name", "Your story", "How you work with members"]) {
    await expect(page.getByLabel(label)).toHaveValue("");
  }
  await expect(page.getByLabel(/^Experience \d$/)).toHaveCount(3);
  await expect(page.getByText("Each group links to its next meeting page, or to the Trusted Advisors page.")).toBeVisible();
  await expect(page.locator(".cp-address-prefix")).toHaveText("echo.localhost/chair/");
  await expect(page.getByLabel("Page name")).toHaveValue("erin-chair");
  await expect(page.getByText("On your own domain, in the same design as the rest of your site.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview page" })).toBeDisabled();
  await expect(page.locator(".cp-option .row-title")).toHaveText(["Video", "A word from a member", "Also link to my Vistage page"]);
  await expect(page.locator(".cp-option .row-note")).toHaveText([
    "A YouTube or Vimeo video of you.",
    "One short quote with the member's name and company.",
    "Adds a My Vistage profile button at the top.",
  ]);
  // The Vistage link that came with the site is already switched on.
  await expect(toggle(page, "Also link to my Vistage page")).toBeChecked();
  await expect(page.getByLabel("Your Vistage page")).toHaveValue(ERIN_VISTAGE);
  await expect(page.getByText("The button at the top and bottom of the page.")).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Main button" }).locator("option")).toHaveText(["Book a CEO interview", "See my next meeting"]);

  // Nothing is live: no page, and the front page names its chairs without a link.
  const guest = await visitor(browser);
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(404);
  await guest.goto(at("echo"));
  await expect(guest.locator(".mo-who-name")).toHaveText("Erin Chair & Eli Cochair");
  await expect(guest.locator("a.chair-link")).toHaveCount(0);
  await guest.context().close();
});

/* ------------------------------------------------------------------ build a page and see it live */

test("a chair builds their page, saves, and it is live at /chair/<page name>", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);

  await page.getByLabel("City and state").fill("Atlanta, GA");
  await page.locator('.cp input[type="file"]').setInputFiles(asset("7415b814eed392b07bcd930c7a993206.jpg"));
  await expect(page.getByRole("status").filter({ hasText: "Save to keep this photo." })).toBeVisible();
  await page.getByLabel("One line under your name").fill("I help founders of growing companies make their hardest decisions.");
  await page.getByLabel("Your story").fill("I ran a manufacturing company for fifteen years.\n\nI chair groups because nobody should lead alone.");
  await page.getByLabel("How you work with members").fill("We meet one-to-one every month, and I hold you to what you said you would do.");

  await page.getByLabel("Experience 1").fill("Chief executive, Acme Manufacturing");
  await page.getByLabel("Experience 2").fill("Certified executive coach");
  await page.getByRole("button", { name: "Add a line" }).click();
  await expect(page.getByLabel(/^Experience \d$/)).toHaveCount(4);
  // The third line is left empty and the fourth filled in: the empty one is dropped.
  await page.getByLabel("Experience 4").fill("Ten years chairing <b>peer</b> groups");

  await expect(page.getByText("No groups yet. Add the groups you chair and they show on your page.")).toBeVisible();
  // The type follows the program: a Trusted Advisor group starts pointed at the Trusted Advisors page.
  await addGroup(page, {
    name: "CEO Peer Group 42",
    publicName: "Atlanta CEO Peer Group",
    type: "Chief Executive",
    about: "For chief executives. Meets the second Tuesday of each month.",
  });
  await addGroup(page, { name: "Advisors 7", type: "Trusted Advisor", about: "For leaders of professional service firms." });
  await addGroup(page, { name: "Women Who Lead", type: "Another type", typeName: "Leadership circle", about: "For women who run companies." });
  // The dashboard names a group by its Vistage name; its form says what visitors see.
  await page.getByRole("button", { name: "Edit Advisors 7" }).click();
  await expect(page.getByRole("dialog").getByText('Left empty, pages say "our Trusted Advisor group".')).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  expect(await rowTexts(page)).toEqual([
    ["CEO Peer Group 42", "Chief Executive", "Next meeting page"],
    ["Advisors 7", "Trusted Advisor", "Trusted Advisors page"],
    ["Women Who Lead", "Leadership circle", "Next meeting page"],
  ]);
  await expect(page.locator(".cp-groups thead th")).toHaveText(["Group", "Type", "Links to", "Edit"]);

  await setToggle(page, "Video", true);
  await page.getByLabel("Your video").fill("https://youtu.be/chairE2E001");
  await setToggle(page, "A word from a member", true);
  await page.getByLabel("Quote").fill("Erin asks the question nobody else in the room will ask.");
  await page.getByLabel("Member's name").fill("Pat Roe");
  await page.getByLabel("Member's title").fill("CEO");
  await page.getByLabel("Member's company").fill("Roe Logistics");

  // Until Save, visitors have nothing.
  await expect(page.locator(".cp")).toHaveAttribute("data-dirty", "true");
  const guest = await visitor(browser);
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(404);

  await save(page);
  // What was stored is what the screen shows: the empty experience line is gone, the video is named.
  await expect(page.getByLabel("Experience 3")).toHaveValue("Ten years chairing <b>peer</b> groups");
  await expect(page.getByText("Sample YouTube video chairE2E001")).toBeVisible();
  await expect(page.getByLabel("Your video")).toHaveValue("https://www.youtube.com/watch?v=chairE2E001");
  await expect(page.getByRole("img", { name: "Your photo" })).toHaveAttribute("src", /^\/files\//);
  const preview = page.getByRole("link", { name: "Preview page" });
  await expect(preview).toHaveAttribute("href", at("echo", "/chair/erin-chair"));
  await expect(preview).toHaveAttribute("target", "_blank");

  // Live, with everything that was typed, as plain text.
  await guest.route("https://www.youtube-nocookie.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>player</p>" }));
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(200);
  await expect(guest).toHaveTitle("Erin Chair, Vistage Chair | Echo CEO Group");
  await expect(guest.locator('meta[name="description"]')).toHaveAttribute("content", "I help founders of growing companies make their hardest decisions.");
  await expect(guest.locator(".chp-eyebrow")).toHaveText("Vistage Chair · Atlanta, GA");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Erin Chair");
  await expect(guest.locator(".chp-tagline")).toHaveText("I help founders of growing companies make their hardest decisions.");
  await expect(guest.getByRole("img", { name: "Erin Chair" })).toHaveAttribute("src", /^\/files\//);
  await expect(guest.getByRole("heading", { level: 2 })).toHaveText(["About Erin", "Groups I chair", "Hear from Erin", "Start with a conversation"]);
  await expect(guest.locator(".chp-story p")).toHaveText([
    "I ran a manufacturing company for fifteen years.",
    "I chair groups because nobody should lead alone.",
    "We meet one-to-one every month, and I hold you to what you said you would do.",
  ]);
  await expect(guest.getByRole("heading", { level: 3, name: "Experience" })).toBeVisible();
  await expect(guest.locator(".chp-experience li")).toHaveText([
    "Chief executive, Acme Manufacturing",
    "Certified executive coach",
    "Ten years chairing <b>peer</b> groups",
  ]);
  await expect(guest.locator(".chp-experience b")).toHaveCount(0);

  const cards = guest.locator(".chp-group");
  await expect(cards.locator(".chp-group-type")).toHaveText(["Chief Executive", "Trusted Advisor", "Leadership circle"]);
  // Visitors read the public name, or the group's type until it has one: never the Vistage name.
  await expect(cards.locator("h3")).toHaveText(["Atlanta CEO Peer Group", "Trusted Advisor group", "Leadership circle group"]);
  const sent = await guest.content();
  for (const internal of ["CEO Peer Group 42", "Advisors 7", "Women Who Lead"]) expect(sent).not.toContain(internal);
  await expect(cards.nth(0).locator("p")).toHaveText("For chief executives. Meets the second Tuesday of each month.");
  // Meeting pages and the Trusted Advisors page are not built yet, so no card links anywhere.
  await expect(cards.locator("a")).toHaveCount(0);

  await expect(guest.locator(".chp-wrap-quote blockquote")).toHaveText("Erin asks the question nobody else in the room will ask.");
  await expect(guest.locator(".chp-wrap-quote figcaption")).toHaveText("Pat Roe, CEO, Roe Logistics");

  // The buttons: the top ones bring the closing section into view, and its button books the interview.
  await expect(guest.locator(".chp-header").getByRole("link", { name: "Book a CEO interview" })).toHaveAttribute("href", "#next");
  await expect(guest.locator(".chp-buttons").getByRole("link", { name: "Book a CEO interview" })).toHaveAttribute("href", "#next");
  await expect(guest.locator("#next").getByRole("link", { name: "Book a CEO interview" })).toHaveAttribute("href", "/interview?from=chair");
  await expect(guest.locator("#next p")).toHaveText(
    "A CEO interview is a conversation about your business and what you want from a peer group. It is how every member starts.",
  );
  const vistage = guest.getByRole("link", { name: "My Vistage profile (opens in a new tab)" });
  await expect(vistage).toHaveAttribute("href", ERIN_VISTAGE);
  await expect(vistage).toHaveAttribute("target", "_blank");
  await expect(guest.locator(".chp-phone")).toHaveAttribute("href", "tel:+15550104000");
  await expect(guest.locator(".chp-brand")).toHaveAttribute("href", "/");
  await expect(guest.locator(".chp-brand")).toContainText("Echo CEO Group");
  await expect(guest.locator(".chp-logo img")).toHaveAttribute("src", "/brand/cag-logo.png");
  await expect(guest.locator(".chp-foot")).toContainText(`© ${new Date().getFullYear()} Echo CEO Group All Rights Reserved.`);
  await expect(guest.locator(".chp-foot a")).toHaveText(["Contact Us", "Terms of Service", "Privacy Policy"]);

  // The video: nothing is asked of the video site until play is pressed.
  const video = guest.locator('[data-section="video"] a.yt');
  await expect(video).toHaveAttribute("href", "https://www.youtube.com/watch?v=chairE2E001");
  await expect(video).toHaveAccessibleName("Play video: Sample YouTube video chairE2E001");
  await expect(video.locator("img")).toHaveAttribute("src", /^\/files\/[0-9a-f-]{36}\/video-chairE2E001\.png$/);
  await expect(guest.locator("iframe")).toHaveCount(0);
  await video.click();
  await expect(guest.locator('[data-section="video"] iframe')).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/chairE2E001?autoplay=1&rel=0");

  // "Book a CEO interview" at the bottom leads to the booking page.
  await guest.goto(at("echo", "/chair/erin-chair"));
  await guest.locator("#next").getByRole("link", { name: "Book a CEO interview" }).click();
  await expect(guest).toHaveURL(at("echo", "/interview?from=chair"));

  // On the front page, Erin's name now leads to her page; Eli has not chosen yet.
  await guest.goto(at("echo"));
  await expect(guest.locator(".mo-who-name")).toHaveText("Erin Chair & Eli Cochair");
  expect(await nameLinks(guest, ".mo-who-name")).toEqual([{ name: "Erin Chair", href: "/chair/erin-chair", target: null }]);
  expect(await nameLinks(guest, '[data-section="cochairs"]')).toEqual([{ name: "Erin Chair", href: "/chair/erin-chair", target: null }]);
  await guest.locator(".mo-who-name a.chair-link").click();
  await expect(guest).toHaveURL(at("echo", "/chair/erin-chair"));
  // The preview of the front page sits on the app's address, so it links to the real page.
  await page.goto("/preview/echo");
  expect(await nameLinks(page, ".mo-who-name")).toEqual([{ name: "Erin Chair", href: at("echo", "/chair/erin-chair"), target: null }]);
  await guest.context().close();
});

test("name, city and photo are the same fields as on Profile & integrations", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, "/dashboard/echo/profile");
  // What was saved on Chair page is here.
  await expect(page.getByLabel("City and state")).toHaveValue("Atlanta, GA");
  await expect(page.getByRole("img", { name: "Your photo" })).toHaveAttribute("src", /^\/files\//);

  // Changed here...
  await page.getByLabel("City and state").fill("Savannah, GA");
  await page.getByLabel("Last name").fill("Chairwell");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  // ...it is changed on Chair page and on the live page.
  await page.getByRole("link", { name: "Edit your Chair page" }).click();
  await expect(page).toHaveURL(new RegExp(`${SETUP}$`));
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erin Chairwell");
  await expect(page.getByLabel("City and state")).toHaveValue("Savannah, GA");
  const guest = await visitor(browser);
  await guest.goto(at("echo", "/chair/erin-chair"));
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Erin Chairwell");
  await expect(guest.locator(".chp-eyebrow")).toHaveText("Vistage Chair · Savannah, GA");

  // And changed on Chair page, it is changed on the profile and the front page.
  await page.getByLabel("Name", { exact: true }).fill("Erin Chair");
  await page.getByLabel("City and state").fill("Atlanta, GA");
  await save(page);
  await open(page, "/dashboard/echo/profile");
  await expect(page.getByLabel("First name")).toHaveValue("Erin");
  await expect(page.getByLabel("Last name")).toHaveValue("Chair");
  await expect(page.getByLabel("City and state")).toHaveValue("Atlanta, GA");
  await guest.goto(at("echo"));
  await expect(guest.locator(".mo-who-name")).toHaveText("Erin Chair & Eli Cochair");
  await expect(guest.locator(".mo-bubble img")).toHaveCount(1);
  await guest.context().close();
});

/* ------------------------------------------------------------------ rules on the screen */

test("what cannot be saved is said in plain words, and nothing typed is lost", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  const pageName = page.getByLabel("Page name");

  await pageName.fill("Erin Chair!");
  // The field keeps to lowercase as it is typed.
  await expect(pageName).toHaveValue("erin chair!");
  await page.getByLabel("Name", { exact: true }).fill("");
  await page.getByLabel("One line under your name").fill("A line that must not be lost.");
  await saveButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet. Check the fields marked below." })).toBeVisible();
  await expect(page.locator("#cp-slug-error")).toHaveText("Use lowercase letters, numbers and hyphens only, starting and ending with a letter or number.");
  await expect(pageName).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#cp-name-error")).toHaveText("Enter your name. It is the heading of your page.");
  await expect(page.getByLabel("One line under your name")).toHaveValue("A line that must not be lost.");

  await pageName.fill("");
  await page.getByLabel("Name", { exact: true }).fill("Erin Chair");
  await saveButton(page).click();
  await expect(page.locator("#cp-slug-error")).toHaveText("Enter a page name, such as your own name.");

  // A video link that is not a video.
  await pageName.fill("erin-chair");
  await page.getByLabel("Your video").fill("https://example.com/me.mp4");
  await saveButton(page).click();
  await expect(page.locator("#op-video-error")).toHaveText("That is not a YouTube or Vimeo link we can read. Paste the video's link or its embed code.");

  // A Vistage link that is not a web link.
  await page.getByLabel("Your video").fill("https://www.youtube.com/watch?v=chairE2E001");
  await page.getByLabel("Your Vistage page").fill("javascript:alert(1)");
  await saveButton(page).click();
  await expect(page.locator("#op-vurl-error")).toHaveText("Enter the full link, such as https://www.vistage.com/chairs/you.");

  // Nothing above reached visitors.
  const guest = await visitor(browser);
  await guest.goto(at("echo", "/chair/erin-chair"));
  await expect(guest.locator(".chp-tagline")).toHaveText("I help founders of growing companies make their hardest decisions.");
  await guest.context().close();

  // Put right, it saves.
  await page.getByLabel("Your Vistage page").fill(ERIN_VISTAGE);
  await page.getByLabel("One line under your name").fill("I help founders of growing companies make their hardest decisions.");
  await save(page);
});

test("groups are added, edited and removed", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  await expect(groupRows(page)).toHaveCount(3);

  // Edit: a new name, a type of the chair's own, and where it links.
  await page.getByRole("button", { name: "Edit CEO Peer Group 42" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Edit group" })).toBeVisible();
  await expect(dialog.getByLabel("Group name")).toHaveValue("CEO Peer Group 42");
  await expect(dialog.getByLabel("Type", { exact: true }).locator("option")).toHaveText([
    "Chief Executive",
    "Small Business",
    "Trusted Advisor",
    "Key Executive",
    "Advancing Leader",
    "Emerging Leader",
    "Vistage Inside",
    "Another type",
  ]);
  await expect(dialog.getByLabel("Links to").locator("option")).toHaveText(["Next meeting page", "Trusted Advisors page"]);
  await dialog.getByLabel("Group name").fill("CEO Group 4200");
  await dialog.getByLabel("Type", { exact: true }).selectOption({ label: "Small Business" });
  await dialog.getByRole("button", { name: "Keep changes" }).click();
  await expect(dialog).toBeHidden();

  // Cancel leaves a group as it was. So does Escape.
  await page.getByRole("button", { name: "Edit Advisors 7" }).click();
  await dialog.getByLabel("Group name").fill("Changed my mind");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.getByRole("button", { name: "Edit Advisors 7" }).click();
  await dialog.getByLabel("Group name").fill("Changed my mind again");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // A new group is led by every chair of the site, and needs at least one before it can be added.
  await page.getByRole("button", { name: "Add a group" }).click();
  const ledBy = dialog.getByRole("group", { name: "Led by" }).getByRole("checkbox");
  await expect(ledBy.first()).toBeChecked();
  await expect(dialog.getByRole("button", { name: "Add group" })).toBeEnabled();
  for (const box of await ledBy.all()) await box.uncheck();
  await expect(dialog.getByRole("button", { name: "Add group" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // Remove.
  await page.getByRole("button", { name: "Remove Women Who Lead" }).click();
  expect(await rowTexts(page)).toEqual([
    ["CEO Group 4200", "Small Business", "Next meeting page"],
    ["Advisors 7", "Trusted Advisor", "Trusted Advisors page"],
  ]);

  // Visitors still see the three groups until Save.
  const guest = await visitor(browser);
  await guest.goto(at("echo", "/chair/erin-chair"));
  await expect(guest.locator(".chp-group h3")).toHaveText(["Atlanta CEO Peer Group", "Trusted Advisor group", "Leadership circle group"]);

  await save(page);
  expect(await rowTexts(page)).toEqual([
    ["CEO Group 4200", "Small Business", "Next meeting page"],
    ["Advisors 7", "Trusted Advisor", "Trusted Advisors page"],
  ]);
  await guest.reload();
  // The public name stays the chair's choice; the Vistage name changed only on the dashboard.
  await expect(guest.locator(".chp-group h3")).toHaveText(["Atlanta CEO Peer Group", "Trusted Advisor group"]);
  await expect(guest.locator(".chp-group-type")).toHaveText(["Small Business", "Trusted Advisor"]);

  // With every group removed, the section goes too.
  await page.getByRole("button", { name: "Remove CEO Group 4200" }).click();
  await page.getByRole("button", { name: "Remove Advisors 7" }).click();
  await save(page);
  await guest.reload();
  await expect(guest.getByRole("heading", { name: "Groups I chair" })).toHaveCount(0);
  await expect(guest.locator('[data-section="groups"]')).toHaveCount(0);

  // The three drawn groups go back for the tests that follow.
  await addGroup(page, { name: "CEO Peer Group 42", type: "Chief Executive", about: "For chief executives. Meets the second Tuesday of each month." });
  await addGroup(page, { name: "Advisors 7", type: "Trusted Advisor", about: "For leaders of professional service firms." });
  await addGroup(page, { name: "Women Who Lead", type: "Another type", typeName: "Leadership circle", about: "For women who run companies." });
  await save(page);
  await guest.reload();
  await expect(guest.locator(".chp-group")).toHaveCount(3);
  await guest.context().close();
});

test("page options switch their parts of the page on and off", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  const guest = await visitor(browser);
  await guest.goto(at("echo", "/chair/erin-chair"));
  await expect(guest.locator("[data-section]")).toHaveCount(6);

  // Each switch shows its fields only while it is on.
  await setToggle(page, "Video", false);
  await expect(page.getByLabel("Your video")).toHaveCount(0);
  await setToggle(page, "A word from a member", false);
  await expect(page.getByLabel("Quote")).toHaveCount(0);
  await setToggle(page, "Also link to my Vistage page", false);
  await expect(page.getByLabel("Your Vistage page")).toHaveCount(0);
  await save(page);

  await guest.reload();
  expect(await guest.locator("[data-section]").evaluateAll((all) => all.map((s) => (s as HTMLElement).dataset.section))).toEqual(["hero", "about", "groups", "next"]);
  await expect(guest.getByRole("link", { name: /My Vistage profile/ })).toHaveCount(0);

  // Back on: what was typed before is still there.
  await setToggle(page, "Video", true);
  await expect(page.getByLabel("Your video")).toHaveValue("https://www.youtube.com/watch?v=chairE2E001");
  await setToggle(page, "A word from a member", true);
  await expect(page.getByLabel("Quote")).toHaveValue("Erin asks the question nobody else in the room will ask.");
  await setToggle(page, "Also link to my Vistage page", true);
  await expect(page.getByLabel("Your Vistage page")).toHaveValue(ERIN_VISTAGE);

  // The switches work from the keyboard.
  await toggle(page, "Video").focus();
  await page.keyboard.press("Space");
  await expect(toggle(page, "Video")).not.toBeChecked();
  await page.keyboard.press("Enter");
  await expect(toggle(page, "Video")).toBeChecked();

  // "See my next meeting" is offered, and says what happens until there is a meeting page.
  await page.getByRole("combobox", { name: "Main button" }).selectOption({ label: "See my next meeting" });
  await expect(page.getByText("Until you have a meeting page to send people to, the button books a CEO interview.")).toBeVisible();
  await save(page);
  await expect(page.getByRole("combobox", { name: "Main button" })).toHaveValue("meeting");
  await guest.reload();
  await expect(guest.locator("[data-section]")).toHaveCount(6);
  await expect(guest.locator(".chp-buttons").getByRole("link", { name: "Book a CEO interview" })).toHaveAttribute("href", "#next");
  await expect(guest.getByRole("link", { name: "See my next meeting" })).toHaveCount(0);

  await page.getByRole("combobox", { name: "Main button" }).selectOption({ label: "Book a CEO interview" });
  await save(page);
  await guest.context().close();
});

/* ------------------------------------------------------------------ co-chairs */

test("co-chairs each have their own page, and neither can take the other's page name", async ({ page, browser }) => {
  // The co-chair opens the screen on their own page.
  await signIn(page, "eli@e2e.test");
  await open(page, SETUP);
  const editing = page.getByRole("combobox", { name: "Chair you are editing" });
  await expect(editing.locator("option:checked")).toHaveText("Eli Cochair");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Eli Cochair");
  await expect(page.getByLabel("Page name")).toHaveValue("eli-cochair");
  await expect(page.getByRole("button", { name: "Preview page" })).toBeDisabled();
  // Eli came without a Vistage link, so its button starts off.
  await expect(toggle(page, "Also link to my Vistage page")).not.toBeChecked();
  // A co-chair who joins later leads every group the site already has: Erin can untick them on a group.
  await page.getByRole("button", { name: "Edit CEO Peer Group 42" }).first().click();
  const ledBy = page.getByRole("dialog").getByRole("group", { name: "Led by" });
  await expect(ledBy.getByRole("checkbox", { name: /Erin Chair/ })).toBeChecked();
  await expect(ledBy.getByRole("checkbox", { name: /Eli Cochair/ })).toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

  // Erin's page name is taken.
  await page.getByLabel("Page name").fill("erin-chair");
  await page.getByLabel("One line under your name").fill("I work with second-generation owners.");
  await saveButton(page).click();
  await expect(page.locator("#cp-slug-error")).toHaveText("Another chair on this site already uses that page name. Choose another.");

  await page.getByLabel("Page name").fill("eli");
  await page.getByLabel("City and state").fill("Macon, GA");
  await addGroup(page, { name: "Key Leaders 9", type: "Another type", typeName: "Key Executive", ledBy: ["Eli Cochair"] });
  await save(page);
  await expect(page.getByRole("link", { name: "Preview page" })).toHaveAttribute("href", at("echo", "/chair/eli"));

  // Two pages, each with its own chair, words and groups.
  const guest = await visitor(browser);
  await guest.goto(at("echo", "/chair/eli"));
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Eli Cochair");
  await expect(guest.locator(".chp-eyebrow")).toHaveText("Vistage Chair · Macon, GA");
  await expect(guest.locator(".chp-tagline")).toHaveText("I work with second-generation owners.");
  // Eli's page lists every group Eli leads, by the names visitors see: the shared ones, and the one Eli leads alone, last.
  await expect(guest.locator(".chp-group h3").last()).toHaveText("Key Executive group");
  await expect(guest.locator(".chp-phone")).toHaveAttribute("href", "tel:+15550105000");
  // No photo, no story, no video, no quote: those parts are simply not there.
  expect(await guest.locator("[data-section]").evaluateAll((all) => all.map((s) => (s as HTMLElement).dataset.section))).toEqual(["hero", "groups", "next"]);
  await expect(guest.locator(".chp-photo")).toHaveCount(0);
  await guest.goto(at("echo", "/chair/erin-chair"));
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Erin Chair");
  // Erin does not lead Eli's own group, so her page leaves it out.
  await expect(guest.locator(".chp-group h3")).toHaveText(["Chief Executive group", "Trusted Advisor group", "Leadership circle group"]);

  // On the front page each name leads to that chair's own page.
  await guest.goto(at("echo"));
  const both = [
    { name: "Erin Chair", href: "/chair/erin-chair", target: null },
    { name: "Eli Cochair", href: "/chair/eli", target: null },
  ];
  expect(await nameLinks(guest, ".mo-who-name")).toEqual(both);
  expect(await nameLinks(guest, '[data-section="cochairs"]')).toEqual(both);

  // Either chair can open the other's page from the choice at the top, and it holds that chair's own choices.
  await editing.selectOption({ label: "Erin Chair" });
  await expect(page).toHaveURL(/\/dashboard\/echo\/chair-page\?chair=/);
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erin Chair");
  await expect(page.getByLabel("Page name")).toHaveValue("erin-chair");
  await expect(groupRows(page)).toHaveCount(3);
  // And Erin cannot take Eli's.
  await page.getByLabel("Page name").fill("eli");
  await saveButton(page).click();
  await expect(page.locator("#cp-slug-error")).toHaveText("Another chair on this site already uses that page name. Choose another.");
  await guest.context().close();
});

test("changing chair with unsaved changes asks first", async ({ page }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  const editing = page.getByRole("combobox", { name: "Chair you are editing" });
  await page.getByLabel("One line under your name").fill("Not saved");

  let asked = "";
  page.once("dialog", (dialog) => {
    asked = dialog.message();
    void dialog.dismiss();
  });
  await editing.selectOption({ label: "Eli Cochair" });
  expect(asked).toBe("You have changes that are not saved. Leave them and switch chair?");
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Erin Chair");
  await expect(page.getByLabel("One line under your name")).toHaveValue("Not saved");

  page.once("dialog", (dialog) => void dialog.accept());
  await editing.selectOption({ label: "Eli Cochair" });
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Eli Cochair");
  await expect(page.getByLabel("One line under your name")).toHaveValue("I work with second-generation owners.");
});

/* ------------------------------------------------------------------ the page Vistage provides */

test("with the Vistage page chosen, the page here is gone and the links open Vistage in a new tab", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  const guest = await visitor(browser);
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(200);

  await choice(page, "The page Vistage provides").click();
  await expect(choice(page, "The page Vistage provides")).toBeChecked();
  // The build-your-page cards give way to the one Vistage card, as drawn.
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Where your chair page lives", "Your Vistage page"]);
  await expect(page.getByLabel("Link to the page Vistage provides for you")).toHaveValue(ERIN_VISTAGE);
  await expect(page.getByText("Paste the address of your chair page on vistage.com.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Where this link is used" })).toBeVisible();
  await expect(page.locator(".cp-used li")).toHaveText([
    "The chair section of your front page.",
    '"Your host" on group meeting pages and event pages.',
    "Industry landing pages, speaker pages and the Trusted Advisors page.",
  ]);
  await expect(page.getByText("The link opens in a new tab, so visitors keep your site open.")).toBeVisible();
  // The choice works from the keyboard, like a pair of radio buttons.
  await page.keyboard.press("ArrowLeft");
  await expect(choice(page, "A page on my own site")).toBeChecked();
  await page.keyboard.press("ArrowRight");
  await expect(choice(page, "The page Vistage provides")).toBeChecked();

  // Not saved yet: the page is still there.
  expect((await guest.reload())?.status()).toBe(200);

  await page.getByLabel("Link to the page Vistage provides for you").fill("www.vistage.com/chairs/erin.chair");
  await save(page, "Saved. Your site now sends people to your Vistage page.");
  await expect(choice(page, "The page Vistage provides")).toBeChecked();
  await expect(page.getByLabel("Link to the page Vistage provides for you")).toHaveValue(ERIN_VISTAGE);

  // The page is gone...
  expect((await guest.reload())?.status()).toBe(404);
  await expect(guest.getByRole("heading", { name: "Page not found" })).toBeVisible();
  // ...and Erin's name opens her Vistage page in a new tab, while Eli's still leads to his own page.
  await guest.goto(at("echo"));
  const links = [
    { name: "Erin Chair", href: ERIN_VISTAGE, target: "_blank" },
    { name: "Eli Cochair", href: "/chair/eli", target: null },
  ];
  expect(await nameLinks(guest, ".mo-who-name")).toEqual(links);
  expect(await nameLinks(guest, '[data-section="cochairs"]')).toEqual(links);
  const erin = guest.locator(".mo-who-name").getByRole("link", { name: "Erin Chair (opens in a new tab)" });
  await expect(erin).toHaveAttribute("rel", "noopener");
  await guest.context().route("https://www.vistage.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Vistage</h1>" }));
  const [tab] = await Promise.all([guest.context().waitForEvent("page"), erin.click()]);
  await expect(tab).toHaveURL(ERIN_VISTAGE);
  // The visitor's own tab stays on the site.
  await expect(guest).toHaveURL(at("echo"));
  await tab.close();

  // With no link given there is nothing to point at, so the name is plain text again.
  await page.getByLabel("Link to the page Vistage provides for you").fill("");
  await save(page, "Saved. Add the link to your Vistage page so your site can send people to it.");
  await guest.reload();
  expect(await nameLinks(guest, ".mo-who-name")).toEqual([links[1]]);
  await expect(guest.locator(".mo-who-name")).toHaveText("Erin Chair & Eli Cochair");

  // Back to a page on her own site: everything she built is still there.
  await page.getByLabel("Link to the page Vistage provides for you").fill(ERIN_VISTAGE);
  await save(page, "Saved. Your site now sends people to your Vistage page.");
  await choice(page, "A page on my own site").click();
  await expect(page.getByLabel("One line under your name")).toHaveValue("I help founders of growing companies make their hardest decisions.");
  await expect(groupRows(page)).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Preview page" })).toBeDisabled();
  await save(page);
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(200);
  await expect(guest.locator("[data-section]")).toHaveCount(6);
  await guest.goto(at("echo"));
  expect(await nameLinks(guest, ".mo-who-name")).toEqual([{ name: "Erin Chair", href: "/chair/erin-chair", target: null }, links[1]]);
  await guest.context().close();
});

/* ------------------------------------------------------------------ the feature switch, and other sites */

test("with Chair page switched off there is no screen, no page and no link; back on, everything returns", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  await page.getByLabel("One line under your name").fill("Typed while the feature was being switched off.");

  await switchFeature(browser, false);

  // A Save from a screen that was already open is refused by the server.
  await saveButton(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "You do not have access to do that." })).toBeVisible();

  const guest = await visitor(browser);
  for (const pathname of ["/chair/erin-chair", "/chair/eli"]) {
    expect((await guest.goto(at("echo", pathname)))?.status(), pathname).toBe(404);
  }
  await guest.goto(at("echo"));
  await expect(guest.locator(".mo-who-name")).toHaveText("Erin Chair & Eli Cochair");
  await expect(guest.locator("a.chair-link")).toHaveCount(0);

  page.once("dialog", (dialog) => void dialog.accept());
  await expectNotFound(page, SETUP);
  await page.goto("/dashboard/echo/profile");
  await expect(page.getByRole("navigation", { name: "Dashboard" }).getByRole("link", { name: "Chair page" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Edit your Chair page" })).toHaveCount(0);
  // The assistant who was given the screen loses it too.
  await signIn(page, "ezra@e2e.test");
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expectNotFound(page, SETUP);

  await switchFeature(browser, true);
  expect((await guest.goto(at("echo", "/chair/erin-chair")))?.status()).toBe(200);
  // What was refused was not saved.
  await expect(guest.locator(".chp-tagline")).toHaveText("I help founders of growing companies make their hardest decisions.");
  await guest.goto(at("echo"));
  await expect(guest.locator(".mo-who-name a.chair-link")).toHaveCount(2);
  await signIn(page, "erin@e2e.test");
  await open(page, SETUP);
  await expect(page.getByRole("heading", { level: 1, name: "Chair page" })).toBeVisible();
  await guest.context().close();
});

test("a chair page answers only on its own site's address", async ({ browser, request }) => {
  const guest = await visitor(browser);
  for (const address of [at("delta", "/chair/erin-chair"), at("clarence-williams", "/chair/eli"), at("alpha", "/chair/erin-chair")]) {
    expect((await guest.goto(address))?.status(), address).toBe(404);
  }
  // Addresses that are not a page name are simply not found.
  for (const pathname of ["/chair", "/chair/", "/chair/Erin-Chair", "/chair/erin-chair/extra", "/chair/erin_chair", "/chair/nobody"]) {
    expect((await guest.goto(at("echo", pathname)))?.status(), pathname).toBe(404);
  }
  // Not on the app's own address either.
  expect((await request.get("/chair/erin-chair")).status()).toBe(404);
  await guest.context().close();
});

/* ------------------------------------------------------------------ accessibility and the design */

test.describe("accessibility: WCAG AA", () => {
  test("the Chair page screen, with either choice and with the group form open", async ({ page }) => {
    await signIn(page, "erin@e2e.test");
    await open(page, SETUP);
    await expectAccessible(page);

    await page.getByRole("button", { name: "Edit Advisors 7" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectAccessible(page);
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // With refusals showing.
    await page.getByLabel("Page name").fill("");
    await saveButton(page).click();
    await expect(page.locator("#cp-slug-error")).toBeVisible();
    await expectAccessible(page);

    await choice(page, "The page Vistage provides").click();
    await expect(page.getByRole("heading", { name: "Your Vistage page" })).toBeVisible();
    await expectAccessible(page);
  });

  test("the chair page, in each template's colours", async ({ page, browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("echo", "/chair/erin-chair"));
    await expect(guest.locator(".chp")).toHaveAttribute("data-template", "modern");
    await expectAccessible(guest);
    // The sparse page of a chair who has filled in little.
    await guest.goto(at("echo", "/chair/eli"));
    await expectAccessible(guest);

    // The site changes template: the chair page follows it.
    await signIn(page, "erin@e2e.test");
    for (const template of ["Midnight", "Classic (original)", "Modern"]) {
      await open(page, "/dashboard/echo/front-page");
      await page.getByRole("radio", { name: template, exact: true }).check();
      await expect(page.locator(".fp-state")).toHaveAttribute("data-saving", "false");
      await page.getByRole("button", { name: "Publish changes" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Published. This is now what visitors see." })).toBeVisible();

      await guest.goto(at("echo", "/chair/erin-chair"));
      await expect(guest.locator(".chp")).toHaveAttribute("data-template", template === "Midnight" ? "midnight" : template === "Modern" ? "modern" : "classic");
      await expectAccessible(guest);
      const background = await guest.locator(".chp").evaluate((element) => getComputedStyle(element).backgroundColor);
      expect(background).toBe(template === "Midnight" ? "rgb(10, 26, 41)" : "rgb(255, 255, 255)");

      // The front page in this template links each chair's name too.
      await guest.goto(at("echo"));
      await expect(guest.locator("a.chair-link").first()).toBeVisible();
      // Classic keeps the colours of the original page, which the front page tests record as drawn.
      if (template !== "Classic (original)") await expectAccessible(guest);
    }
    await guest.context().close();
  });

  test("everything on the chair page can be reached and used from the keyboard", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("echo", "/chair/erin-chair"));
    const reached: string[] = [];
    for (let presses = 0; presses < 10; presses += 1) {
      await guest.keyboard.press("Tab");
      const name = await guest.evaluate(() => {
        const element = document.activeElement as HTMLElement | null;
        return element && element !== document.body ? (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim() : "";
      });
      if (name) reached.push(name);
    }
    expect(reached).toEqual([
      "Echo CEO Group",
      "(555) 010-4000",
      "Book a CEO interview",
      "Book a CEO interview",
      "My Vistage profile (opens in a new tab)",
      "Play video: Sample YouTube video chairE2E001",
      "Book a CEO interview",
      "Contact Us",
      "Terms of Service",
      "Privacy Policy",
    ]);
    // Every link is at least 44 pixels tall where it is a button or stands alone.
    for (const selector of [".chp-btn", ".chp-phone"]) {
      for (const box of await guest.locator(selector).evaluateAll((all) => all.map((element) => element.getBoundingClientRect().height))) {
        expect(box, selector).toBeGreaterThanOrEqual(44);
      }
    }
    await guest.context().close();
  });
});

test.describe("matches the design", () => {
  const TYPE = ["fontSize", "fontWeight", "lineHeight", "color", "letterSpacing"];
  const BUTTON = ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "borderTopColor", "fontSize", "fontWeight", "paddingLeft", "columnGap", "width", "height"];
  const FIELD = ["minHeight", "paddingLeft", "paddingTop", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "fontSize", "color"];

  test("ChairPageSetup.dc.html: a page on my own site", async ({ page, browser }) => {
    await signIn(page, "erin@e2e.test");
    await open(page, SETUP);
    // The drawing shows three experience lines, three groups and every option on.
    await expect(page.getByLabel(/^Experience \d$/)).toHaveCount(3);
    await expect(groupRows(page)).toHaveCount(3);
    for (const name of ["Video", "A word from a member", "Also link to my Vistage page"]) await expect(toggle(page, name)).toBeChecked();

    const parts: DesignPart[] = [
      { name: "main area", design: "main", built: ".dash-main", props: ["paddingTop", "paddingLeft", "paddingRight", "width"] },
      { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
      { name: "lead", design: "main > p", built: ".page-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth", "height"] },
      { name: "header actions", design: "main header > div:last-child", built: ".cp-head-actions", props: ["columnGap", "display", "alignItems"] },
      { name: "chair choice", design: "main header select", built: ".cp-head-actions select", props: FIELD },
      { name: "Save button", design: "main header .btn", built: ".cp-head-actions .btn-primary", props: BUTTON },
      { name: "current sidebar link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color"] },
      { name: "first card", design: "section.card", built: "section.card", props: ["marginTop", "backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow", "width", "height"] },
      { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
      { name: "choices", design: 'section.card [role="group"]', built: ".cp-choices", props: ["marginTop", "columnGap", "rowGap", "display", "flexWrap"] },
      { name: "chosen choice", design: 'button[aria-pressed="true"]', built: '.cp-choices .choice[aria-checked="true"]', props: ["paddingTop", "paddingLeft", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "columnGap", "textAlign", "width", "height"] },
      { name: "other choice", design: 'button[aria-pressed="false"]', built: '.cp-choices .choice[aria-checked="false"]', props: ["paddingTop", "paddingLeft", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "backgroundColor", "width", "height"] },
      { name: "chosen dot", design: 'button[aria-pressed="true"] > span:first-child', built: '.cp-choices .choice[aria-checked="true"] .choice-dot', props: ["width", "height", "borderTopWidth", "borderTopColor", "marginTop", "backgroundColor"] },
      { name: "other dot", design: 'button[aria-pressed="false"] > span:first-child', built: '.cp-choices .choice[aria-checked="false"] .choice-dot', props: ["width", "height", "borderTopWidth", "borderTopColor"] },
      { name: "choice title", design: "button[aria-pressed] > span:last-child > span:first-child", built: ".cp-choices .choice-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "choice note", design: "button[aria-pressed] > span:last-child > span:last-child", built: ".cp-choices .choice-note", props: ["fontSize", "lineHeight", "color", "marginTop"] },
      { name: "main column", design: "main > div > div > div:first-child", built: ".col-main", props: ["rowGap", "width"] },
      { name: "side column", design: "main > div > div > div:last-child", built: ".col-side", props: ["rowGap", "width"] },
      { name: "columns", design: "main > div > div", built: ".cols", props: ["columnGap", "rowGap", "alignItems"] },
      { name: "columns block", design: "main > div", built: ".cols", props: ["marginTop"] },
      { name: "label", design: ".lbl", built: ".lbl", props: ["fontSize", "fontWeight", "color", "marginBottom"] },
      { name: "about fields", design: "#ab-h + div", built: ".cp-fields", props: ["marginTop", "columnGap", "rowGap"] },
      { name: "name field", design: "#cp-name", built: "#cp-name", props: [...FIELD, "width", "height"] },
      { name: "city field", design: "#cp-city", built: "#cp-city", props: [...FIELD, "width", "height"] },
      { name: "photo", design: "#ab-h + div > div:nth-child(3) > div:last-child > div:first-child", built: ".cp-photo", props: ["width", "height", "borderTopWidth", "borderTopColor", "borderTopLeftRadius"] },
      { name: "photo row", design: "#ab-h + div > div:nth-child(3) > div:last-child", built: ".cp-photo-row", props: ["columnGap", "alignItems"] },
      { name: "upload button", design: "#ab-h + div button.btn", built: ".cp-photo-row .btn", props: BUTTON },
      { name: "photo note", design: "#ab-h + div > div:nth-child(3) > div:last-child > span", built: ".cp-photo-help", props: ["fontSize", "color"] },
      { name: "one line field", design: "#cp-line", built: "#cp-line", props: [...FIELD, "width", "height"] },
      { name: "story field", design: "#cp-story", built: "#cp-story", props: [...FIELD, "width", "height", "resize"] },
      // Taller than drawn by the two help lines under the story fields (the owner's addition), so only its width is compared.
      { name: "about card", design: 'section[aria-labelledby="ab-h"]', built: 'section[aria-labelledby="ab-h"]', props: ["width"] },
      { name: "experience lines", design: "#ex-h + div", built: ".cp-lines", props: ["marginTop", "rowGap", "flexDirection", "width"] },
      { name: "experience line", design: '[aria-label="Experience 1"]', built: '[aria-label="Experience 1"]', props: [...FIELD, "width", "height"] },
      { name: "Add a line", design: "#ex-h + div button", built: ".cp-lines button", props: BUTTON },
      { name: "experience card", design: 'section[aria-labelledby="ex-h"]', built: 'section[aria-labelledby="ex-h"]', props: ["width", "height"] },
      { name: "groups head", design: 'section[aria-labelledby="gp-h"] > div:first-child', built: ".cp-card-head", props: ["alignItems", "justifyContent", "columnGap"] },
      { name: "Add a group", design: 'section[aria-labelledby="gp-h"] > div:first-child > button', built: ".cp-card-head > button", props: BUTTON },
      { name: "help text", design: 'section[aria-labelledby="gp-h"] .help', built: 'section[aria-labelledby="gp-h"] .help', props: ["fontSize", "color", "lineHeight", "marginTop"] },
      { name: "groups table", design: "table.t", built: ".cp-groups", props: ["minWidth", "width", "height", "borderTopColor", "borderTopLeftRadius"] },
      { name: "table heading", design: ".t thead th", built: ".cp-groups thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
      { name: "Edit heading", design: ".t thead th:last-child", built: ".cp-groups thead th:last-child", props: ["textAlign"] },
      { name: "group row", design: ".t tbody tr", built: ".cp-groups tbody tr", props: ["height"] },
      { name: "group name", design: ".t tbody th div", built: ".cp-groups .row-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "group type", design: ".t tbody td div", built: ".cp-groups .cell-text", props: ["fontSize", "color"] },
      { name: "row buttons", design: ".t tbody td:last-child > div", built: ".cp-row-actions", props: ["justifyContent", "columnGap"] },
      { name: "edit button", design: ".t .iconbtn", built: ".cp-groups .iconbtn", props: ["width", "height", "color", "borderTopLeftRadius", "backgroundColor"] },
      { name: "address row", design: "#pa-h + div", built: ".cp-address", props: ["marginTop", "columnGap", "alignItems"] },
      { name: "address prefix", design: "#pa-h + div > span", built: ".cp-address-prefix", props: ["fontSize", "color"] },
      { name: "page name field", design: '[aria-label="Page name"]', built: '[aria-label="Page name"]', props: [...FIELD, "flexGrow", "flexBasis", "height"] },
      { name: "Preview page", design: 'section[aria-labelledby="pa-h"] a.btn', built: 'section[aria-labelledby="pa-h"] a.btn', props: BUTTON },
      { name: "options", design: "#op-h + div", built: ".cp-options", props: ["marginTop", "width"] },
      { name: "option row", design: "#op-h + div > div", built: ".cp-option", props: ["paddingTop", "paddingBottom", "columnGap", "alignItems", "borderBottomColor", "borderBottomWidth", "height"] },
      { name: "last option row", design: "#op-h + div > div:last-child", built: ".cp-option:last-child", props: ["borderBottomWidth"] },
      { name: "option name", design: "#op-h + div > div > div > div:first-child", built: ".cp-option .row-title", props: ["fontSize", "fontWeight", "color"] },
      { name: "option note", design: "#op-h + div > div > div > div:last-child", built: ".cp-option .row-note", props: ["fontSize", "lineHeight", "color"] },
      { name: "switch target", design: ".sw", built: ".sw", props: ["width", "height"] },
      { name: "switch track", design: ".sw > span", built: ".sw-track", props: ["width", "height", "borderTopLeftRadius", "backgroundColor"] },
      { name: "switch knob", design: ".sw > span > span", built: ".sw-knob", props: ["width", "height", "backgroundColor", "top", "left"] },
      { name: "Vistage link field", design: "#op-vurl", built: "#op-vurl", props: [...FIELD, "width", "height"] },
      { name: "main button choice", design: '[aria-label="Main button"]', built: '[aria-label="Main button"]', props: [...FIELD, "width", "height"] },
      { name: "main button card", design: 'section[aria-labelledby="ct-h"]', built: 'section[aria-labelledby="ct-h"]', props: ["width", "height"] },
    ];
    await expectToMatchDesign(page, browser, "ChairPageSetup.dc.html", parts);
    expect(await drawnWith(page, ".page-title")).toEqual(["Open Sans"]);
  });

  test("ChairPageSetup.dc.html: the page Vistage provides", async ({ page, browser }) => {
    await signIn(page, "erin@e2e.test");
    await open(page, SETUP);
    await choice(page, "The page Vistage provides").click();
    await expect(page.getByRole("heading", { name: "Your Vistage page" })).toBeVisible();

    const card = 'section[aria-labelledby="vl-h"]';
    const parts: DesignPart[] = [
      { name: "chosen choice", design: 'button[aria-pressed="true"]', built: '.cp-choices .choice[aria-checked="true"]', props: ["borderTopColor", "backgroundColor", "width", "height"] },
      { name: "other choice", design: 'button[aria-pressed="false"]', built: '.cp-choices .choice[aria-checked="false"]', props: ["borderTopColor", "backgroundColor", "width", "height"] },
      { name: "Vistage card", design: card, built: card, props: ["display", "marginTop", "maxWidth", "width", "height", "paddingTop", "paddingLeft", "backgroundColor"] },
      { name: "link label", design: `${card} .lbl`, built: `${card} .lbl`, props: ["fontSize", "fontWeight", "color", "marginBottom"] },
      { name: "link field", design: "#vl-url", built: "#vl-url", props: [...FIELD, "width", "height"] },
      { name: "help text", design: `${card} .help`, built: `${card} .help`, props: ["fontSize", "color", "lineHeight", "marginTop"] },
      { name: "used heading", design: `${card} h3`, built: `${card} h3`, props: ["fontSize", "fontWeight", "color", "marginTop", "marginBottom"] },
      { name: "used list", design: `${card} ul`, built: `${card} ul`, props: ["paddingLeft", "fontSize", "lineHeight", "color", "marginTop", "height"] },
      { name: "last help text", design: `${card} .help:last-child`, built: `${card} .help:last-child`, props: ["marginTop"] },
    ];
    await expectToMatchDesign(page, browser, "ChairPageSetup.dc.html", parts, "main h1", async (design) => {
      await design.getByRole("button", { name: /The page Vistage provides/ }).click();
      await design.getByRole("heading", { name: "Your Vistage page" }).waitFor();
    });
    // The build-your-page cards are not there at all, as in the drawing.
    await expect(page.locator(".cols")).toHaveCount(0);
  });

  test("ChairPage.dc.html: the chair page", async ({ browser }) => {
    const guest = await visitor(browser);
    await guest.goto(at("echo", "/chair/erin-chair"));
    // The drawing shows every part: photo, three groups, the video, the quote and the Vistage button.
    expect(await guest.locator("[data-section]").evaluateAll((all) => all.map((s) => (s as HTMLElement).dataset.section))).toEqual([
      "hero",
      "about",
      "groups",
      "video",
      "quote",
      "next",
    ]);
    await expect(guest.locator(".chp-group")).toHaveCount(3);
    await expect(guest.locator(".chp-experience li")).toHaveCount(3);

    const about = "section:nth-of-type(2)";
    const groups = "section:nth-of-type(3)";
    const quote = 'section:not(#next) > .wrap[style*="860px"]';
    const parts: DesignPart[] = [
      { name: "page", design: ".sc-host > div", built: ".chp", props: ["backgroundColor", "color"] },
      { name: "wrap", design: ".wrap", built: ".chp-wrap", props: ["width", "paddingLeft"] },
      { name: "hero picture", design: ".sec-hero", built: ".chp-band", props: ["backgroundPositionX", "backgroundPositionY", "backgroundSize", "backgroundRepeat", "color"] },
      { name: "hero tint", design: ".sec-hero > div:first-child", built: ".chp-tint", props: ["backgroundImage"] },
      { name: "header", design: "header", built: ".chp-header", props: ["paddingTop", "paddingBottom", "borderBottomColor", "borderBottomWidth", "width", "height", "columnGap"] },
      { name: "site name", design: "header > a > span", built: ".chp-brand-name", props: TYPE },
      { name: "brand", design: "header > a", built: ".chp-brand", props: ["columnGap", "color", "textDecorationLine"] },
      { name: "header logo", design: "header img", built: ".chp-logo img", props: ["height", "filter"] },
      { name: "header actions", design: "header > div", built: ".chp-head-actions", props: ["columnGap", "alignItems"] },
      { name: "header phone", design: 'header a[href^="tel:"]', built: ".chp-phone", props: [...TYPE, "minHeight", "textDecorationLine"] },
      { name: "header button", design: "header a.btn", built: ".chp-header .chp-btn", props: [...TYPE, "backgroundColor", "minHeight", "paddingLeft", "paddingTop", "borderTopLeftRadius", "width", "height"] },
      // The owner made the photo smaller and the hero tighter than drawn: the photo's own column, a smaller gap and less padding.
      { name: "hero grid", design: ".sec-hero .g2", built: ".chp-hero-grid", props: ["alignItems"] },
      { name: "eyebrow", design: ".sec-hero .g2 > div:first-child > div:first-child", built: ".chp-eyebrow", props: [...TYPE, "backgroundColor", "paddingTop", "paddingLeft", "borderTopLeftRadius", "textTransform", "display", "height"] },
      { name: "name", design: "h1.h1", built: ".chp-h1", props: [...TYPE, "marginTop", "height"] },
      { name: "one line", design: ".sec-hero .g2 p", built: ".chp-tagline", props: [...TYPE, "marginTop", "maxWidth"] },
      { name: "hero buttons", design: ".sec-hero .g2 > div:first-child > div:last-child", built: ".chp-buttons", props: ["marginTop", "columnGap", "rowGap", "flexWrap"] },
      { name: "main button", design: '.sec-hero .g2 a.btn[href="#next"]', built: ".chp-buttons .chp-btn-accent", props: [...TYPE, "backgroundColor", "minHeight", "paddingLeft", "paddingTop", "borderTopLeftRadius", "columnGap", "width", "height"] },
      { name: "Vistage button", design: 'a[href="#vistage-profile"]', built: ".chp-btn-outline", props: [...TYPE, "backgroundColor", "borderTopWidth", "borderTopColor", "borderTopLeftRadius", "minHeight", "width", "height"] },
      // The square photo, smaller and tighter than drawn (the owner's change): only its place and its gold edge are as drawn.
      { name: "photo column", design: ".sec-hero .g2 > div:last-child", built: ".chp-photo-col", props: ["justifySelf"] },
      { name: "photo frame", design: ".sec-hero .g2 > div:last-child > div", built: ".chp-photo", props: ["borderTopColor"] },
      { name: "about section", design: about, built: '[data-section="about"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
      { name: "about wrap", design: `${about} .wrap`, built: ".chp-wrap-about", props: ["maxWidth", "width"] },
      { name: "accent bar", design: `${about} .wrap > div:first-child`, built: '[data-section="about"] .chp-bar', props: ["width", "height", "backgroundColor", "borderTopLeftRadius", "marginLeft"] },
      { name: "section heading", design: `${about} h2`, built: '[data-section="about"] .chp-h2', props: [...TYPE, "marginTop", "textAlign", "height"] },
      // The owner's changes to About: both columns run the full height, so a picture beside the story can fill the space,
      // and the story reads at a line height of 1.6 instead of the drawn 1.7. Everything else is as drawn.
      { name: "about grid", design: `${about} .g2`, built: ".chp-about", props: ["marginTop", "gridTemplateColumns", "columnGap"] },
      { name: "story", design: `${about} .g2 p`, built: ".chp-story p", props: [...TYPE.filter((prop) => prop !== "lineHeight"), "marginTop"] },
      { name: "story, next paragraph", design: `${about} .g2 p:nth-child(2)`, built: ".chp-story p:nth-child(2)", props: [...TYPE.filter((prop) => prop !== "lineHeight"), "marginTop"] },
      { name: "experience box", design: `${about} .g2 > div:last-child`, built: ".chp-experience", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopLeftRadius", "width", "height"] },
      { name: "experience heading", design: `${about} h3`, built: ".chp-experience h3", props: [...TYPE, "marginTop", "marginBottom"] },
      { name: "experience list", design: `${about} ul`, built: ".chp-experience ul", props: ["marginTop", "rowGap", "paddingLeft", "listStyleType"] },
      { name: "experience line", design: `${about} li`, built: ".chp-experience li", props: [...TYPE, "columnGap", "alignItems", "height"] },
      { name: "tick", design: `${about} li > span:first-child`, built: ".chp-check", props: ["width", "height", "backgroundColor", "color", "borderTopLeftRadius"] },
      { name: "groups section", design: groups, built: '[data-section="groups"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
      { name: "groups heading", design: `${groups} h2`, built: '[data-section="groups"] .chp-h2', props: [...TYPE, "marginTop", "textAlign"] },
      { name: "group cards", design: ".g3", built: ".chp-groups", props: ["marginTop", "gridTemplateColumns", "columnGap", "alignItems"] },
      { name: "group card", design: ".g3 > div", built: ".chp-group", props: ["paddingTop", "paddingLeft", "paddingBottom", "backgroundColor", "borderTopColor", "borderTopWidth", "borderTopLeftRadius", "boxShadow", "width", "flexDirection"] },
      { name: "group card bar", design: ".g3 > div > div:first-child", built: ".chp-group-bar", props: ["width", "height", "backgroundColor", "borderTopLeftRadius"] },
      { name: "group type", design: ".g3 > div > div:nth-child(2)", built: ".chp-group-type", props: [...TYPE, "marginTop", "textTransform"] },
      { name: "group name", design: ".g3 h3", built: ".chp-group h3", props: [...TYPE, "marginTop"] },
      { name: "group words", design: ".g3 p", built: ".chp-group p", props: [...TYPE, "marginTop"] },
      { name: "video wrap", design: '.wrap:has(> a[href="#video"])', built: ".chp-wrap-video", props: ["maxWidth", "width"] },
      { name: "video heading", design: '.wrap:has(> a[href="#video"]) h2', built: '[data-section="video"] .chp-h2', props: [...TYPE, "marginTop", "textAlign"] },
      { name: "video", design: 'a[href="#video"]', built: ".chp-video", props: ["marginTop", "borderTopLeftRadius", "boxShadow", "width", "height"] },
      { name: "play button", design: 'a[href="#video"] svg', built: ".chp-video .yt-accent svg", props: ["width", "height"] },
      { name: "quote section", design: `section:has(> .wrap[style*="860px"]):not(#next)`, built: '[data-section="quote"]', props: ["paddingTop", "paddingBottom", "backgroundColor"] },
      { name: "quote wrap", design: quote, built: ".chp-wrap-quote", props: ["maxWidth", "width", "textAlign"] },
      { name: "quote", design: `${quote} p`, built: ".chp-wrap-quote blockquote p", props: [...TYPE, "marginTop", "marginBottom", "height"] },
      { name: "quote name", design: `${quote} > div`, built: ".chp-wrap-quote figcaption", props: ["fontSize", "color", "marginTop"] },
      { name: "closing", design: "#next .wrap", built: ".chp-next", props: ["maxWidth", "paddingTop", "paddingBottom", "textAlign", "width", "height"] },
      { name: "closing tint", design: "#next > div:first-child", built: "#next .chp-tint", props: ["backgroundImage"] },
      { name: "closing heading", design: "#next h2", built: ".chp-next h2", props: [...TYPE, "marginTop"] },
      { name: "closing words", design: "#next p", built: ".chp-next p", props: [...TYPE, "marginTop", "maxWidth", "height"] },
      { name: "closing button", design: "#next a.btn", built: ".chp-next .chp-btn", props: [...TYPE, "backgroundColor", "marginTop", "minHeight", "borderTopLeftRadius", "width", "height"] },
      { name: "footer", design: "footer", built: ".chp-foot", props: ["backgroundColor", "color", "fontSize", "lineHeight", "textAlign", "paddingTop", "paddingLeft", "paddingBottom"] },
      { name: "footer link", design: "footer a", built: ".chp-foot a", props: ["color", "textDecorationLine"] },
    ];
    await expectToMatchDesign(guest, browser, "ChairPage.dc.html", parts, "footer");
    expect(await drawnWith(guest, ".chp-h1")).toEqual(["Open Sans"]);
    await guest.context().close();
  });
});

/** The Chair page screen and the public chair pages on a phone, and at 390 pixels wide, as the tests above leave them. */
for (const width of [412, 390]) {
  test.describe(`at ${width} pixels wide`, () => {
    test.use(phoneAt(width));

    test("the Chair page screen stacks into one column, and its group form fits", async ({ page }) => {
      await signIn(page, "erin@e2e.test");
      await open(page, "/dashboard/echo/chair-page");
      await expect(page.getByRole("heading", { level: 1, name: "Chair page" })).toBeVisible();
      await expectNoSidewaysScroll(page);

      // One column: the two choices, the fields and the cards sit under one another.
      const own = await page.getByRole("radio", { name: /^A page on my own site/ }).boundingBox();
      const vistage = await page.getByRole("radio", { name: /^The page Vistage provides/ }).boundingBox();
      expect(vistage!.y).toBeGreaterThan(own!.y + own!.height - 1);
      const name = await page.getByLabel("Name", { exact: true }).boundingBox();
      const city = await page.getByLabel("City and state").boundingBox();
      expect(city!.y).toBeGreaterThan(name!.y + name!.height - 1);
      const groups = await page.locator("#gp-h").boundingBox();
      const address = await page.locator("#pa-h").boundingBox();
      expect(address!.y).toBeGreaterThan(groups!.y);
      expect(Math.abs(address!.x - groups!.x)).toBeLessThan(2);
      // The groups table scrolls inside its card.
      expect(await page.locator(".cp .t-scroll").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);

      for (const button of ["Save", "Upload a photo", "Add a line", "Add a group", "Edit Advisors 7", "Remove Advisors 7"]) {
        const box = await page.getByRole("button", { name: button, exact: true }).boundingBox();
        expect(box!.height, button).toBeGreaterThanOrEqual(44);
        expect(box!.width, button).toBeGreaterThanOrEqual(44);
      }
      expect((await page.getByRole("link", { name: "Preview page" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
      // A design is chosen by its whole card, snapshot and name together, as on Front page: the card is the target.
      const radios = page.locator('[role="radio"], input[type="radio"]:not(.dz-option input)');
      for (const control of [...(await page.getByRole("switch").all()), ...(await radios.all()), ...(await page.locator(".dz-option").all()), ...(await page.locator(".cp .field").all())]) {
        const box = await control.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
      }

      // The group form opens within the screen.
      await page.getByRole("button", { name: "Add a group" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByLabel("Group name")).toBeVisible();
      const sheet = await dialog.boundingBox();
      expect(sheet!.x).toBeGreaterThanOrEqual(0);
      expect(sheet!.x + sheet!.width).toBeLessThanOrEqual(width);
      await expectNoSidewaysScroll(page);
      await dialog.getByRole("button", { name: "Cancel" }).click();

      // The other choice.
      await page.getByRole("radio", { name: /^The page Vistage provides/ }).click();
      await expect(page.getByLabel("Link to the page Vistage provides for you")).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".cp-vistage, .cp-vistage .field, .cp-used li");
    });

    test("the chair page folds to one column with nothing cut off", async ({ page }) => {
      await page.goto(at("echo", "/chair/erin-chair"));
      await expect(page.getByRole("heading", { level: 1, name: "Erin Chair" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(
        page,
        ".chp h1, .chp h2, .chp h3, .chp p, .chp li, .chp img, .chp-btn, .chp-eyebrow, .chp-phone, .chp-brand, .chp-photo, .chp-experience, .chp-group, .chp-video, .chp-wrap-quote, .chp-foot",
      );

      // One column: the photo under the words, the experience under the story, the groups under one another.
      const buttons = await page.locator(".chp-buttons").boundingBox();
      const photo = await page.locator(".chp-photo").boundingBox();
      expect(photo!.y).toBeGreaterThan(buttons!.y + buttons!.height - 1);
      const story = await page.locator(".chp-story").boundingBox();
      const experience = await page.locator(".chp-experience").boundingBox();
      expect(experience!.y).toBeGreaterThan(story!.y + story!.height - 1);
      const cards = await page.locator(".chp-group").evaluateAll((items) => items.map((item) => Math.round(item.getBoundingClientRect().left)));
      expect(cards).toHaveLength(3);
      expect(new Set(cards).size).toBe(1);
      // As drawn, the name is set smaller on a narrow screen.
      expect(await page.locator(".chp-h1").evaluate((element) => getComputedStyle(element).fontSize)).toBe("34px");

      for (const button of await page.locator(".chp-btn, .chp-phone").all()) {
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      // The top button brings the booking section into view.
      await page.locator(".chp-buttons").getByRole("link", { name: "Book a CEO interview" }).click();
      await expect(page.locator("#next").getByRole("link", { name: "Book a CEO interview" })).toBeInViewport();

      // A page with little on it, and the front page that links to both.
      await page.goto(at("echo", "/chair/eli"));
      await expect(page.getByRole("heading", { level: 1, name: "Eli Cochair" })).toBeVisible();
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".chp h1, .chp h2, .chp h3, .chp p, .chp-btn, .chp-group, .chp-foot");
      await page.goto(at("echo"));
      await expect(page.locator(".mo-who-name a.chair-link")).toHaveCount(2);
      await expectNoSidewaysScroll(page);
      await expectWithinScreen(page, ".mo-who, .mo-who-name, .mo-chair");
    });
  });
}
