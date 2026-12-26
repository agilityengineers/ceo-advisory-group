import { expect, test, type Page } from "@playwright/test";
import {
  acceptDialogs,
  answered,
  expectAccessible,
  expectNotFound,
  expectToMatchDesign,
  fakeServices,
  open,
  sidebarLinks,
  signIn,
  type DesignPart,
} from "./helpers";

/**
 * Team & access, end to end: who is listed, inviting, what each assistant
 * can use, and who may remove whom. Runs in order.
 */
test.describe.configure({ mode: "serial" });

const TEAM = "/dashboard/alpha/team";
const person = (page: Page, name: string | RegExp) => page.locator(".t tbody tr").filter({ hasText: name });
const access = (page: Page, screen: string, who: string) => page.getByRole("switch", { name: `${screen} for ${who}` });

async function setSwitch(page: Page, screen: string, who: string, on: boolean) {
  const toggle = access(page, screen, who);
  if ((await toggle.getAttribute("aria-checked")) !== String(on)) await answered(page, () => toggle.click());
  await expect(toggle).toHaveAttribute("aria-checked", String(on));
  await expect(toggle).not.toHaveAttribute("data-busy", "true");
}

test("lists the people who can sign in, as drawn", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  await expect(page.getByRole("heading", { level: 1, name: "Team & access" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveText([
    "People who can sign in",
    "Invite a person",
    "What each assistant can use",
    "This site has co-chairs",
    "What each role can do",
  ]);
  await expect(page.locator(".t thead th")).toHaveText(["Person", "Role", "Can manage", "Status", "Remove"]);

  const alice = person(page, "(you)");
  await expect(alice).toContainText("alice@e2e.test");
  await expect(alice.locator("td").nth(0)).toHaveText("Chair");
  await expect(alice.locator("td").nth(1)).toHaveText("Everything");
  await expect(alice.locator("td").nth(2)).toHaveText("Active");
  // Nobody removes themselves, and a chair's role is not a choice.
  await expect(alice.getByRole("button")).toHaveCount(0);
  await expect(alice.getByRole("combobox")).toHaveCount(0);

  const amy = person(page, "amy@e2e.test");
  await expect(amy).toContainText("Amy Assistant");
  await expect(amy.getByRole("combobox", { name: "Role for Amy Assistant" })).toHaveValue("assistant");
  await expect(amy.locator("td").nth(1)).toHaveText("Group meeting pages and guest requests");
  await expect(amy.getByRole("button", { name: "Remove Amy Assistant" })).toBeVisible();

  await expect(page.getByText("They get an email with a link to set their own password.")).toBeVisible();
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText(["Co-chair", "Assistant"]);
});

test("a chair invites an assistant, who shows as Invite sent and is emailed in the chair's name", async ({ page, request }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);

  await page.getByLabel("Email address").fill("not-an-address");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter the person's email address." })).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue("not-an-address");

  await page.getByLabel("Email address").fill("Zoe@e2e.test");
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Assistant" });
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status").filter({ hasText: "An invitation is on its way to zoe@e2e.test as assistant." })).toBeVisible();
  await expect(page.getByLabel("Email address")).toHaveValue("");

  const zoe = person(page, "zoe@e2e.test");
  await expect(zoe.locator("td").nth(2)).toHaveText("Invite sent");
  await expect(zoe.locator("td").nth(1)).toHaveText("Group meeting pages and guest requests");

  // Sent from the invite address, with the chair's name as the sender.
  const mail = (await fakeServices(request)).sent.filter((m) => m.to === "zoe@e2e.test");
  expect(mail).toHaveLength(1);
  expect(mail[0]).toMatchObject({ from: "invitation@localhost", fromName: "Alice Example", via: "platform" });

  // The same address cannot be invited twice.
  await page.getByLabel("Email address").fill("zoe@e2e.test");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "An invitation is already waiting for that address." })).toBeVisible();
});

