import { expect, test, type Page } from "@playwright/test";
import { E2E_ENV } from "../../playwright.config";
import {
  acceptDialogs,
  addDnsRecord,
  expectAccessible,
  expectNotFound,
  drawnWith,
  expectToMatchDesign,
  fakeServices,
  open,
  signIn,
  type DesignPart,
} from "./helpers";

/**
 * Profile & integrations, end to end, in the order a chair meets it.
 * SendGrid and Cloudflare are stand-ins here: no test calls a real service.
 * Runs in order; each test builds on the one before.
 */
test.describe.configure({ mode: "serial" });

const PROFILE = "/dashboard/alpha/profile";
const integration = (page: Page, key: string) => page.locator(`[data-integration="${key}"]`);
const kicker = (page: Page) => page.locator(".page-kicker");
// A record's row, by its name ("www" or "@"): each name has its own Copy button beside it.
const domainRow = (page: Page, name: string) =>
  page.locator("#domain table tbody tr").filter({ has: page.getByRole("button", { name: `Copy CNAME name ${name}`, exact: true }) });

// A real one-pixel PNG.
const PHOTO = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function switchForAlpha(page: Page, names: string[], on: boolean) {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  for (const name of names) {
    const toggle = page.getByRole("switch", { name: `${name} for alpha.localhost` });
    if ((await toggle.getAttribute("aria-checked")) !== String(on)) {
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-checked", String(on));
      await expect(toggle).not.toHaveAttribute("data-busy", "true");
    }
  }
}

test("a new chair lands here, with the four parts listed in the sidebar", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/profile$/);
  await expect(page.getByRole("heading", { level: 1, name: "Profile & integrations" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "1. Your profile",
    "2. Domain",
    "3. Email",
    "Getting set up",
    "4. Integrations",
    "Sign-in",
    "Who can change this page",
  ]);

  const nav = page.getByRole("navigation", { name: "Dashboard" });
  await expect(nav.locator("a.nav-part")).toHaveText(["Your profile", "Domain", "Email", "Integrations"]);
  await nav.getByRole("link", { name: "Email", exact: true }).click();
  await expect(page).toHaveURL(/#email$/);

  // The parts belong to this page only.
  await open(page, "/dashboard/alpha/team");
  await expect(nav.locator("a.nav-part")).toHaveCount(0);

  // The sign-in card shows the address used to sign in; changing it is Clerk's job.
  await open(page, PROFILE);
  await expect(page.locator(".signin-email")).toHaveText("alice@e2e.test");
  await expect(page.getByRole("button", { name: "Change password" })).toBeDisabled();
});

test("an integration that is not switched on shows Not available, with nothing to connect", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);

  for (const key of ["sendgrid", "cloudflare", "call_flow_tracker"]) {
    await expect(integration(page, key).locator(".pill")).toHaveText("Not available");
    await expect(integration(page, key).getByRole("button")).toHaveCount(0);
  }
  await expect(integration(page, "sendgrid")).toContainText(
    "Not switched on for your site. Your super admin decides which integrations a site can use.",
  );
  await expect(integration(page, "call_flow_tracker")).toContainText(
    "Call Flow Tracker is an add-on and is not switched on for your site. See Add-ons to ask about it.",
  );

  // Email: sending from the chair's own domain is locked too.
  await expect(page.getByRole("radio", { name: /Send from my own domain/ })).toBeDisabled();
  await expect(page.locator("#email")).toContainText("Sending from your own domain is not switched on for your site.");
  await expect(page.getByRole("radio", { name: /Send from our address/ })).toBeChecked();
  // Domain: with Cloudflare off there is no offer to add the records.
  await page.getByRole("radio", { name: /Use my own domain/ }).click();
  await expect(page.getByRole("button", { name: "Add the records for me" })).toHaveCount(0);
  await expect(page.locator("#domain")).not.toContainText("Connect Cloudflare under");
});

