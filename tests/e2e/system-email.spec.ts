import { expect, test } from "@playwright/test";
import { expectAccessible, expectNotFound, fakeServices, open, signIn } from "./helpers";

/**
 * The super admin's Email screen, and the address SendGrid reports to.
 * The messages themselves are checked where each is sent: a guest's
 * confirmation on the meeting page, a speaker's link on Speakers, and so on.
 */

test("Email lists what the platform sent for every site, and is the super admin's alone", async ({ page, request }) => {
  await signIn(page, "owner@e2e.test");
  await open(page, "/admin/email");
  await expect(page.getByRole("heading", { level: 1, name: "Email" })).toBeVisible();

  // Where email comes from, and that nobody has to read those addresses.
  const how = page.locator('[aria-labelledby="el-how-h"]');
  await expect(how).toContainText("invitation@localhost");
  await expect(how).toContainText("noreply@localhost");
  await expect(how).toContainText("SendGrid is not reporting back yet");
  await expect(how).toContainText("/api/sendgrid/events");

  // Every message the stand-in mailbox holds is on the list, whichever site sent it.
  const sent = (await fakeServices(request)).sent;
  const table = page.getByRole("region", { name: "Messages" });
  if (sent.length === 0) {
    await expect(page.getByText("Nothing has been sent yet.")).toBeVisible();
  } else {
    await expect(table.getByRole("columnheader")).toHaveText(["Sent", "To", "Message", "What became of it"]);
    await expect(table.getByRole("row").nth(1)).toContainText(sent.at(-1)!.to);
    // Nothing is really sent here, and the list says so in plain words.
    await expect(table.getByRole("row").nth(1)).toContainText("Written down only");

    await page.getByLabel("Show").selectOption({ label: "Invitations" });
    await expect(page.getByRole("status").filter({ hasText: /message/ })).toBeVisible();
    if (await table.count()) await expect(table.getByRole("row").nth(1)).toContainText(/invitation|Speaker link/i);
    await page.getByLabel("Show").selectOption({ label: "Every message" });
    await page.getByLabel("Find a message").fill("nobody at all");
    await expect(page.getByText("No message matches that.")).toBeVisible();
  }
  await expectAccessible(page);

  // A chair has no such screen.
  await signIn(page, "alice@e2e.test");
  await expectNotFound(page, "/admin/email");
});

test("SendGrid's address believes nothing that is not signed", async ({ request }) => {
  const body = JSON.stringify([{ event: "bounce", email: "anyone@example.com", sg_message_id: "abc.def", timestamp: 1767225600 }]);
  // No key is set here, so nothing is believed and SendGrid is told to try later.
  const unsigned = await request.post("/api/sendgrid/events", { data: body, headers: { "content-type": "application/json" } });
  expect(unsigned.status()).toBe(503);
  const forged = await request.post("/api/sendgrid/events", {
    data: body,
    headers: { "content-type": "application/json", "x-twilio-email-event-webhook-signature": "forged", "x-twilio-email-event-webhook-timestamp": "1767225600" },
  });
  expect(forged.status()).toBe(503);
});
