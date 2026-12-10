import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { DESIGN_PORT } from "../../playwright.config";
import { signIn } from "./helpers";

const WCAG_AA = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function expectAccessible(page: Page) {
  // The accessibility checker bundles its own copy of the browser driver's
  // types; the page object itself is the same one.
  const options = { page } as unknown as ConstructorParameters<typeof AxeBuilder>[0];
  const results = await new AxeBuilder(options).withTags(WCAG_AA).analyze();
  const summary = results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
  expect(summary, summary.join("\n")).toEqual([]);
}

test.describe("accessibility: WCAG AA", () => {
  test("sign-in", async ({ page }) => {
    await page.goto("/sign-in");
    await expectAccessible(page);
  });

  test("All chair sites, and its Add a chair site form", async ({ page }) => {
    await signIn(page, "owner@e2e.test");
    await page.goto("/admin/sites");
    await expectAccessible(page);
    await page.getByRole("button", { name: "Add a chair site" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expectAccessible(page);
  });

  test("a chair's dashboard", async ({ page }) => {
    await signIn(page, "alice@e2e.test");
    await expectAccessible(page);
  });

  test("the switches work from the keyboard", async ({ page }) => {
    await signIn(page, "owner@e2e.test");
    const partners = page.getByRole("switch", { name: "Event partners and sponsors for alpha.localhost" });
    await partners.focus();
    await page.keyboard.press("Space");
    await expect(partners).toBeChecked();
    // A second press is ignored while the first is still being saved.
    await expect(partners).not.toHaveAttribute("data-busy", "true");
    await page.keyboard.press("Enter");
    await expect(partners).not.toBeChecked();
  });
});

/**
 * The built screen against the drawing. Rather than compare pictures
 * (the drawing holds placeholder data), this measures the same parts in
 * both and requires the same colours, type and sizes.
 */
test.describe("matches the design: SuperAdmin.dc.html", () => {
  type Measured = Record<string, Record<string, string>>;

  const PARTS: { name: string; design: string; built: string; props: string[] }[] = [
    { name: "sidebar", design: "aside", built: ".dash-side", props: ["backgroundColor", "width", "paddingTop", "paddingLeft"] },
    { name: "sidebar link", design: ".nav a:not([aria-current])", built: ".dash .nav a:not([aria-current])", props: ["fontSize", "fontWeight", "color", "minHeight", "borderRadius", "paddingLeft"] },
    { name: "current sidebar link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color"] },
    { name: "sidebar group label", design: ".nav > div", built: ".nav-group", props: ["fontSize", "fontWeight", "letterSpacing", "textTransform", "color"] },
    { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "page kicker", design: "main header > div > div", built: ".page-kicker", props: ["fontSize", "fontWeight", "color"] },
    { name: "main area", design: "main", built: ".dash-main", props: ["paddingTop", "paddingLeft", "paddingRight"] },
    { name: "card", design: "section.card", built: "section.card", props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "paddingTop", "paddingLeft", "boxShadow"] },
    { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight"] },
    { name: "table heading", design: ".t thead th", built: ".t thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
    { name: "feature name", design: ".t tbody th div div:first-child", built: ".t tbody .row-title", props: ["fontSize", "fontWeight", "color"] },
    { name: "feature note", design: ".t tbody th div div:last-child", built: ".t tbody .row-note", props: ["fontSize", "color", "lineHeight"] },
    { name: "switch target", design: ".sw", built: ".sw", props: ["width", "height"] },
    { name: "switch track", design: ".sw > span", built: ".sw-track", props: ["width", "height", "borderTopLeftRadius"] },
    { name: "switch knob", design: ".sw > span > span", built: ".sw-knob", props: ["width", "height", "backgroundColor", "top"] },
    { name: "primary button", design: "main header .btn", built: ".page-head .btn-primary", props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "fontSize", "fontWeight", "paddingLeft"] },
    { name: "On pill", design: ".t tbody tr:nth-child(2) td:nth-child(2) span", built: ".t tbody tr:nth-child(2) td:nth-child(2) .pill", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "borderTopLeftRadius"] },
    { name: "text field", design: "td > input.field", built: "td > input.field", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight"] },
  ];

  async function measure(page: Page, side: "design" | "built"): Promise<Measured> {
    return page.evaluate(
      ({ parts, side }) => {
        const out: Record<string, Record<string, string>> = {};
        for (const part of parts) {
          const element = document.querySelector(part[side]);
          if (!element) {
            out[part.name] = { missing: part[side] };
            continue;
          }
          const style = getComputedStyle(element);
          out[part.name] = Object.fromEntries(part.props.map((p) => [p, style[p as keyof CSSStyleDeclaration] as string]));
        }
        return out;
      },
      { parts: PARTS, side },
    );
  }

  test("same colours, type and sizes for every shared part", async ({ page, browser }) => {
    await signIn(page, "owner@e2e.test");
    await page.goto("/admin/sites");
    await page.evaluate(() => document.fonts.ready);
    const built = await measure(page, "built");
    const builtFont = await page.evaluate(() => getComputedStyle(document.querySelector(".page-title")!).fontFamily);

    const designPage = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await designPage.goto(`http://localhost:${DESIGN_PORT}/SuperAdmin.dc.html`);
    await designPage.waitForSelector("main h1");
    const design = await measure(designPage, "design");
    await designPage.close();

    expect(built).toEqual(design);
    expect(builtFont).toContain("Open Sans");
  });
});
