import { expect, test } from "@playwright/test";
import { open, signIn } from "./helpers";

test("smoke", async ({ page }) => {
  await signIn(page, "fay@e2e.test");
  await signIn(page, "finn@e2e.test");
  await signIn(page, "fay@e2e.test");
  await open(page, "/dashboard/foxtrot/meetings");
  await page.screenshot({ path: "/tmp/claude-0/s/755472994860/scratchpad/shots/list-empty.png", fullPage: true });
  await page.getByRole("link", { name: "New group meeting page" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New group meeting page");
  await page.waitForLoadState("networkidle");
  await page.screenshot({ path: "/tmp/claude-0/s/755472994860/scratchpad/shots/setup-new.png", fullPage: true });
  await open(page, "/dashboard/foxtrot/leads");
  await page.screenshot({ path: "/tmp/claude-0/s/755472994860/scratchpad/shots/board-empty.png", fullPage: true });
});