test("an assistant starts with two screens; the chair switches one more on, and off again", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  // The starting point, set before the assistant has even signed in.
  await expect(access(page, "Group meeting pages", "zoe@e2e.test")).toBeChecked();
  await expect(access(page, "Guests & leads", "zoe@e2e.test")).toBeChecked();
  await expect(access(page, "Front page", "zoe@e2e.test")).not.toBeChecked();
  await expect(access(page, "Profile & integrations", "zoe@e2e.test")).not.toBeChecked();
  // Events is switched off for this site, so it is not offered.
  await expect(access(page, "Events", "zoe@e2e.test")).toHaveCount(0);

  await setSwitch(page, "Front page", "zoe@e2e.test", true);
  await page.reload();
  await expect(access(page, "Front page", "zoe@e2e.test")).toBeChecked();
  await expect(person(page, "zoe@e2e.test").locator("td").nth(1)).toHaveText(
    "Front page, Group meeting pages and Guests & leads",
  );

  // The assistant signs in and has exactly those screens, checked by address.
  await signIn(page, "zoe@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/front-page$/);
  expect(await sidebarLinks(page)).toEqual(["Front page", "Group meeting pages", "Guests & leads"]);
  await expect(page.getByText("Signed in as")).toContainText("Assistant");
  for (const section of ["profile", "team", "chair-page", "speakers", "add-ons"]) {
    await expectNotFound(page, `/dashboard/alpha/${section}`);
  }

  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  await expect(person(page, "zoe@e2e.test").locator("td").nth(2)).toHaveText("Active");
  await setSwitch(page, "Front page", "zoe@e2e.test", false);

  await signIn(page, "zoe@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/meetings$/);
  expect(await sidebarLinks(page)).toEqual(["Group meeting pages", "Guests & leads"]);
  await expectNotFound(page, "/dashboard/alpha/front-page");
});

test("an assistant given Profile & integrations sees the connection state but no key controls", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "alice@e2e.test");
  // One service connected and one not, so both states can be seen.
  await open(page, "/dashboard/alpha/profile");
  const chairView = page.locator('[data-integration="sendgrid"]');
  await chairView.getByRole("button", { name: "Disconnect" }).click();
  await expect(chairView.locator(".pill")).toHaveText("Not connected");
  await open(page, TEAM);
  await setSwitch(page, "Profile & integrations", "zoe@e2e.test", true);

  await signIn(page, "zoe@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/profile$/);
  await open(page, "/dashboard/alpha/profile");
  const cloudflare = page.locator('[data-integration="cloudflare"]');
  await expect(cloudflare.locator(".pill")).toHaveText("Connected");
  await expect(cloudflare).toContainText("Connected on");
  // No last four, and nothing to press.
  await expect(cloudflare).not.toContainText("Key ending in");
  await expect(cloudflare.getByRole("button")).toHaveCount(0);
  expect(await page.content()).not.toContain("5150");
  const sendgrid = page.locator('[data-integration="sendgrid"]');
  await expect(sendgrid.locator(".pill")).toHaveText("Not connected");
  await expect(sendgrid.getByRole("button")).toHaveCount(0);
  await expect(sendgrid).toContainText("Only a chair can connect a service.");

  // They edit the chair's profile, chosen by name, since they have none of their own.
  await expect(page.getByRole("combobox", { name: "Chair you are editing" }).locator("option")).toHaveText(["Alice Example"]);
  await expect(page.locator("section").filter({ hasText: "Who can change this page" }).last()).not.toContainText("Team & access");
});