test("switched on by the super admin: Not connected, and Coming soon for Call Flow Tracker", async ({ page }) => {
  await switchForAlpha(page, ["Connect SendGrid", "Connect Cloudflare", "Connect Call Flow Tracker"], true);

  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(integration(page, "sendgrid").locator(".pill")).toHaveText("Not connected");
  await expect(integration(page, "sendgrid").getByRole("button", { name: "Connect SendGrid" })).toBeVisible();
  await expect(integration(page, "cloudflare").getByRole("button", { name: "Connect Cloudflare" })).toBeVisible();

  await expect(integration(page, "call_flow_tracker").locator(".pill")).toHaveText("Coming soon");
  await expect(integration(page, "call_flow_tracker")).toContainText(
    "Switched on for your site. Connecting your account is coming soon.",
  );
  await expect(integration(page, "call_flow_tracker").getByRole("button")).toHaveCount(0);

  // Email: the choice is offered now, but needs the connection first.
  await page.getByRole("radio", { name: /Send from my own domain/ }).click();
  await expect(page.locator("#email")).toContainText(
    "Connect SendGrid under Integrations first. Until then your email keeps going out from our address.",
  );
  await page.getByRole("radio", { name: /Use my own domain/ }).click();
  await expect(page.locator("#domain")).toContainText(
    "Connect Cloudflare under Integrations and we can add these records for you. Or add them yourself wherever your domain is managed.",
  );
});

test("a key is tested before it is saved, shows only its last four characters, and can be disconnected", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  const sendgrid = integration(page, "sendgrid");

  await sendgrid.getByRole("button", { name: "Connect SendGrid" }).click();
  await expect(sendgrid.getByText("Create a key in your own SendGrid account and paste it here.")).toBeVisible();
  await sendgrid.getByLabel("SendGrid API key").fill("SG.this-key-is-invalid-0000");
  await sendgrid.getByRole("button", { name: "Test and save" }).click();
  await expect(sendgrid.getByRole("alert")).toHaveText("SendGrid did not accept that key. Check it and try again.");
  await expect(sendgrid.locator(".pill")).toHaveText("Not connected");

  const key = "SG.a-working-key-for-the-test-9876";
  await sendgrid.getByLabel("SendGrid API key").fill(key);
  await sendgrid.getByRole("button", { name: "Test and save" }).click();
  await expect(sendgrid.locator(".pill")).toHaveText("Connected");
  await expect(sendgrid).toContainText(/Key ending in 9876 · connected on [A-Z][a-z]+ \d{1,2}, \d{4}/);

  // The key itself never comes back to the browser.
  await page.reload();
  await expect(sendgrid.locator(".pill")).toHaveText("Connected");
  expect(await page.content()).not.toContain(key);
  expect(await page.content()).not.toContain("a-working-key");

  // Replace key opens the form again; Cancel leaves the connection alone.
  await sendgrid.getByRole("button", { name: "Replace key" }).click();
  await expect(sendgrid.getByLabel("SendGrid API key")).toHaveValue("");
  await sendgrid.getByRole("button", { name: "Cancel" }).click();
  await expect(sendgrid).toContainText("Key ending in 9876");

  await sendgrid.getByRole("button", { name: "Disconnect" }).click();
  await expect(sendgrid.locator(".pill")).toHaveText("Not connected");
  await expect(sendgrid.getByRole("button", { name: "Connect SendGrid" })).toBeVisible();
  await expect(sendgrid).not.toContainText("Key ending in");
});

