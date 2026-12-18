import { expect, test, type Page } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { EVERY_PAGE } from "./every-page-world";
import { e2eDb, open, signIn } from "./helpers";

/**
 * What the browser is told to allow, read off real answers: a public page,
 * a dashboard page and a file. Then that the pages work under those rules,
 * that a signed-out session is over, and that an upload larger than the
 * proxy's usual 10 MB arrives whole. Works on zulu (every-page-world.ts).
 */

const at = (slug: string, pathname = "/") => `http://${slug}.localhost:${E2E_PORT}${pathname}`;

function policy(response: { headers(): Record<string, string> } | null): Record<string, string[]> {
  const header = response?.headers()["content-security-policy"] ?? "";
  return Object.fromEntries(
    header
      .split(";")
      .map((part) => part.trim().split(/\s+/))
      .filter(([name]) => name)
      .map(([name, ...sources]) => [name, sources]),
  );
}

/**
 * Who may frame a page while it is being built: the app itself and the
 * workspace preview. The published app says 'none'
 * (security-headers.test.ts); these tests run a development copy.
 */
const WORKSPACE_FRAMES = ["'self'", "https://replit.com", "https://*.replit.com", "https://*.replit.dev"];

function expectEveryResponseHeader(headers: Record<string, string>) {
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["permissions-policy"]).toContain("camera=()");
  // "Never framed" and HTTPS-only are for the published app (security-headers.test.ts checks them there):
  // the workspace preview shows the app in a frame, and these tests run on plain http.
  expect(headers["x-frame-options"]).toBeUndefined();
  expect(headers["strict-transport-security"]).toBeUndefined();
}

/**
 * Every script the server wrote into the page carries this answer's nonce
 * (what those scripts add later is let in by 'strict-dynamic'), and the
 * browser refused nothing.
 */
async function expectScriptsAllowed(html: string, nonce: string, refused: string[]) {
  const tags = html.match(/<script\b[^>]*>/g) ?? [];
  expect(tags.length).toBeGreaterThan(0);
  expect(tags.filter((tag) => !tag.includes(`nonce="${nonce}"`))).toEqual([]);
  expect(refused).toEqual([]);
}

function watchRefusals(page: Page): string[] {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text())) refused.push(message.text());
  });
  return refused;
}