test("an assistant given Team & access can invite and remove assistants, and nothing more", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  await setSwitch(page, "Team & access", "zoe@e2e.test", true);
  await setSwitch(page, "Profile & integrations", "zoe@e2e.test", false);

  await signIn(page, "zoe@e2e.test");
  await open(page, TEAM);
  // Only Assistant can be invited, and nobody's access can be changed, their own included.
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText(["Assistant"]);
  await expect(page.getByRole("heading", { name: "What each assistant can use" })).toHaveCount(0);
  await expect(page.getByRole("switch")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: /^Role for/ })).toHaveCount(0);

  // No remove control on the chair or on themselves; one on the other assistant.
  await expect(person(page, "alice@e2e.test").getByRole("button")).toHaveCount(0);
  await expect(person(page, "(you)").getByRole("button")).toHaveCount(0);
  await expect(person(page, "(you)")).toContainText("zoe@e2e.test");
  await expect(person(page, "amy@e2e.test").getByRole("button", { name: "Remove Amy Assistant" })).toBeVisible();

  await page.getByLabel("Email address").fill("temp@e2e.test");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(person(page, "temp@e2e.test").locator("td").nth(2)).toHaveText("Invite sent");
  await person(page, "temp@e2e.test").getByRole("button", { name: "Remove temp@e2e.test" }).click();
  await expect(person(page, "temp@e2e.test")).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Removed." })).toBeVisible();
});

test("only the super admin can remove a co-chair or make one an assistant", async ({ page }) => {
  acceptDialogs(page);
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  await page.getByLabel("Email address").fill("cara@e2e.test");
  await page.getByLabel("Role", { exact: true }).selectOption({ label: "Co-chair" });
  await page.getByRole("button", { name: "Send invite" }).click();
  const cara = person(page, "cara@e2e.test");
  await expect(cara.locator("td").nth(1)).toHaveText("Everything, the same as the chair");
  await expect(cara.locator("td").nth(2)).toHaveText("Invite sent");

  // The co-chair signs in: a chair like any other, beginning with a guided set-up of their own.
  await signIn(page, "cara@e2e.test");
  await expect(page).toHaveURL(/\/dashboard\/alpha\/get-started$/);
  await expect(page.getByText("Signed in as")).toContainText("Co-chair");
  // Their own profile starts empty.
  await open(page, "/dashboard/alpha/profile");
  await expect(page.getByLabel("First name")).toHaveValue("");
  const chooser = page.getByRole("combobox", { name: "Chair you are editing" });
  await expect(chooser.locator("option")).toHaveText(["Alice Example", "cara@e2e.test"]);
  await page.getByLabel("First name").fill("Cara");
  await page.getByLabel("Last name").fill("Cochair");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Saved." })).toBeVisible();
  // Alice's profile is untouched, and can be opened from the same select.
  await chooser.selectOption({ label: "Alice Example" });
  await expect(page).toHaveURL(/\?chair=/);
  await expect(page.getByLabel("First name")).toHaveValue("Alice");

  // The chair sees the co-chair with no remove control and no role choice.
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  const caraRow = person(page, "cara@e2e.test");
  await expect(caraRow).toContainText("Cara Cochair");
  await expect(caraRow.locator("td").nth(0)).toHaveText("Co-chair");
  await expect(caraRow.getByRole("combobox")).toHaveCount(0);
  await expect(caraRow.getByRole("button")).toHaveCount(0);

  // The super admin has both.
  await signIn(page, "owner@e2e.test");
  await open(page, TEAM);
  const ownerView = person(page, "cara@e2e.test");
  await ownerView.getByRole("combobox", { name: "Role for Cara Cochair" }).selectOption({ label: "Assistant" });
  await expect(page.getByRole("status").filter({ hasText: "Role changed." })).toBeVisible();
  await expect(ownerView.locator("td").nth(1)).toHaveText("Group meeting pages and guest requests");
  await expect(person(page, "alice@e2e.test").getByRole("button", { name: /^Remove/ })).toBeVisible();

  await ownerView.getByRole("button", { name: "Remove Cara Cochair" }).click();
  await expect(person(page, "cara@e2e.test")).toHaveCount(0);

  // Removed means no way in.
  await signIn(page, "cara@e2e.test");
  await expect(page.getByRole("heading", { name: "Your account is not linked to a site yet" })).toBeVisible();
  await expectNotFound(page, TEAM);
});