test("a chair fills in and saves their profile, and from then on lands on Front page", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/profile$/);
  await open(page, PROFILE);

  await page.getByLabel("First name").fill("Alice");
  await page.getByLabel("Last name").fill("Example");
  await page.getByLabel("Title").fill("Vistage Chair");
  await page.getByLabel("Company or practice name").fill("Example Advisory");
  await page.getByLabel("Phone").fill("555 010 0199");
  await page.getByLabel("City and state").fill("Columbus, Ohio");
  await page.getByLabel("LinkedIn link").fill("linkedin.com/in/alice-example");
  await page.getByLabel("Booking link").fill("https://cal.example.com/alice");
  await page.getByLabel("Short bio").fill("I work with chief executives of growing companies.");

  // A mistake is pointed out, and nothing typed is lost.
  await page.getByLabel("Email people can reach you at").fill("alice at example");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was saved yet" })).toBeVisible();
  await expect(page.getByText("Enter an email address, such as you@example.com.")).toBeVisible();
  await expect(page.getByLabel("First name")).toHaveValue("Alice");

  await page.getByLabel("Email people can reach you at").fill("alice@example.com");
  await page.locator('input[name="photo"]').setInputFiles({ name: "alice.png", mimeType: "image/png", buffer: PHOTO });
  await expect(page.getByText("Save changes to keep", { exact: false })).toBeVisible();
  await page.getByLabel("Send replies to").fill("alice@example.com");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("First name")).toHaveValue("Alice");
  await expect(page.getByLabel("Last name")).toHaveValue("Example");
  await expect(page.getByLabel("LinkedIn link")).toHaveValue("https://linkedin.com/in/alice-example");
  await expect(page.getByLabel("Short bio")).toHaveValue("I work with chief executives of growing companies.");
  await expect(page.getByLabel("Send replies to")).toHaveValue("alice@example.com");
  const photo = page.getByRole("img", { name: "Your photo" });
  const served = await page.request.get((await photo.getAttribute("src"))!);
  expect(served.status()).toBe(200);
  expect(served.headers()["content-type"]).toBe("image/png");

  // The email preview uses the chair's real name and the platform's real address.
  await expect(page.locator("#email")).toContainText("Your guests see: Alice Example <invitation@localhost>");
  await expect(page.getByText("Signed in as")).toBeVisible();

  // With a first and last name saved, signing in goes to Front page.
  await signIn(page, "alice@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/front-page$/);
  // "Edit your Chair page" is offered because the Chair page is switched on.
  await open(page, PROFILE);
  await page.getByRole("link", { name: "Edit your Chair page" }).click();
  await expect(page).toHaveURL(/\/dashboard\/alpha\/chair-page$/);
});