test("a public page: scripts only by this answer's nonce, frames only from the video sites, never framed itself", async ({ page }) => {
  const refused = watchRefusals(page);
  const response = await page.goto(at("zulu"));
  const rules = policy(response);
  expectEveryResponseHeader(response!.headers());
  const nonce = (rules["script-src"].find((source) => source.startsWith("'nonce-")) ?? "").slice(7, -1);
  expect(nonce.length).toBeGreaterThan(16);
  expect(rules["script-src"]).toEqual(["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", "'unsafe-eval'"]);
  expect(rules["frame-src"]).toEqual(["https://www.youtube-nocookie.com", "https://player.vimeo.com"]);
  expect(rules["frame-ancestors"]).toEqual(WORKSPACE_FRAMES);
  expect(rules["object-src"]).toEqual(["'none'"]);
  expect(rules["base-uri"]).toEqual(["'self'"]);
  expect(rules["form-action"]).toEqual(["'self'", "https:"]);
  await page.waitForLoadState("networkidle");
  await expectScriptsAllowed(await response!.text(), nonce, refused);

  // A video plays in its frame from the video site, under the same rules.
  await page.locator("a.yt, .yt").first().click();
  await expect(page.locator(".yt iframe").first()).toHaveAttribute("src", /^https:\/\/(www\.youtube-nocookie\.com|player\.vimeo\.com)\//);
  expect(refused).toEqual([]);

  // A new answer, a new nonce.
  const header = await page.evaluate(async () => (await fetch("/")).headers.get("content-security-policy") ?? "");
  expect(header).toContain("'nonce-");
  expect(header).not.toContain(`'nonce-${nonce}'`);
});

test("a landing page's description for search engines is data under the same rules: it carries the nonce and runs nothing", async ({ page }) => {
  const refused = watchRefusals(page);
  const response = await page.goto(at("zulu", "/for/manufacturing-north-atlanta"));
  const rules = policy(response);
  const nonce = (rules["script-src"].find((source) => source.startsWith("'nonce-")) ?? "").slice(7, -1);
  const html = await response!.text();
  await page.waitForLoadState("networkidle");
  await expectScriptsAllowed(html, nonce, refused);
  const described = html.match(/<script type="application\/ld\+json"[^>]*>([^<]*)<\/script>/);
  expect(described?.[0]).toContain(`nonce="${nonce}"`);
  // It is read as data: a record of the page, with no "<" left that could close its tag.
  const data = JSON.parse(described![1]) as { "@context": string };
  expect(data["@context"]).toBe("https://schema.org");
  expect(described![1]).not.toContain("<");
});

test("a dashboard page: the same rules, and it works under them", async ({ page }) => {
  await signIn(page, "zed@e2e.test");
  const refused = watchRefusals(page);
  const response = await page.goto("/dashboard/zulu/leads");
  expectEveryResponseHeader(response!.headers());
  const rules = policy(response);
  const nonce = (rules["script-src"].find((source) => source.startsWith("'nonce-")) ?? "").slice(7, -1);
  expect(rules["frame-ancestors"]).toEqual(WORKSPACE_FRAMES);
  expect(rules["object-src"]).toEqual(["'none'"]);
  // The test sign-in is in use, so nothing of the sign-in service is let in.
  expect(rules["script-src"].join(" ")).not.toContain("clerk");
  await page.waitForLoadState("networkidle");
  await expectScriptsAllowed(await response!.text(), nonce, refused);
  // Scripts run: the board answers the keyboard.
  await page.getByRole("button", { name: "Add a person" }).click();
  await expect(page.getByRole("dialog", { name: "Add a person" })).toBeVisible();
});

test("a file: its own type, never guessed, shown only if it is a picture or a PDF, and a private one never at its plain address", async ({ request }) => {
  // Files answer on every address; the app's own is used here.
  const picture = await request.get(`/files/${EVERY_PAGE.publicFile}/zed.png`);
  expect(picture.status()).toBe(200);
  const headers = picture.headers();
  expectEveryResponseHeader(headers);
  expect(headers["content-type"]).toBe("image/png");
  expect(headers["content-disposition"]).toMatch(/^inline; filename="zed.png"/);
  expect(headers["content-security-policy"]).toContain("sandbox");
  expect(headers["content-security-policy"]).toContain("default-src 'none'");

  // A private file is only ever sent by the route that checks who is asking.
  expect((await request.get(`/files/${EVERY_PAGE.privateFile}/notes.pdf`)).status()).toBe(404);
});

test("signing out ends the session", async ({ page }) => {
  await signIn(page, "zed@e2e.test");
  await open(page, "/dashboard/zulu/leads");
  const session = (await page.context().cookies()).find((cookie) => cookie.name === "cag_test_session");
  expect(session?.httpOnly).toBe(true);
  // By keyboard: the development build's own badge sits over the corner the button is in.
  await page.getByRole("button", { name: "Sign out" }).first().focus();
  await page.keyboard.press("Enter");
  await page.waitForURL(/\/sign-in/);
  await page.goto("/dashboard/zulu/leads");
  await expect(page).toHaveURL(/\/sign-in/);
});

test("an upload larger than 10 MB arrives whole, up to its limit", async ({ page }) => {
  const { rows } = await e2eDb().query(`select s.id from speakers s join sites t on t.id = s.site_id where t.slug = 'zulu' and s.slug = 'sky-speaker'`);
  await signIn(page, "zed@e2e.test");
  await open(page, `/dashboard/zulu/speakers/${rows[0].id}`);
  // The proxy reads every request first; it used to keep only the first 10 MB.
  const big = Buffer.alloc(12 * 1024 * 1024, 0x20);
  big.write("%PDF-1.7\n");
  await page.locator('input[aria-label="Choose a file"]').setInputFiles({ name: "Long deck.pdf", mimeType: "application/pdf", buffer: big });
  await expect(page.getByText("Long deck added. Save to keep it on the page.")).toBeVisible({ timeout: 30_000 });
});
