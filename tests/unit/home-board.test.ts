import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { loadHomeSite, setHomeSite } from "@/features/admin/main-site/store";
import { submitInterviewRequest } from "@/features/interview/requests";
import { loadBoard } from "@/features/leads/store";
import { setAccountLevel } from "@/server/account-levels";
import { ensureMainSite, ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { forgetFreePages } from "@/server/free-pages";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findHomeSite, forgetSiteCache } from "@/server/tenancy/sites";
import { makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

/** The home site: whose board takes requests that belong to no chair, and copies from free chairs' pages. */

const ROOT = "platform.test";
const FREE = "/of/ga/macon/chief-executive/jane-doe/interview";
let main: Awaited<ReturnType<typeof ensureMainSite>>;
let home: Awaited<ReturnType<typeof makeSite>>;
let free: Awaited<ReturnType<typeof makeSite>>;
const owner = { isSuperAdmin: true, userId: "" };

beforeEach(async () => {
  await resetDatabase();
  await ensureReferenceData();
  resetFakeWorld();
  forgetSiteCache();
  forgetFreePages();
  main = await ensureMainSite({ name: "CEO Advisory Group" });
  owner.userId = (await makeUser("owner@platform.test", { superAdmin: true })).id;
  // The owner's own chair site, with its chair told about new people.
  home = await makeSite("home");
  await makeMember(home.id, "chair", "clarence@home.test");
  // A free chair with a page on the main domain.
  free = await makeSite("jane");
  const { member } = await makeMember(free.id, "chair", "jane@jane.test");
  await platformDb().insert(schema.chairProfiles).values({ siteId: free.id, memberId: member.id, firstName: "Jane", lastName: "Doe" });
  const [group] = await platformDb().insert(schema.groups).values({ siteId: free.id, city: "Macon", state: "Georgia", programId: "ce" }).returning();
  await platformDb().insert(schema.groupChairs).values({ siteId: free.id, groupId: group.id, memberId: member.id });
  await setAccountLevel({ siteId: free.id, level: "free", actorUserId: owner.userId, how: "by_hand" });
});

function form(changes: Record<string, string> = {}): FormData {
  const data = new FormData();
  const fields = { from: "front", name: "Pat Prospect", email: "pat@prospect.test", phone: "(404) 555-0199", company: "Prospect Works", title: "CEO", city: "Atlanta", state: "GA", employees: "11 to 50", revenue: "$5M to $20M", message: "", consent: "yes", website: "", ...changes };
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
const leads = async () => (await platformDb().select().from(schema.leads)).map((lead) => ({ site: lead.siteId, through: lead.cameThrough, via: lead.viaChair, city: lead.city, state: lead.state, label: lead.sourceLabel }));
const toldAbout = (name: string) => fakeWorld().sent.filter((mail) => mail.text?.includes(name)).map((mail) => mail.to).sort();

describe("choosing the home site", () => {
  it("is the super admin's alone, and one chair site with a full account at most", async () => {
    await expect(setHomeSite({ isSuperAdmin: false, userId: owner.userId }, home.id)).rejects.toThrow();
    await expect(loadHomeSite({ isSuperAdmin: false })).rejects.toThrow();
    await expect(setHomeSite(owner, main.id)).rejects.toThrow("Choose a chair site.");
    await expect(setHomeSite(owner, free.id)).rejects.toThrow("has a free account");
    expect(await findHomeSite()).toBeNull();

    expect(await setHomeSite(owner, home.id)).toEqual({ name: home.name });
    expect((await findHomeSite())?.id).toBe(home.id);
    expect(await loadHomeSite(owner)).toMatchObject({ homeId: home.id, choices: [{ siteId: home.id, address: "home.platform.test" }] });
    // Another one takes over: there is never a second.
    const other = await makeSite("other");
    await setHomeSite(owner, other.id);
    expect((await platformDb().select().from(schema.sites).where(eq(schema.sites.isHome, true))).map((site) => site.slug)).toEqual(["other"]);
    await expect(platformDb().update(schema.sites).set({ isHome: true }).where(eq(schema.sites.id, home.id))).rejects.toThrow();
    await expect(platformDb().update(schema.sites).set({ isHome: true }).where(eq(schema.sites.id, main.id))).rejects.toThrow();
    expect(await setHomeSite(owner, null)).toEqual({ name: null });
    expect(await findHomeSite()).toBeNull();
  });
});

describe("a request on the general site", () => {
  it("with no home site, stays on the main site's own board, as before", async () => {
    await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/interview");
    expect(await leads()).toEqual([{ site: main.id, through: "own", via: null, city: "Atlanta", state: "GA", label: "Front page" }]);
    expect(toldAbout("Pat Prospect")).toEqual(["owner@platform.test"]);
  });

  it("with a home site, lands on its board as from the general site, and its team is told", async () => {
    await setHomeSite(owner, home.id);
    const { state, handOff } = await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/interview");
    expect(state).toEqual({ status: "sent" });
    // Nobody's calendar comes next: the general site names no chair.
    expect(handOff).toBeNull();
    expect(await leads()).toEqual([{ site: home.id, through: "general", via: null, city: "Atlanta", state: "GA", label: "Front page · platform.test" }]);
    expect(toldAbout("Pat Prospect")).toEqual(["clarence@home.test"]);
    // The city and state are still asked: the general site's form, not a chair's.
    expect((await submitInterviewRequest(ROOT, "203.0.113.9", form({ city: "", state: "" }), "/interview")).state.errors).toHaveProperty("city");
  });

  it("keeps the home site's own people apart from the rest on its board", async () => {
    await setHomeSite(owner, home.id);
    await submitInterviewRequest(ROOT, "203.0.113.9", form(), "/interview");
    await submitInterviewRequest("home.platform.test", "203.0.113.9", form({ name: "Olive Own", email: "olive@own.test" }), "/interview");
    await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "chair", name: "Fay Free", email: "fay@free.test" }), FREE);
    const board = await loadBoard(home.id);
    expect(board.cards.map((card) => [card.name, card.cameThrough, card.viaChair, card.place]).sort()).toEqual([
      ["Fay Free", "other_chair", "Jane Doe", "Macon, GA"],
      ["Olive Own", "own", "", ""],
      ["Pat Prospect", "general", "", "Atlanta, GA"],
    ]);
  });
});