test("Co-chair is offered only while the Co-chairs feature is on for the site", async ({ page }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/sites");
  const coChairs = page.getByRole("switch", { name: "Co-chairs for bravo.localhost" });
  await coChairs.click();
  await expect(coChairs).not.toBeChecked();
  await expect(coChairs).not.toHaveAttribute("data-busy", "true");

  await signIn(page, "bob@e2e.test");
  await open(page, "/dashboard/bravo/team");
  await expect(page.getByLabel("Role", { exact: true }).locator("option")).toHaveText(["Assistant"]);
  await expect(page.getByRole("heading", { name: /This site has/ })).toHaveCount(0);
  await expect(page.getByText("This site has no assistants yet. Invite one above.")).toBeVisible();
});

test("another site's chair, and an assistant without this screen, cannot open it", async ({ page }) => {
  await signIn(page, "bob@e2e.test");
  await expectNotFound(page, TEAM);
  await signIn(page, "amy@e2e.test");
  await expectNotFound(page, TEAM);
});

test("meets WCAG AA", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  await expectAccessible(page);
  // And as the assistant sees it.
  await signIn(page, "zoe@e2e.test");
  await open(page, TEAM);
  await expectAccessible(page);
});

test("the access switches work from the keyboard", async ({ page }) => {
  await signIn(page, "alice@e2e.test");
  await open(page, TEAM);
  const speakers = access(page, "Speakers", "Amy Assistant");
  await speakers.focus();
  await page.keyboard.press("Space");
  await expect(speakers).toBeChecked();
  await expect(speakers).not.toHaveAttribute("data-busy", "true");
  await page.keyboard.press("Enter");
  await expect(speakers).not.toBeChecked();
});

