import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { E2E_ENV, E2E_PORT } from "../../playwright.config";
import { answered, expectAccessible, fakeServices, open, signIn } from "./helpers";

/**
 * The CEO interview form at /interview, end to end: an information
 * exchange whose goal is a 15-minute call. Sending it puts a lead on the
 * board, tells the team, and hands the visitor to the chair's booking link.
 *
 * "golf" has one chair with a Calendly booking link, on a Midnight front
 * page; "hotel" has one chair with no booking link. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

async function visitor(browser: Browser, options: { address?: string; scripts?: boolean } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    javaScriptEnabled: options.scripts ?? true,
    extraHTTPHeaders: options.address ? { "x-forwarded-for": options.address } : undefined,
  });
  return context.newPage();
}

async function fill(page: Page, name: string, email: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mobile phone").fill("(404) 555-0150");
  await page.getByLabel("Company").fill("Lead & Co");
  await page.getByLabel("Title").fill("President");
  await page.getByLabel("Number of employees").selectOption("51 to 200");
  await page.getByLabel("Annual revenue").selectOption("$5M to $20M");
  await page.getByLabel(/What would you like to get from the call/).fill("How the group handles succession.");
  await page.getByLabel("I agree to be contacted about this call.").check();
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

test("the page is framed as an information exchange that ends in a 15-minute call", async ({ page, browser }) => {
  // The chairs sign in once, which makes them members of their sites.
  for (const email of ["gus@e2e.test", "hal@e2e.test"]) await signIn(page, email);

  const guest = await visitor(browser);
  await guest.goto(at("hotel", "/interview"));
  await expect(guest).toHaveTitle("Start with a 15-minute call | Hotel Peer Group");
  await expect(guest.locator('meta[name="robots"]')).toHaveAttribute("content", "noindex");
  await expect(guest.getByRole("heading", { level: 1 })).toHaveText("Start with a 15-minute call");
  await expect(guest.locator(".sp-text").first()).toHaveText(
    "Think of this as an information exchange. Tell us a little about you and your business, and you will hear how the group works. The call takes 15 minutes. At the end we decide together whether a full CEO interview makes sense.",
  );
  await expect(guest.locator(".iv-steps li")).toHaveText(["1Tell us about you", "2Pick a time for a 15-minute call", "3Decide together on a full CEO interview"]);
  await expect(guest.locator(".iv-form label.iv-label")).toHaveText([
    "Full name",
    "Email",
    "Mobile phone",
    "Company",
    "Title",
    "Number of employees",
    "Annual revenue",
    "What would you like to get from the call? (optional)",
  ]);
  // The same ranges as the meeting form.
  await expect(guest.getByLabel("Number of employees").locator("option")).toHaveText(["Select a range", "1 to 10", "11 to 50", "51 to 200", "201 to 500", "Over 500"]);
  await expect(guest.getByLabel("Annual revenue").locator("option")).toHaveText(["Select a range", "Under $1M", "$1M to $4M", "$5M to $20M", "Over $20M"]);
  await expect(guest.getByLabel("I agree to be contacted about this call.")).not.toBeChecked();
  await expect(guest.getByRole("button", { name: "Continue to pick a time" })).toBeVisible();
  // It wears the site's own frame and footer.
  await expect(guest.locator(".sp-brand")).toHaveText("Hotel Peer Group");
  await expect(guest.locator(".sp-foot a")).toHaveText(["Contact Us", "Terms of Service", "Privacy Policy", "Login"]);
  await expectAccessible(guest);

  // On a Midnight site too.
  await guest.goto(at("golf", "/interview"));
  await expect(guest.locator(".sp")).toHaveAttribute("data-template", "midnight");
  await expectAccessible(guest);

  // Every booking button on the front page leads here.
  await guest.goto(at("hotel"));
  for (const link of await guest.getByRole("link", { name: /Book a CEO Interview/ }).all()) await expect(link).toHaveAttribute("href", "/interview");
  await guest.context().close();
});

test("with no booking link, a good request is received and the chair will be in touch", async ({ page, browser, request }) => {
  const before = (await fakeServices(request)).sent.length;
  const guest = await visitor(browser, { address: "203.0.113.41" });
  await guest.goto(at("hotel", "/interview?from=chair"));
  await guest.waitForLoadState("networkidle");

  // Everything is checked on the server, and what was typed is kept.
  await guest.getByLabel("Full name").fill("Lena Lead");
  await guest.getByLabel("Mobile phone").fill("12");
  await guest.getByRole("button", { name: "Continue to pick a time" }).click();
  await expect(guest.locator('p[role="alert"]')).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await expect(guest.locator(".iv-field-error")).toHaveText([
    "Enter your email address.",
    "Enter a phone number with its area code.",
    "Enter your company.",
    "Enter your title.",
    "Choose the number of employees.",
    "Choose the annual revenue.",
    "Tick the box to agree to be contacted. We cannot take your request without it.",
  ]);
  await expect(guest.getByLabel("Full name")).toHaveValue("Lena Lead");
  await expect(guest.getByLabel("Email")).toHaveAttribute("aria-invalid", "true");
  await expectAccessible(guest);

  await fill(guest, "Lena Lead", "lena@example.com");
  await guest.getByRole("button", { name: "Continue to pick a time" }).click();
  await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  await expect(guest.locator(".iv-thanks p")).toHaveText("Hal Chair will be in touch to set up a 15-minute call.");
  await expect(guest).toHaveURL(at("hotel", "/interview?from=chair"));
  await expectAccessible(guest);

  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.map((mail) => [mail.to, mail.from, mail.subject])).toEqual([
    ["hal@e2e.test", "noreply@localhost", "New CEO interview request: Lena Lead"],
    // Lena is told too, in the chair's name, and nothing she typed is sent back to her.
    ["lena@example.com", "noreply@localhost", "We have your request for a CEO interview"],
  ]);
  expect(sent[1].text).toContain("Hello Lena,");
  expect(sent[1].text).toContain("will be in touch to set up a 15-minute call.");

  // On the board: a lead, in the first stage, from the chair page.
  await signIn(page, "hal@e2e.test");
  await open(page, "/dashboard/hotel/leads");
  const card = page.locator(".gl-col").first().locator(".gl-card").filter({ hasText: "Lena Lead" });
  await expect(card.locator(".gl-kind")).toHaveText("Lead");
  await expect(card.locator(".gl-company")).toHaveText("Lead & Co");
  await expect(card.locator(".gl-source")).toHaveText("Chair page");
  await expect(card.locator(".gl-size")).toHaveText("51 to 200 employees · $5M to $20M");
  await card.getByRole("link", { name: "Open Lena Lead" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(".gl-message").first()).toHaveText("How the group handles succession.");
  await expect(dialog.locator(".gl-history-what")).toHaveText(["Sent their request. Started in New request"]);
  await guest.context().close();
});

test("with a Calendly booking link, the visitor goes on to pick a time with their name and email filled in", async ({ page, browser, request }) => {
  const before = (await fakeServices(request)).sent.length;
  const guest = await visitor(browser, { address: "203.0.113.42" });
  // Calendly itself is never called: the test answers in its place and looks at the address asked for.
  await guest.route("https://calendly.com/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Pick a time</h1>" }));
  await guest.goto(at("golf", "/interview"));
  await guest.waitForLoadState("networkidle");
  await fill(guest, "Carl O'Lead", "carl+ceo@example.com");
  await guest.getByRole("button", { name: "Continue to pick a time" }).click();

  await expect(guest.getByRole("heading", { name: "Pick a time" })).toBeVisible();
  const landed = new URL(guest.url());
  expect(`${landed.origin}${landed.pathname}`).toBe("https://calendly.com/gus-chair/15-minute-call");
  expect(landed.searchParams.get("name")).toBe("Carl O'Lead");
  expect(landed.searchParams.get("email")).toBe("carl+ceo@example.com");

  // The lead was on the board, and the chair told, before the visitor left for the booking page.
  const sent = (await fakeServices(request)).sent.slice(before);
  expect(sent.filter((mail) => mail.to === "gus@e2e.test").map((mail) => [mail.to, mail.subject])).toEqual([["gus@e2e.test", "New CEO interview request: Carl O'Lead"]]);
  // His confirmation carries the chair's booking page, in case he closed it.
  const thanks = sent.find((mail) => mail.subject === "We have your request for a CEO interview");
  expect(thanks?.text).toContain("If you have not chosen a time yet, you can choose one here:");
  await signIn(page, "gus@e2e.test");
  await open(page, "/dashboard/golf/leads");
  const card = page.locator(".gl-col").first().locator(".gl-card").filter({ hasText: "Carl O'Lead" });
  await expect(card.locator(".gl-kind")).toHaveText("Lead");
  await expect(card.locator(".gl-source")).toHaveText("Front page");
  await guest.context().close();

  // The preview shows the form to the chair, and says where it hands off.
  await page.goto("/preview/golf/interview");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Start with a 15-minute call");
  await expect(page.locator(".iv-preview")).toContainText("On your site, a visitor who sends this form goes on to your booking link:");
  await expect(page.getByRole("link", { name: "https://calendly.com/gus-chair/15-minute-call" })).toBeVisible();
  await expect(page.getByText("This is a preview. Visitors can send the form on your site.")).toBeVisible();
});

test("the form works with scripts switched off, with and without a booking link", async () => {
  // With scripts off the hand-off is a plain redirect, which the test cannot answer in Calendly's place. So this
  // browser can reach nothing but this machine: the request for the booking page is seen, and goes nowhere.
  const sealed = await chromium.launch({ proxy: { server: "http://127.0.0.1:9", bypass: "localhost,*.localhost,127.0.0.1" } });
  try {
    const context = await sealed.newContext({ javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": "203.0.113.43" } });
    const guest = await context.newPage();
    await guest.goto(at("hotel", "/interview"));
    await guest.getByLabel("Full name").fill("Nell Noscript");
    await guest.getByRole("button", { name: "Continue to pick a time" }).click();
    await expect(guest.locator('p[role="alert"]')).toHaveText("Your request was not sent yet. Check the fields marked below.");
    await expect(guest.getByLabel("Full name")).toHaveValue("Nell Noscript");
    await fill(guest, "Nell Noscript", "nell@example.com");
    await guest.getByRole("button", { name: "Continue to pick a time" }).click();
    await expect(guest.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();

    await guest.goto(at("golf", "/interview"));
    await fill(guest, "Ned Noscript", "ned@example.com");
    const handOff = guest.waitForRequest((asked) => asked.url().startsWith("https://calendly.com/"));
    await guest.getByRole("button", { name: "Continue to pick a time" }).click({ noWaitAfter: true });
    const asked = new URL((await handOff).url());
    expect(`${asked.origin}${asked.pathname}`).toBe("https://calendly.com/gus-chair/15-minute-call");
    expect(asked.searchParams.get("name")).toBe("Ned Noscript");
    expect(asked.searchParams.get("email")).toBe("ned@example.com");
  } finally {
    await sealed.close();
  }
});

test("a robot that fills in the hidden field is told the same and nothing happens", async ({ page, browser, request }) => {
  const before = (await fakeServices(request)).sent.length;
  const robot = await visitor(browser, { address: "203.0.113.44" });
  await robot.goto(at("hotel", "/interview"));
  await robot.waitForLoadState("networkidle");
  await expect(robot.locator("#iv-website")).not.toBeInViewport();
  await fill(robot, "Rob Robot", "rob@example.com");
  await robot.locator("#iv-website").evaluate((field: HTMLInputElement) => (field.value = "https://spam.example"));
  await robot.getByRole("button", { name: "Continue to pick a time" }).click();
  await expect(robot.getByRole("heading", { level: 2, name: "Request received" })).toBeVisible();
  expect((await fakeServices(request)).sent.length).toBe(before);
  await robot.context().close();

  await signIn(page, "hal@e2e.test");
  await open(page, "/dashboard/hotel/leads");
  await expect(page.locator(".gl-card").filter({ hasText: "Rob Robot" })).toHaveCount(0);
  await expect(page.locator(".gl-card").filter({ hasText: "Nell Noscript" })).toHaveCount(1);
});

test("with Guests & leads switched off, the button goes straight to the booking link, or shows the number to call", async ({ browser, request }) => {
  await switchFeature(browser, "Guests & leads", "golf", false);
  await switchFeature(browser, "Guests & leads", "hotel", false);
  const edge = (host: string) => ({ headers: { "x-site-host": host, "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET }, maxRedirects: 0 });

  // A booking link: straight there, with no form.
  const straight = await request.get("/interview", edge("golf.localhost"));
  expect(straight.status()).toBe(307);
  expect(straight.headers().location).toBe("https://calendly.com/gus-chair/15-minute-call");

  // No booking link: the number to call.
  const guest = await visitor(browser);
  await guest.goto(at("hotel", "/interview"));
  await expect(guest.getByRole("heading", { level: 1, name: "Book a CEO Interview" })).toBeVisible();
  await expect(guest.getByRole("link", { name: "(555) 010-8000" })).toHaveAttribute("href", "tel:+15550108000");
  await expect(guest.getByRole("button", { name: "Continue to pick a time" })).toHaveCount(0);
  await guest.context().close();

  await switchFeature(browser, "Guests & leads", "golf", true);
  await switchFeature(browser, "Guests & leads", "hotel", true);
  const form = await request.get("/interview", edge("golf.localhost"));
  expect(form.status()).toBe(200);
  expect(await form.text()).toContain("Continue to pick a time");
});
