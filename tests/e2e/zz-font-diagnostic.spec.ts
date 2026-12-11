import { test, type Page } from "@playwright/test";
import { DESIGN_PORT, E2E_PORT } from "../../playwright.config";
import { open, signIn } from "./helpers";

// Temporary: reports which fonts each page really drew with, here and on GitHub's runner.

async function report(page: Page, label: string, selectors: string[]) {
  await page.evaluate(() => document.fonts.ready);
  const client = await page.context().newCDPSession(page);
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  const doc = await client.send("DOM.getDocument", { depth: -1 });
  for (const selector of selectors) {
    const { nodeId } = await client.send("DOM.querySelector", { nodeId: doc.root.nodeId, selector });
    if (!nodeId) {
      console.log(`[font] ${label} ${selector}: missing`);
      continue;
    }
    const fonts = await client.send("CSS.getPlatformFontsForNode", { nodeId });
    const info = await page.locator(selector).first().evaluate((element) => {
      const style = getComputedStyle(element);
      return { width: element.getBoundingClientRect().width, family: style.fontFamily, weight: style.fontWeight, text: (element.textContent ?? "").trim().slice(0, 30) };
    });
    console.log(`[font] ${label} ${selector}: ${JSON.stringify(info)} ${JSON.stringify(fonts.fonts)}`);
  }
  const faces = await page.evaluate(() =>
    [...document.fonts].filter((face) => face.status === "loaded").map((face) => `${face.family} ${face.weight} ${face.style} ${face.unicodeRange.slice(0, 16)}`),
  );
  console.log(`[font] ${label} loaded faces: ${JSON.stringify(faces)}`);
}

test("which fonts the pages draw with", async ({ page, browser }) => {
  await signIn(page, "erin@e2e.test");
  await open(page, "/dashboard/echo/chair-page");
  await report(page, "app", [".cp-head-actions .btn-primary", ".page-title", ".page-lead"]);

  const design = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await design.goto(`http://localhost:${DESIGN_PORT}/ChairPageSetup.dc.html`);
  await design.waitForSelector("main h1");
  await report(design, "design", ["main header .btn", "main h1", "main > p"]);

  const site = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await site.goto(`http://clarence.localhost:${E2E_PORT}/`);
  await report(site, "site", ["h1", "p"]);
  const main = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await main.goto(`http://localhost:${DESIGN_PORT}/Main.dc.html`);
  await main.waitForSelector("footer");
  await report(main, "main", ["h1", "p"]);
});