describe("a request on a free chair's page", () => {
  it("is the chair's own, and the home board keeps a copy that nobody is emailed about", async () => {
    await setHomeSite(owner, home.id);
    await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "chair" }), FREE);
    expect((await leads()).sort((a, b) => a.through.localeCompare(b.through))).toEqual([
      { site: home.id, through: "other_chair", via: "Jane Doe", city: "Macon", state: "GA", label: "Chair page · Jane Doe" },
      { site: free.id, through: "own", via: null, city: null, state: null, label: "Chair page" },
    ]);
    const [copy] = await platformDb().select().from(schema.leads).where(eq(schema.leads.siteId, home.id));
    expect(copy.viaSiteId).toBe(free.id);
    // Only the free chair hears of it.
    expect(toldAbout("Pat Prospect")).toEqual(["jane@jane.test"]);
  });

  it("keeps no copy with no home site, or on the home site's own pages", async () => {
    await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "chair" }), FREE);
    expect((await leads()).map((lead) => lead.site)).toEqual([free.id]);
    await setHomeSite(owner, home.id);
    await submitInterviewRequest("home.platform.test", "203.0.113.9", form({ from: "chair", email: "second@prospect.test" }), "/interview");
    expect((await leads()).filter((lead) => lead.through === "other_chair")).toEqual([]);
  });

  it("a copy outlives the chair's site, without it", async () => {
    await setHomeSite(owner, home.id);
    await submitInterviewRequest(ROOT, "203.0.113.9", form({ from: "chair" }), FREE);
    await platformDb().delete(schema.sites).where(eq(schema.sites.id, free.id));
    expect(await leads()).toEqual([{ site: home.id, through: "other_chair", via: "Jane Doe", city: "Macon", state: "GA", label: "Chair page · Jane Doe" }]);
  });
});