test("a chair's own domain goes from Waiting to Connected, and the site switches to it", async ({ page, request }) => {
  const viaWorker = (host: string) =>
    request.get("/", { headers: { "x-site-host": host, "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET } });

  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(page.getByRole("radio", { name: /Use the address we give you/ })).toBeChecked();
  await expect(page.locator("#domain")).toContainText("An address on localhost. It works as soon as your site is created.");
  await page.getByRole("radio", { name: /Use my own domain/ }).click();

  // The two records are shown before anything is checked.
  await expect(page.locator("#domain table thead th")).toHaveText(["Type", "Name / Host", "Target / Value", "Status"]);
  await expect(domainRow(page, "www")).toContainText("CNAME");
  await expect(domainRow(page, "www")).toContainText("customers.localhost");
  await expect(domainRow(page, "@")).toContainText("Pending DNS");

  // The platform's own addresses are refused in plain words.
  await page.getByLabel("Your domain").fill("alpha.localhost");
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(page.locator("#dm-status")).toHaveText("That address belongs to the platform. Enter a domain you own.");

  await page.getByLabel("Your domain").fill("https://www.ChairSite.test/");
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(page.locator("#dm-status")).toHaveText("Add these records where your domain is managed, then check again.");
  await expect(page.getByLabel("Your domain")).toHaveValue("chairsite.test");
  await expect(domainRow(page, "www")).toContainText("Pending DNS");
  await expect(domainRow(page, "@")).toContainText("Pending DNS");
  await expect(kicker(page)).toHaveText("alpha.localhost");
  expect((await viaWorker("www.chairsite.test")).status()).toBe(404);

  // The chair adds the www record at their domain host.
  await addDnsRecord(request, { type: "CNAME", name: "www.chairsite.test", content: "customers.localhost" });
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(domainRow(page, "www")).toContainText("Live");
  await expect(domainRow(page, "@")).toContainText("Pending DNS");
  await expect(page.locator("#dm-status")).toHaveText("Some records are live. The rest are still being checked.");
  await expect(page.locator("#domain")).toContainText("connect www and forward the bare domain to www.chairsite.test at your registrar");
  // The connected address answers; the site's main address has not moved yet.
  expect(await (await viaWorker("www.chairsite.test")).text()).toContain("Alpha CEO Group");
  expect((await viaWorker("chairsite.test")).status()).toBe(404);
  await expect(kicker(page)).toHaveText("alpha.localhost");

  await addDnsRecord(request, { type: "CNAME", name: "chairsite.test", content: "customers.localhost" });
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(domainRow(page, "@")).toContainText("Live");
  await expect(page.locator("#dm-status")).toHaveText("Every record is live. Your site now lives at chairsite.test.");
  await expect(kicker(page)).toHaveText("chairsite.test");
  expect(await (await viaWorker("chairsite.test")).text()).toContain("Alpha CEO Group");
  // The starter address keeps working.
  expect(await (await viaWorker("alpha.localhost")).text()).toContain("Alpha CEO Group");

  // Another site cannot take the same domain.
  await signIn(page, "bob@e2e.test");
  await open(page, "/dashboard/bravo/profile");
  await page.getByRole("radio", { name: /Use my own domain/ }).click();
  await page.getByLabel("Your domain").fill("chairsite.test");
  await page.getByRole("button", { name: "Check my domain" }).click();
  await expect(page.locator("#dm-status")).toHaveText("Another site already uses that domain.");
  await expect(kicker(page)).toHaveText("bravo.localhost");
});

test("going back to the starter address lets the domain go", async ({ page, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(page.getByRole("radio", { name: /Use my own domain/ })).toBeChecked();
  await page.getByRole("radio", { name: /Use the address we give you/ }).click();
  await expect(page.locator("#domain")).toContainText(
    "When you save, your site goes back to alpha.localhost and chairsite.test is disconnected.",
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(kicker(page)).toHaveText("alpha.localhost");
  await expect(page.locator("#domain")).toContainText("Your site lives at alpha.localhost.");

  const gone = await request.get("/", {
    headers: { "x-site-host": "chairsite.test", "x-edge-secret": E2E_ENV.EDGE_SHARED_SECRET },
  });
  expect(gone.status()).toBe(404);
});

test("the sending domain stays Waiting until SendGrid confirms it, and email keeps using our address until then", async ({ page, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  const sendgrid = integration(page, "sendgrid");
  await sendgrid.getByRole("button", { name: "Connect SendGrid" }).click();
  await sendgrid.getByLabel("SendGrid API key").fill("SG.a-working-key-for-the-test-4321");
  await sendgrid.getByRole("button", { name: "Test and save" }).click();
  await expect(sendgrid.locator(".pill")).toHaveText("Connected");

  const email = page.locator("#email");
  await page.getByRole("radio", { name: /Send from my own domain/ }).click();
  await expect(page.getByLabel("From name")).toHaveAttribute("placeholder", "Alice Example");
  await page.getByLabel("From name").fill("Alice at Alpha");
  await page.getByLabel("From address").fill("hello@alicemail.test");
  await expect(page.getByRole("button", { name: "Check again" })).toBeDisabled();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await expect(page.getByRole("radio", { name: /Send from my own domain/ })).toBeChecked();
  await expect(email.locator(".sending-line")).toContainText("Sending domain alicemail.test");
  await expect(email.locator(".sending-line .pill")).toHaveText("Waiting");
  await expect(email).toContainText(
    "Until SendGrid has verified alicemail.test, your guests see: Alice Example <invitation@localhost>",
  );

  // Checking before the records exist changes nothing.
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(email.getByRole("status")).toHaveText(
    "SendGrid has not found the records yet. Email keeps going out from our address until it does.",
  );
  await expect(email.locator(".sending-line .pill")).toHaveText("Waiting");

  // The chair adds the three records SendGrid asked for.
  const rows = email.locator("table tbody tr");
  await expect(rows).toHaveCount(3);
  for (const row of await rows.all()) {
    const cells = await row.locator("td").allTextContents();
    await addDnsRecord(request, { type: "CNAME", name: cells[0].trim(), content: cells[1].trim() });
  }
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(email.locator(".sending-line .pill")).toHaveText("Verified");
  await expect(email).toContainText("Your guests see: Alice at Alpha <hello@alicemail.test>");
});

test("switching SendGrid off for the site returns email to our address at once", async ({ page }) => {
  await switchForAlpha(page, ["Connect SendGrid"], false);

  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(integration(page, "sendgrid").locator(".pill")).toHaveText("Not available");
  await expect(integration(page, "sendgrid")).not.toContainText("Key ending in");
  await expect(page.getByRole("radio", { name: /Send from our address/ })).toBeChecked();
  await expect(page.getByRole("radio", { name: /Send from my own domain/ })).toBeDisabled();
  await expect(page.locator("#email")).toContainText("Your guests see: Alice Example <invitation@localhost>");

  // Switched back on for the tests that follow: the choice stays "our address" until the chair picks again.
  await switchForAlpha(page, ["Connect SendGrid"], true);
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(integration(page, "sendgrid").locator(".pill")).toHaveText("Connected");
  await expect(page.getByRole("radio", { name: /Send from our address/ })).toBeChecked();
});

test("with Cloudflare connected, the records are added for the chair", async ({ page, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  const cloudflare = integration(page, "cloudflare");
  await cloudflare.getByRole("button", { name: "Connect Cloudflare" }).click();
  await cloudflare.getByLabel("Cloudflare API token").fill("cf-token-nodns-0000");
  await cloudflare.getByRole("button", { name: "Test and save" }).click();
  await expect(cloudflare.getByRole("alert")).toContainText("cannot read your domain's records");
  await cloudflare.getByLabel("Cloudflare API token").fill("cf-token-that-works-5150");
  await cloudflare.getByRole("button", { name: "Test and save" }).click();
  await expect(cloudflare).toContainText("Key ending in 5150");

  await page.getByRole("radio", { name: /Use my own domain/ }).click();
  await expect(page.locator("#domain")).toContainText("Cloudflare is connected, so we can add these records for you.");
  await page.getByLabel("Your domain").fill("autosite.test");
  await page.getByRole("button", { name: "Add the records for me" }).click();
  await expect(page.locator("#dm-status")).toHaveText(
    "The records are in place and connected. Your site now lives at autosite.test.",
  );
  await expect(domainRow(page, "www")).toContainText("Live");
  await expect(domainRow(page, "@")).toContainText("Live");
  await expect(kicker(page)).toHaveText("autosite.test");

  // They were added with the chair's own token, in the chair's own account.
  const world = await fakeServices(request);
  expect(world.calls).toContain("cloudflare.createRecord CNAME www.autosite.test key:5150");
  expect(world.calls).toContain("cloudflare.createRecord CNAME autosite.test key:5150");
  expect(JSON.stringify(world)).not.toContain("cf-token-that-works");

  // Back to the starter address, which the tests that follow know the site by.
  await page.getByRole("radio", { name: /Use the address we give you/ }).click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  await expect(kicker(page)).toHaveText("alpha.localhost");
});

test("the super admin chooses which chair's profile to edit", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, PROFILE);
  const chooser = page.getByRole("combobox", { name: "Chair you are editing" });
  await expect(chooser.locator("option")).toHaveText(["Alice Example"]);
  await expect(page.getByLabel("First name")).toHaveValue("Alice");
  await expect(page.locator(".signin-email")).toHaveText("owner@e2e.test");

  await page.getByLabel("Title").fill("Vistage Chair and Speaker");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();

  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expect(page.getByLabel("Title")).toHaveValue("Vistage Chair and Speaker");
  // A chair on their own, with no co-chair, has nobody else to choose.
  await expect(page.getByRole("combobox", { name: "Chair you are editing" })).toHaveCount(0);
});

test("another site's chair, and an assistant, cannot open this screen", async ({ page }) => {
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, PROFILE);
  await signIn(page, "amy@e2e.test");
  await expectNotFound(page, PROFILE);
});

test("meets WCAG AA in each state", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  await expectAccessible(page);

  // With every part opened up: own domain, own email, and a key form.
  await page.getByRole("radio", { name: /Send from my own domain/ }).click();
  await integration(page, "sendgrid").getByRole("button", { name: "Replace key" }).click();
  await expect(integration(page, "sendgrid").getByLabel("SendGrid API key")).toBeVisible();
  await expectAccessible(page);

  await page.getByRole("radio", { name: /Use the address we give you/ }).click();
  await page.getByRole("radio", { name: /Send from our address/ }).click();
  await expectAccessible(page);
});

test("the two choices work from the keyboard as one radio group", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, PROFILE);
  const ours = page.getByRole("radio", { name: /Send from our address/ });
  const own = page.getByRole("radio", { name: /Send from my own domain/ });
  await ours.focus();
  await page.keyboard.press("ArrowRight");
  await expect(own).toBeChecked();
  await expect(own).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(ours).toBeChecked();
});

test.describe("matches the design: ChairAdmin.dc.html", () => {
  const PARTS: DesignPart[] = [
    { name: "sidebar part link", design: '.nav a[href="#profile"]', built: ".dash .nav a.nav-part", props: ["fontSize", "fontWeight", "color", "minHeight", "marginLeft", "paddingLeft", "borderLeftWidth", "borderLeftColor", "borderTopRightRadius"] },
    { name: "current sidebar link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color", "minHeight"] },
    { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "save button", design: "main header .btn", built: ".page-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "fontSize", "fontWeight", "paddingLeft"] },
    { name: "page lead", design: "main > p", built: ".page-lead", props: ["fontSize", "lineHeight", "color", "marginTop", "maxWidth"] },
    { name: "columns", design: "main > div", built: ".cols", props: ["marginTop", "columnGap", "rowGap", "alignItems"] },
    { name: "left column", design: "main > div > div:first-child", built: ".col-main", props: ["flexGrow", "flexBasis", "rowGap"] },
    { name: "right column", design: "main > div > div:last-child", built: ".col-side", props: ["flexGrow", "flexBasis", "rowGap"] },
    { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow", "marginTop"] },
    { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight", "marginTop"] },
    { name: "photo frame", design: "#profile > div:nth-of-type(1) > div:first-child", built: ".photo-frame", props: ["width", "height", "borderTopLeftRadius", "borderTopColor", "borderTopWidth"] },
    { name: "upload button", design: "#profile .btn", built: "#profile .btn", props: ["backgroundColor", "color", "minHeight", "borderTopColor", "borderTopLeftRadius", "fontSize", "fontWeight", "paddingLeft", "columnGap"] },
    { name: "field label", design: '#profile label[for="pf-first"]', built: '#profile label[for="pf-first"]', props: ["fontSize", "fontWeight", "color", "marginBottom", "display"] },
    { name: "text field", design: "#pf-first", built: "#pf-first", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight", "paddingLeft", "paddingTop", "backgroundColor"] },
    { name: "bio field", design: "#pf-bio", built: "#pf-bio", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "paddingLeft", "resize"] },
    { name: "field row", design: "#profile > div:nth-of-type(2)", built: "#profile .fields", props: ["columnGap", "rowGap", "marginTop", "flexWrap"] },
    { name: "chair page link", design: "#profile a", built: "#profile a.arrow-link", props: ["fontSize", "fontWeight", "color", "minHeight", "columnGap"] },
    { name: "chosen card", design: '#domain [role="radio"][aria-checked="true"]', built: '#domain [role="radio"][aria-checked="true"]', props: ["borderTopColor", "borderTopWidth", "backgroundColor", "borderTopLeftRadius", "paddingTop", "paddingLeft", "columnGap"] },
    { name: "other card", design: '#domain [role="radio"][aria-checked="false"]', built: '#domain [role="radio"][aria-checked="false"]', props: ["borderTopColor", "borderTopWidth", "backgroundColor", "borderTopLeftRadius"] },
    { name: "chosen dot", design: '#domain [role="radio"][aria-checked="true"] > span:first-child', built: '#domain [role="radio"][aria-checked="true"] .choice-dot', props: ["width", "height", "borderTopWidth", "borderTopColor", "marginTop"] },
    { name: "other dot", design: '#domain [role="radio"][aria-checked="false"] > span:first-child', built: '#domain [role="radio"][aria-checked="false"] .choice-dot', props: ["width", "height", "borderTopWidth", "borderTopColor"] },
    { name: "card title", design: '#domain [role="radio"] > span:last-child > span:first-child', built: "#domain .choice-title", props: ["fontSize", "fontWeight", "color"] },
    { name: "card note", design: '#domain [role="radio"] > span:last-child > span:last-child', built: "#domain .choice-note", props: ["fontSize", "lineHeight", "color", "marginTop"] },
    { name: "Cloudflare note", design: "#domain > div:nth-of-type(2) > div:nth-of-type(2)", built: "#domain .note-ok", props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingLeft", "borderTopLeftRadius", "marginTop", "display", "justifyContent"] },
    { name: "table heading", design: "#domain .t thead th", built: "#domain .t thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
    { name: "record type", design: "#domain .t tbody th div", built: "#domain .t tbody th div", props: ["fontSize", "fontWeight", "color"] },
    { name: "record name", design: "#domain .t tbody td:nth-child(2) div", built: "#domain .t tbody td:nth-child(2) div", props: ["fontSize", "color"] },
    { name: "Waiting pill", design: "#domain .t tbody td:nth-child(4) span", built: "#domain .t tbody td:nth-child(4) span", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "paddingTop", "borderTopLeftRadius"] },
    { name: "guests see note", design: "#email > div:nth-of-type(3) > div", built: "#email .note", props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingLeft", "borderTopLeftRadius"] },
    { name: "step number", design: "ol li > span:first-child", built: ".step-number", props: ["width", "height", "backgroundColor", "color", "fontSize", "fontWeight", "borderTopLeftRadius"] },
    { name: "step link", design: "ol li a", built: ".steps a", props: ["fontSize", "fontWeight", "color"] },
    { name: "step note", design: "ol li > span:last-child > span", built: ".step-note", props: ["fontSize", "lineHeight", "color", "display"] },
    { name: "integration row", design: "#integrations > div > div:first-child", built: "#integrations .integration", props: ["paddingTop", "paddingBottom", "borderBottomWidth", "borderBottomColor"] },
    { name: "integration logo", design: "#integrations > div > div:first-child > div:first-child > div:first-child", built: "#integrations .integration-logo", props: ["width", "height", "borderTopLeftRadius", "borderTopColor", "borderTopWidth"] },
    { name: "integration name", design: "#integrations h3", built: "#integrations h3", props: ["fontSize", "fontWeight", "color", "lineHeight", "marginTop"] },
    { name: "integration note", design: "#integrations > div > div:first-child > div:first-child > div:last-child > div:last-child", built: "#integrations .integration-note", props: ["fontSize", "lineHeight", "color", "marginTop"] },
    { name: "Not connected pill", design: "#integrations > div > div:nth-child(1) h3 + span", built: '[data-integration="sendgrid"] .pill', props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft"] },
    { name: "Connected pill", design: "#integrations > div > div:nth-child(2) h3 + span", built: '[data-integration="cloudflare"] .pill', props: ["backgroundColor", "color"] },
    { name: "Not available pill", design: "#integrations > div > div:nth-child(3) h3 + span", built: '[data-integration="call_flow_tracker"] .pill', props: ["backgroundColor", "color"] },
    { name: "connect button", design: "#integrations > div > div:nth-child(1) .btn", built: '[data-integration="sendgrid"] .btn', props: ["backgroundColor", "color", "minHeight", "borderTopColor", "fontSize", "fontWeight"] },
    { name: "key line", design: "#integrations > div > div:nth-child(2) > div:nth-of-type(4) > div:first-child", built: '[data-integration="cloudflare"] .integration-key', props: ["fontSize", "lineHeight", "color"] },
    { name: "lock note", design: "#integrations > div > div:nth-child(3) > div:last-child", built: '[data-integration="call_flow_tracker"] .note-lock', props: ["backgroundColor", "color", "fontSize", "lineHeight", "paddingTop", "paddingLeft", "borderTopLeftRadius", "marginTop", "display", "columnGap"] },
    { name: "sign-in text", design: 'section[aria-labelledby="si-h"] > p', built: 'section[aria-labelledby="si-h"] > p.prose', props: ["fontSize", "lineHeight", "color", "marginTop"] },
    { name: "sign-in email", design: 'section[aria-labelledby="si-h"] > div:first-of-type', built: ".signin-email", props: ["fontSize", "fontWeight", "color", "marginTop", "wordBreak"] },
  ];

  test("same colours, type and sizes for every shared part", async ({ page, browser }) => {
    // The state drawn: SendGrid not connected, Cloudflare connected, Call Flow
    // Tracker not available, "my own domain" chosen with both records still
    // Waiting, and email from our address. bravo is set up to match.
    await signIn(page, "owner@e2e.test");
    await open(page, "/admin/sites");
    for (const name of ["Connect SendGrid", "Connect Cloudflare"]) {
      const toggle = page.getByRole("switch", { name: `${name} for bravo.localhost` });
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(toggle).not.toHaveAttribute("data-busy", "true");
    }
    await signIn(page, "bob@e2e.test");
    await open(page, "/dashboard/bravo/profile");
    const cloudflare = integration(page, "cloudflare");
    await cloudflare.getByRole("button", { name: "Connect Cloudflare" }).click();
    await cloudflare.getByLabel("Cloudflare API token").fill("cf-token-for-bravo-7007");
    await cloudflare.getByRole("button", { name: "Test and save" }).click();
    await expect(cloudflare).toContainText("Key ending in 7007");
    await page.getByRole("radio", { name: /Use my own domain/ }).click();
    await expect(page.getByRole("button", { name: "Add the records for me" })).toBeVisible();

    await expectToMatchDesign(page, browser, "ChairAdmin.dc.html", PARTS);
    expect(await drawnWith(page, ".page-title")).toEqual(["Open Sans"]);
  });
});
