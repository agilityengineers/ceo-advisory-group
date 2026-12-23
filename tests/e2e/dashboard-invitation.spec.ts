import { expect, test, type Page } from "@playwright/test";
import { DESIGN_PORT } from "../../playwright.config";
import { STARTING_QUESTIONS } from "../../src/features/dashboard-landing/invitation";
import { answered, DASHBOARD_ADDRESS, e2eDb, expectAccessible, expectNoSidewaysScroll, expectNotFound, expectToMatchDesign, expectWithinScreen, open, phoneAt, resetDashboard, showDashboard, signIn, type DesignPart } from "./helpers";

/** The request form on a dashboard's landing page, and the tab that decides what it asks. */
const TAB = "/admin/dashboards/chair/invitation-form";

async function resetForm() {
  const db = e2eDb();
  await db.query("delete from dashboard_requests");
  await db.query("delete from platform_form_hits");
  await db.query("delete from dashboard_group_types");
  await db.query("delete from dashboard_questions");
  for (const [sort, one] of STARTING_QUESTIONS.entries()) {
    await db.query("insert into dashboard_questions (dashboard_id, label, short_label, placeholder, kind, purpose, sort) select id, $1, $2, $3, $4, $5, $6 from dashboards where key = 'chair'", [
      one.label,
      one.shortLabel,
      one.placeholder,
      one.kind,
      one.purpose,
      sort,
    ]);
  }
}
test.beforeEach(resetForm);
test.afterAll(async () => {
  await resetForm();
  await resetDashboard();
});

const theForm = (page: Page) => page.locator("form.dl-form");
const requests = async () => (await e2eDb().query("select name, email, arrived_on, answers from dashboard_requests order by created_at")).rows;

test("the form is the one drawn", async ({ page, browser, request }) => {
  await showDashboard(request);
  await page.goto(`${DASHBOARD_ADDRESS}/`);
  const drawing = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await drawing.goto(`http://localhost:${DESIGN_PORT}/DashboardLanding.dc.html`);
  await drawing.waitForSelector("#invite form fieldset");

  // The drawing wraps each filled-in word in a tag of its own; only its styled ones are parts of the design.
  /** Every word and box of the form, and where it stands in it. */
  const parts = (at: Page) =>
    at.evaluate(() => {
      const form = document.querySelector("#invite form")!;
      const origin = form.getBoundingClientRect();
      const found: string[] = [`form | ${Math.round(origin.width)} ${Math.round(origin.height)}`];
      for (const element of form.querySelectorAll<HTMLElement>("label, legend, legend > span[style], .dl legend > span, input, button, a, p")) {
        const rect = element.getBoundingClientRect();
        if (!rect.width || rect.left < 0 || element.closest("[aria-hidden]")) continue;
        const style = getComputedStyle(element);
        const words = element instanceof HTMLInputElement ? `${element.type} ${element.placeholder}` : element.textContent!.replace(/\s+/g, " ").trim();
        // A label's own box differs: drawn around its field, built beside it. Its words are compared.
        const box = element.matches("input, button, legend") ? ` ${[rect.left - origin.left, rect.top - origin.top, rect.width, rect.height].map(Math.round).join(" ")}` : "";
        found.push(`${words} |${box} ${style.fontSize} ${element.matches("input") ? "" : `${style.fontWeight} ${style.color}`}`);
      }
      return found.sort();
    });
  expect(await parts(page)).toEqual(await parts(drawing));
  await expectAccessible(page);
});