test.describe("matches the design: TeamAccess.dc.html", () => {
  const PARTS: DesignPart[] = [
    { name: "current sidebar link", design: '.nav a[aria-current="page"]', built: '.dash .nav a[aria-current="page"]', props: ["backgroundColor", "color"] },
    { name: "page title", design: "main h1", built: ".page-title", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "columns", design: "main > div", built: ".cols", props: ["marginTop", "columnGap", "rowGap", "alignItems"] },
    { name: "left column", design: "main > div > div:first-child", built: ".col-main", props: ["flexGrow", "flexBasis", "rowGap"] },
    { name: "right column", design: "main > div > div:last-child", built: ".col-side", props: ["flexGrow", "flexBasis", "rowGap"] },
    { name: "card", design: 'section[aria-labelledby="pe-h"]', built: 'section[aria-labelledby="pe-h"]', props: ["backgroundColor", "borderTopLeftRadius", "borderTopColor", "borderTopWidth", "paddingTop", "paddingLeft", "boxShadow", "marginTop"] },
    { name: "card heading", design: "section.card .h2", built: "section.card .h2", props: ["fontSize", "fontWeight", "color", "lineHeight"] },
    { name: "help text", design: "section.card .help", built: "section.card .help", props: ["fontSize", "color", "lineHeight", "marginTop"] },
    { name: "table heading", design: ".t thead th", built: ".t thead th", props: ["backgroundColor", "fontSize", "fontWeight", "letterSpacing", "textTransform", "color", "paddingTop", "paddingLeft"] },
    { name: "person name", design: ".t tbody th div div:first-child", built: ".t tbody th div div:first-child", props: ["fontSize", "fontWeight", "color"] },
    { name: "person email", design: ".t tbody th div div:last-child", built: ".t tbody th div div:last-child", props: ["fontSize", "color"] },
    { name: "role as text", design: ".t tbody tr:first-child td:nth-child(2) div", built: ".t tbody tr:first-child td:nth-child(2) div", props: ["fontSize", "fontWeight", "color"] },
    { name: "role choice", design: ".t select", built: ".t select", props: ["minHeight", "paddingLeft", "paddingTop", "borderTopColor", "borderTopLeftRadius", "fontSize", "color", "backgroundColor"] },
    { name: "can manage", design: ".t tbody td:nth-child(3) div", built: ".t tbody td:nth-child(3) div", props: ["fontSize", "lineHeight", "color"] },
    { name: "Active pill", design: ".t tbody tr:first-child td:nth-child(4) span", built: ".t tbody tr:first-child td:nth-child(4) span", props: ["backgroundColor", "color", "fontSize", "fontWeight", "paddingLeft", "paddingTop", "borderTopLeftRadius"] },
    { name: "Invite sent pill", design: ".t tbody tr:last-child td:nth-child(4) span", built: ".t tbody .pill-warn", props: ["backgroundColor", "color", "fontSize", "fontWeight"] },
    { name: "remove button", design: ".iconbtn", built: ".iconbtn", props: ["width", "height", "color", "borderTopLeftRadius", "backgroundColor"] },
    { name: "invite row", design: 'section[aria-labelledby="in-h"] > div', built: ".invite-row", props: ["marginTop", "columnGap", "rowGap", "alignItems", "flexWrap"] },
    { name: "email field", design: "#in-email", built: "#in-email", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight", "paddingLeft"] },
    { name: "role field", design: "#in-role", built: "#in-role", props: ["borderTopColor", "borderTopLeftRadius", "fontSize", "color", "minHeight"] },
    { name: "send button", design: 'section[aria-labelledby="in-h"] .btn', built: 'section[aria-labelledby="in-h"] .btn', props: ["backgroundColor", "color", "minHeight", "borderTopLeftRadius", "borderTopColor", "fontSize", "fontWeight", "paddingLeft"] },
    { name: "co-chairs card", design: 'section[aria-labelledby="co-h"]', built: 'section[aria-labelledby="co-h"]', props: ["borderTopWidth", "borderTopColor", "borderTopLeftRadius", "paddingTop", "paddingLeft"] },
    { name: "co-chairs point", design: 'section[aria-labelledby="co-h"] li', built: ".ticks li", props: ["fontSize", "lineHeight", "color", "columnGap", "display"] },
    { name: "co-chairs tick", design: 'section[aria-labelledby="co-h"] li > span:first-child', built: ".ticks svg", props: ["color", "marginTop"] },
    { name: "co-chairs point name", design: 'section[aria-labelledby="co-h"] li span span', built: ".ticks strong", props: ["fontWeight", "color"] },
    { name: "co-chairs list", design: 'section[aria-labelledby="co-h"] ul', built: ".ticks", props: ["marginTop", "rowGap", "paddingLeft", "listStyleType"] },
    { name: "front page link", design: 'section[aria-labelledby="co-h"] a', built: 'section[aria-labelledby="co-h"] a', props: ["fontSize", "fontWeight", "color", "minHeight", "marginTop", "textDecorationLine"] },
    { name: "role name", design: 'section[aria-labelledby="ro-h"] dt', built: ".roles dt", props: ["fontSize", "fontWeight", "color"] },
    { name: "role description", design: 'section[aria-labelledby="ro-h"] dd', built: ".roles dd", props: ["fontSize", "lineHeight", "color", "marginTop", "marginLeft"] },
    { name: "roles list", design: 'section[aria-labelledby="ro-h"] dl', built: ".roles", props: ["marginTop", "rowGap"] },
    // The access switches are not drawn on this screen; they use the switch drawn across the dashboard.
  ];

  test("same colours, type and sizes for every shared part", async ({ page, browser }) => {
    await signIn(page, "alice@e2e.test");
    await open(page, TEAM);
    // A row waiting on an invitation, as drawn.
    await page.getByLabel("Email address").fill("drawn@e2e.test");
    await page.getByRole("button", { name: "Send invite" }).click();
    await expect(person(page, "drawn@e2e.test").locator("td").nth(2)).toHaveText("Invite sent");
    await expect(page.getByLabel("Email address")).toHaveValue("");

    await expectToMatchDesign(page, browser, "TeamAccess.dc.html", PARTS);

    // The switches added to this screen are the ones drawn on the super admin screen.
    const toggle = await page.getByRole("switch").first().boundingBox();
    expect(toggle).toMatchObject({ width: 56, height: 44 });
  });
});
