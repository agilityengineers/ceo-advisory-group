import { expect, test, type Browser } from "@playwright/test";
import { E2E_PORT } from "../../playwright.config";
import { startingDoc as eventStartingDoc } from "../../src/features/events/rules";
import { answered, e2eDb, expectAccessible, open, signIn } from "./helpers";

/**
 * Who gets a page's requests, end to end, on "redwood": chair Rory
 * publishes a meeting page and an event; co-chair Remy accepts the
 * invitation afterwards. Nothing changes by itself: each screen asks
 * Rory, and one click adds Remy to the published pages, so the form
 * names Remy too.
 */
test.describe.configure({ mode: "serial" });

const at = (pathname: string) => `http://redwood.localhost:${E2E_PORT}${pathname}`;
const dateIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

async function signInOnce(browser: Browser, email: string) {
  const context = await browser.newContext();
  await signIn(await context.newPage(), email);
  await context.close();
}

/** Rory's published pages, made before Remy has accepted. Made once, whichever test runs first. */
async function rorysPages(browser: Browser) {
  const db = e2eDb();
  const made = await db.query(`select 1 from meeting_pages m join sites s on s.id = m.site_id where s.slug = 'redwood'`);
  if (made.rowCount) return;
  await signInOnce(browser, "rory@e2e.test");
  const rory = (
    await db.query(`select m.id, m.site_id from site_members m join users u on u.id = m.user_id where u.email = 'rory@e2e.test'`)
  ).rows[0] as { id: string; site_id: string };
  const meeting = {
    programId: "ce",
    slug: "january-guest-day",
    headline: "January guest day",
    lead: "",
    who: "",
    format: "",
    date: dateIn(30),
    startTime: "08:00",
    endTime: "12:00",
    attend: "in_person",
    where: "",
    guestSeats: null,
    sections: { location: false, about: true, agenda: true, speaker: true, program: true, chair: true },
    agenda: [],
    sendTo: [rory.id],
    ask: { phone: false, company: false, title: false, employees: false, revenue: false, message: false },
  };
  await db.query(`insert into meeting_pages (site_id, program_id, slug, status, draft, published, published_at) values ($1, 'ce', 'january-guest-day', 'published', $2, $2, now())`, [
    rory.site_id,
    JSON.stringify(meeting),
  ]);
  const event = { ...eventStartingDoc([rory.id]), slug: "redwood-summit", name: "Redwood summit", startDate: dateIn(40), endDate: dateIn(40), where: "100 Main St" };
  await db.query(`insert into events (site_id, slug, status, draft, published, published_at) values ($1, 'redwood-summit', 'published', $2, $2, now())`, [
    rory.site_id,
    JSON.stringify(event),
  ]);
  // Remy accepts the invitation only now, by signing in.
  await signInOnce(browser, "remy@e2e.test");
}

test("a co-chair who joins after a meeting page was published is not named on its form until the chair adds them", async ({ page, browser }) => {
  await rorysPages(browser);
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(at("/meetings/january-guest-day"));
  await expect(guest.locator(".mtg-form-intro")).toHaveText("Tell us a little about you. Your request goes to Rory Chair, who will confirm your seat.");

  await signIn(page, "rory@e2e.test");
  await open(page, "/dashboard/redwood/meetings");
  const question = page.getByRole("region", { name: "Who gets guest requests" });
  const offer = question.getByRole("group", { name: /^Remy Cochair became a co-chair/ });
  await expect(offer).toContainText(
    "Remy Cochair became a co-chair after this page was published. Its guest requests do not go to Remy Cochair, and the form does not name Remy Cochair.",
  );
  await expect(offer.getByRole("listitem")).toHaveText([/^January guest day, /]);
  await expect(offer).toContainText("Adding Remy Cochair changes the published page straight away: the form will name Remy Cochair too.");
  await expectAccessible(page);

  await answered(page, () => question.getByRole("button", { name: "Send requests to Remy Cochair" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Done. Remy Cochair now gets the guest requests from January guest day, and the form names them." })).toBeVisible();
  await expect(page.getByRole("region", { name: "Who gets guest requests" })).toHaveCount(0);

  await guest.reload();
  await expect(guest.locator(".mtg-form-intro")).toHaveText("Tell us a little about you. Your request goes to Rory Chair and Remy Cochair, who will confirm your seat.");
  await guest.context().close();
});

test("on Events, the chair can leave an event as it is, and is not asked again", async ({ page, browser }) => {
  await rorysPages(browser);
  await signIn(page, "rory@e2e.test");
  await open(page, "/dashboard/redwood/events");
  const question = page.getByRole("region", { name: "Who hosts your events" });
  await expect(question).toContainText("Remy Cochair became a co-chair after this event was published. Remy Cochair is not a host and does not get its sign-ups.");
  await expect(question.getByRole("button", { name: "Make Remy Cochair a host" })).toBeVisible();
  await expectAccessible(page);

  await answered(page, () => question.getByRole("button", { name: "Leave as is" }).click());
  await expect(page.getByRole("status").filter({ hasText: "Done. Nothing was changed." })).toBeVisible();
  await open(page, "/dashboard/redwood/events");
  await expect(page.getByRole("region", { name: "Who hosts your events" })).toHaveCount(0);
});