test("a visitor asks for an invitation, puts right what is missing, and is thanked", async ({ page, request }) => {
  await showDashboard(request);
  await page.goto(`${DASHBOARD_ADDRESS}/`);
  const form = theForm(page);
  const own = form.getByLabel("What type of group do you have? Your own answer");
  await expect(own).toBeHidden();
  await form.getByLabel("Your name").fill("Pat Doe");
  await form.getByLabel("Company name").fill("Doe Coaching");
  await form.getByLabel("Phone").fill("404 555 0100");
  await form.getByLabel("Area you serve").fill("Macon, GA");
  await form.getByLabel("Key group").check();
  await form.getByLabel("Other", { exact: true }).check();
  await own.fill("A family council");
  await form.getByRole("group", { name: "Do you have a co-chair?" }).getByLabel("Yes").check();
  await form.getByRole("button", { name: "Request an invitation" }).click();

  await expect(form.getByRole("alert")).toHaveText("Your request was not sent yet. Check the fields marked below.");
  await expect(form.getByText("Enter your email address.")).toBeVisible();
  // Everything typed is still there.
  await expect(form.getByLabel("Your name")).toHaveValue("Pat Doe");
  await expect(form.getByLabel("Key group")).toBeChecked();
  await expect(own).toHaveValue("A family council");
  await expect(form.getByRole("group", { name: "Do you have a co-chair?" }).getByLabel("Yes")).toBeChecked();
  await expectAccessible(page);

  await form.getByLabel("Email").fill("pat@doe.test");
  await form.getByRole("button", { name: "Request an invitation" }).click();
  const thanks = page.getByText("Thank you. We have your request and will be in touch.");
  await expect(thanks).toBeFocused();
  await expect(form).toHaveCount(0);
  await expectAccessible(page);
  const [sent] = await requests();
  expect(sent).toMatchObject({ name: "Pat Doe", email: "pat@doe.test", arrived_on: "chair-dashboard.localhost" });
  expect(sent.answers.map((one: { shortLabel: string; answers: string[]; other?: string }) => [one.shortLabel, ...one.answers, one.other])).toEqual([
    ["Area", "Macon, GA", undefined],
    ["Type of group", "Key group", "Other", "A family council"],
    ["Co-chair", "Yes", undefined],
  ]);
});

test("the form works with scripts switched off", async ({ browser, request }) => {
  await showDashboard(request);
  const page = await (await browser.newContext({ javaScriptEnabled: false })).newPage();
  await page.goto(`${DASHBOARD_ADDRESS}/`);
  const form = theForm(page);
  for (const [label, value] of [["Your name", "Sam Roe"], ["Company name", "Roe Group"], ["Email", "sam@roe.test"], ["Phone", "404 555 0101"]]) await form.getByLabel(label).fill(value);
  await form.getByLabel("Other", { exact: true }).check();
  await expect(form.getByLabel("What type of group do you have? Your own answer")).toBeVisible();
  await form.getByRole("button", { name: "Request an invitation" }).click();
  await expect(page.getByText("Thank you. We have your request and will be in touch.")).toBeVisible();
  expect(await requests()).toHaveLength(1);
});

test("the tab, as drawn", async ({ page, browser }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, TAB);
  for (const words of [
    "These four are on every dashboard's form and cannot be switched off. They are what an invitation needs.",
    "Asked after the four above, in this order. Each dashboard keeps its own list, so a Speaker Dashboard can ask different things. Changing a question never changes a request already sent.",
    "From Group types, below",
    "Opens a box for their own answer.",
  ]) {
    await expect(page.getByText(words)).toBeVisible();
  }
  const questions = "section[aria-labelledby=db-questions]";
  const types = "section[aria-labelledby=db-types]";
  const box = ["width", "height"];
  const parts: DesignPart[] = [
    { name: "open tab", design: ".tab[aria-pressed=true]", built: ".db-tab[aria-current=page]", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...box] },
    { name: "always asked", design: "main section:nth-of-type(1)", built: "section[aria-labelledby=db-always]", props: ["marginTop", "paddingTop", ...box] },
    { name: "a question always asked", design: "main section:nth-of-type(1) span", built: ".db-chips li", props: ["backgroundColor", "color", "fontSize", "fontWeight", ...box] },
    { name: "a heading", design: "main section:nth-of-type(2) thead th", built: `${questions} thead th`, props: ["backgroundColor", "color", "fontSize", "fontWeight", ...box] },
    { name: "a question's row", design: "main section:nth-of-type(2) tbody tr", built: `${questions} tbody tr`, props: box },
    { name: "an arrow", design: "main section:nth-of-type(2) tbody .iconbtn:nth-of-type(2)", built: `${questions} tbody .iconbtn:nth-of-type(2)`, props: ["color", ...box] },
    { name: "Edit", design: "main section:nth-of-type(2) tbody .btn", built: `${questions} tbody .btn`, props: ["fontSize", "fontWeight", ...box] },
    { name: "Add a question", design: "main section:nth-of-type(2) > div:last-child", built: ".db-add", props: ["marginTop", "backgroundColor", "borderTopStyle", "borderTopLeftRadius", "paddingTop", ...box] },
    { name: "Save question", design: "main .btn.gold", built: ".db-add .btn-primary", props: ["backgroundColor", "color", ...box] },
    { name: "a group type's row", design: "main section:nth-of-type(3) tbody tr", built: `${types} tbody tr`, props: box },
    { name: "a name visitors see", design: "main section:nth-of-type(3) tbody .field", built: `${types} tbody .field`, props: ["fontSize", ...box] },
  ];
  await expectToMatchDesign(page, browser, "SuperAdminInviteForm.dc.html", parts, "main h1");
  await expectAccessible(page);
});

test("what the super admin changes is what the form asks", async ({ page, request }) => {
  await showDashboard(request);
  await signIn(page, "owner@e2e.test");
  await open(page, TAB);
  const questions = page.getByRole("region", { name: "Questions for Chair Dashboard" });
  const types = page.getByRole("region", { name: "Group types" });

  await questions.getByLabel("Question", { exact: true }).fill("How did you hear about us?");
  await expect(questions.getByLabel("Choices, one on each line")).toBeDisabled();
  await questions.getByLabel("Kind of answer").selectOption({ label: "Choose one" });
  await questions.getByRole("button", { name: "Save question" }).click();
  await expect(questions.getByText("Write at least two choices, one on each line.")).toBeVisible();
  await questions.getByLabel("Choices, one on each line").fill("A friend\nAn event");
  await answered(page, () => questions.getByRole("button", { name: "Save question" }).click());
  await expect(questions.getByRole("rowheader", { name: "How did you hear about us?" })).toBeVisible();
  // The boxes are empty again, ready for the next one.
  await expect(questions.getByLabel("Question", { exact: true })).toHaveValue("");

  // To the top with the keyboard still on it.
  for (let n = 0; n < 5; n += 1) await answered(page, () => questions.getByRole("button", { name: "Move How did you hear about us? up" }).click());
  await expect(questions.getByRole("button", { name: "Move How did you hear about us? down" })).toBeFocused();
  await answered(page, () => questions.getByRole("switch", { name: "Ask: Area you serve" }).click());
  await questions.getByRole("button", { name: "Edit Do you have a co-chair?" }).click();
  await questions.getByLabel("Question", { exact: true }).fill("Do you share your group?");
  await answered(page, () => questions.getByRole("button", { name: "Save question" }).click());

  await types.getByLabel("Name visitors see for Key Executive Program").fill("Leadership group");
  await answered(page, () => types.getByLabel("Name visitors see for Key Executive Program").press("Enter"));
  await answered(page, () => types.getByRole("switch", { name: "Offer Inside group" }).click());
  await types.getByRole("button", { name: "Add a group type" }).click();
  await types.getByLabel("Name visitors see", { exact: true }).fill("Family business");
  await answered(page, () => types.getByRole("button", { name: "Save group type" }).click());
  await expect(types.getByRole("button", { name: "Remove Family business" })).toBeVisible();
  await expectAccessible(page);

  await page.goto(`${DASHBOARD_ADDRESS}/`);
  const form = theForm(page);
  await expect(form.locator(".dl-form-more label:not(.dl-option), .dl-form-more legend")).toHaveText([/^How did you hear about us\?/, "Your domain, if you have one", /^What type of group/, /^Do you have more than one/, /^Do you share your group\?/]);
  await expect(form.getByRole("group", { name: /What type of group/ }).locator(".dl-option")).toHaveText(["Chief executive", "Small business", "Trusted advisor", "Leadership group", "Advancing leader", "Emerging leader", "Family business", "Other"]);
});

test("a chair does not find the tab", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, TAB);
});

test.describe("on a phone", () => {
  test.use(phoneAt(390));
  test("the form and the tab fit", async ({ page, request }) => {
    await showDashboard(request);
    await page.goto(`${DASHBOARD_ADDRESS}/`);
    await expectNoSidewaysScroll(page);
    await expectWithinScreen(page, "form.dl-form .dl-field, form.dl-form .dl-option, form.dl-form button");
    await signIn(page, "owner@e2e.test");
    await open(page, TAB);
    await expectNoSidewaysScroll(page);
    await expectAccessible(page);
  });
});
