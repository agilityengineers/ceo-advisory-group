import { beforeEach, describe, expect, it } from "vitest";
import { connectAiKey } from "@/features/landing-pages/keys";
import { ARRANGE_LABEL, ARRANGES, arrangePages, countPages, pagesText, SHOW_LABEL, SHOWS, summaryText, type ListedPage } from "@/features/landing-pages/list";
import { generateLandingPage, listLandingPages, publishLandingPage, saveLandingPage } from "@/features/landing-pages/store";
import { editSchema, type GenerateInput } from "@/features/landing-pages/rules";
import { loadLandingPage } from "@/features/landing-pages/store";
import { makeSiteContext } from "@/server/auth/guards";
import { ensureReferenceData } from "@/server/bootstrap";
import { getSiteFeatures } from "@/server/features";
import { resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

/**
 * "Your landing pages": how the list is counted, found, shown and
 * arranged, and what the store hands it to do that with.
 */

let made = 0;
/** One page on the list. Newest first, as the store hands them over: a later call is an older page. */
function listed(title: string, changes: Partial<ListedPage> = {}): ListedPage {
  made += 1;
  const [who, where] = title.split(" · ");
  return {
    id: `page-${made}`,
    title,
    slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    audience: "Chief Executive",
    status: "published",
    hasChanges: false,
    visits: 0,
    interviewClicks: 0,
    industry: who.split(" ")[0],
    area: where ?? "",
    groupType: "Chief Executive",
    groupOrder: 1,
    ...changes,
  };
}

const small = { groupType: "Small Business", groupOrder: 2, audience: "Small Business" };
const key = { groupType: "Key Executive", groupOrder: 4, audience: "Key Executive" };

/** Seven pages, newest first, the way a chair's list might stand after a few months. */
function pages(): ListedPage[] {
  return [
    listed("Restaurant owners · Buckhead", { ...small, status: "draft", industry: "Restaurants" }),
    listed("Healthcare CEOs · Alpharetta", { status: "draft" }),
    listed("Manufacturing executives · North Atlanta", { ...key, visits: 17 }),
    listed("Home services owners · Gwinnett County", { ...small, industry: "Home services", visits: 88, interviewClicks: 6 }),
    listed("Construction CEOs · North Atlanta", { visits: 132, interviewClicks: 4 }),
    listed("Manufacturing CEOs · Marietta", { industry: "manufacturing ", visits: 61, interviewClicks: 2, hasChanges: true }),
    listed("Manufacturing CEOs · North Atlanta", { visits: 214, interviewClicks: 9 }),
  ];
}

const outline = (groups: { label: string; pages: ListedPage[] }[]) => groups.map((group) => [group.label, ...group.pages.map((page) => page.title)]);
const titles = (groups: { pages: ListedPage[] }[]) => groups.flatMap((group) => group.pages.map((page) => page.title));

describe("the list's rules, on their own", () => {
  it("counts the pages, the published ones, the drafts and those with changes waiting", () => {
    expect(countPages(pages())).toEqual({ all: 7, published: 5, draft: 2, changes: 1 });
    expect(countPages([])).toEqual({ all: 0, published: 0, draft: 0, changes: 0 });
  });

  it("puts the pages under their group type, in the platform's order, by name within each", () => {
    expect(outline(arrangePages(pages(), {}))).toEqual([
      ["Chief Executive", "Construction CEOs · North Atlanta", "Healthcare CEOs · Alpharetta", "Manufacturing CEOs · Marietta", "Manufacturing CEOs · North Atlanta"],
      ["Small Business", "Home services owners · Gwinnett County", "Restaurant owners · Buckhead"],
      ["Key Executive", "Manufacturing executives · North Atlanta"],
    ]);
    // Asking for it by name gives the same list.
    expect(outline(arrangePages(pages(), { arrange: "group", show: "all", find: "" }))).toEqual(outline(arrangePages(pages(), {})));
  });

  it("puts the pages under their industry, whatever capitals or spaces it was typed with", () => {
    expect(outline(arrangePages(pages(), { arrange: "industry" }))).toEqual([
      ["Construction", "Construction CEOs · North Atlanta"],
      ["Healthcare", "Healthcare CEOs · Alpharetta"],
      ["Home services", "Home services owners · Gwinnett County"],
      // One heading for "Manufacturing" and "manufacturing ", by area, then by group type.
      ["Manufacturing", "Manufacturing CEOs · Marietta", "Manufacturing CEOs · North Atlanta", "Manufacturing executives · North Atlanta"],
      ["Restaurants", "Restaurant owners · Buckhead"],
    ]);
  });

  it("puts the pages under their local area", () => {
    expect(outline(arrangePages(pages(), { arrange: "area" }))).toEqual([
      ["Alpharetta", "Healthcare CEOs · Alpharetta"],
      ["Buckhead", "Restaurant owners · Buckhead"],
      ["Gwinnett County", "Home services owners · Gwinnett County"],
      ["Marietta", "Manufacturing CEOs · Marietta"],
      ["North Atlanta", "Construction CEOs · North Atlanta", "Manufacturing CEOs · North Atlanta", "Manufacturing executives · North Atlanta"],
    ]);
  });

  it("keeps a page with nothing to go under, last, under a heading of its own", () => {
    const list = [listed("Untitled page", { industry: "", area: "", groupType: "" }), listed("Other CEOs · Other", { industry: "Other" }), listed("Banking CEOs · Midtown")];
    expect(outline(arrangePages(list, { arrange: "industry" }))).toEqual([
      ["Banking", "Banking CEOs · Midtown"],
      // An industry a chair really called "Other" is not mixed up with the pages that have none.
      ["Other", "Other CEOs · Other"],
      ["Other pages", "Untitled page"],
    ]);
    expect(arrangePages(list, { arrange: "group" }).map((group) => group.label)).toEqual(["Chief Executive", "Other pages"]);
    const keys = arrangePages(list, { arrange: "industry" }).map((group) => group.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("lists the newest first as one list, exactly as the store hands it over", () => {
    const list = pages();
    const groups = arrangePages(list, { arrange: "newest" });
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe("");
    expect(titles(groups)).toEqual(list.map((page) => page.title));
  });

  it("lists the busiest first, with the pages nobody can open yet after them", () => {
    expect(titles(arrangePages(pages(), { arrange: "visits" }))).toEqual([
      "Manufacturing CEOs · North Atlanta",
      "Construction CEOs · North Atlanta",
      "Home services owners · Gwinnett County",
      "Manufacturing CEOs · Marietta",
      "Manufacturing executives · North Atlanta",
      // Drafts have no counts to show: by name.
      "Healthcare CEOs · Alpharetta",
      "Restaurant owners · Buckhead",
    ]);
    expect(titles(arrangePages(pages(), { arrange: "clicks" }))).toEqual([
      "Manufacturing CEOs · North Atlanta",
      "Home services owners · Gwinnett County",
      "Construction CEOs · North Atlanta",
      "Manufacturing CEOs · Marietta",
      "Manufacturing executives · North Atlanta",
      "Healthcare CEOs · Alpharetta",
      "Restaurant owners · Buckhead",
    ]);
    // A page taken down keeps its counts, but they are not on show, so they do not move it up.
    const takenDown = [listed("Old CEOs · Decatur", { status: "draft", visits: 900 }), listed("New CEOs · Decatur", { visits: 1 })];
    expect(titles(arrangePages(takenDown, { arrange: "visits" }))).toEqual(["New CEOs · Decatur", "Old CEOs · Decatur"]);
    // Equal visits: the page that brought more requests comes first.
    const level = [listed("A CEOs · Decatur", { visits: 5, interviewClicks: 1 }), listed("B CEOs · Decatur", { visits: 5, interviewClicks: 3 })];
    expect(titles(arrangePages(level, { arrange: "visits" }))).toEqual(["B CEOs · Decatur", "A CEOs · Decatur"]);
  });

  it("shows only the published pages, the drafts, or the pages with changes waiting", () => {
    expect(titles(arrangePages(pages(), { show: "draft" }))).toEqual(["Healthcare CEOs · Alpharetta", "Restaurant owners · Buckhead"]);
    expect(titles(arrangePages(pages(), { show: "published" }))).toHaveLength(5);
    expect(titles(arrangePages(pages(), { show: "changes" }))).toEqual(["Manufacturing CEOs · Marietta"]);
    // A heading with nothing under it is left out.
    expect(arrangePages(pages(), { show: "draft" }).map((group) => group.label)).toEqual(["Chief Executive", "Small Business"]);
  });

  it("finds a page by any of its words: its name, industry, area, group type or page name", () => {
    const find = (text: string) => titles(arrangePages(pages(), { find: text, arrange: "newest" }));
    expect(find("marietta")).toEqual(["Manufacturing CEOs · Marietta"]);
    expect(find("  MANUFACTURING   north ")).toEqual(["Manufacturing executives · North Atlanta", "Manufacturing CEOs · North Atlanta"]);
    expect(find("small business")).toEqual(["Restaurant owners · Buckhead", "Home services owners · Gwinnett County"]);
    expect(find("home-services")).toEqual(["Home services owners · Gwinnett County"]);
    expect(find("restaurants")).toEqual(["Restaurant owners · Buckhead"]);
    // Finding and showing work together, and nothing found is an empty list.
    expect(titles(arrangePages(pages(), { find: "north", show: "draft" }))).toEqual([]);
    expect(arrangePages(pages(), { find: "plumbing" })).toEqual([]);
    expect(arrangePages([], {})).toEqual([]);
  });

  it("does not change the list it was given", () => {
    const list = pages();
    const before = list.map((page) => page.id);
    for (const arrange of ARRANGES) arrangePages(list, { arrange });
    expect(list.map((page) => page.id)).toEqual(before);
  });

  it("says how many pages there are in plain words", () => {
    expect(pagesText(1)).toBe("1 page");
    expect(pagesText(4)).toBe("4 pages");
    expect(summaryText(countPages(pages()), 7)).toBe("7 pages: 5 published, 2 drafts.");
    expect(summaryText({ all: 3, published: 2, draft: 1, changes: 0 }, 3)).toBe("3 pages: 2 published, 1 draft.");
    expect(summaryText({ all: 3, published: 3, draft: 0, changes: 0 }, 3)).toBe("3 pages, all published.");
    expect(summaryText({ all: 2, published: 0, draft: 2, changes: 0 }, 2)).toBe("2 pages, all drafts.");
    expect(summaryText({ all: 1, published: 1, draft: 0, changes: 0 }, 1)).toBe("1 page, published.");
    expect(summaryText({ all: 1, published: 0, draft: 1, changes: 0 }, 1)).toBe("1 page, a draft.");
    expect(summaryText(countPages(pages()), 2)).toBe("Showing 2 of 7 pages.");
    expect(summaryText(countPages(pages()), 0)).toBe("Showing 0 of 7 pages.");
    expect(summaryText(countPages([]), 0)).toBe("");
  });

  it("names every choice in plain words, in sentence case", () => {
    expect(SHOWS.map((show) => SHOW_LABEL[show])).toEqual(["Every page", "Published", "Drafts", "Changes not published"]);
    expect(ARRANGES.map((arrange) => ARRANGE_LABEL[arrange])).toEqual(["Group type", "Industry", "Local area", "Newest first", "Most visits", "Most interview clicks"]);
  });
});

describe("what the store hands the list", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
  });

  const input = (changes: Partial<GenerateInput> = {}): GenerateInput => ({
    industry: "Manufacturing",
    programId: "ce",
    area: "North Atlanta",
    revenue: "$5M to $20M",
    employees: "Any size",
    angle: "",
    meetingMode: "next",
    meetingId: "",
    provider: "anthropic",
    answers: [],
    ...changes,
  });

  async function world(slug: string) {
    await makeSite(slug);
    const site = (await findSiteBySlug(slug))!;
    const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
    await switchOn(site.id, "ai_landing_pages");
    const viewer = {
      userId: chair.user.id,
      email: chair.user.email,
      name: chair.user.email,
      isSuperAdmin: false,
      memberships: [{ memberId: chair.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair" as const, capabilities: null }],
    };
    const context = makeSiteContext(viewer, site, await getSiteFeatures(site.id))!;
    await connectAiKey(context, "anthropic", "sk-ant-test-key-for-the-landing-list-0001");
    return { site, chair, generate: (changes: Partial<GenerateInput> = {}) => generateLandingPage(context, input(changes)) };
  }

  it("gives each page its industry, its area, its group type and where that type sits in the order", async () => {
    const { site, chair, generate } = await world("alpha");
    const first = await generate();
    await generate({ industry: "Home services", programId: "sb", area: "Gwinnett County", revenue: "Any size" });
    await generate({ industry: "Manufacturing", programId: "ke", area: "North Atlanta", revenue: "Any size" });
    await publishLandingPage({ siteId: site.id, id: first, actorUserId: chair.user.id });

    const list = await listLandingPages(site.id);
    // Newest first, which is what "Newest first" keeps.
    expect(list.map((page) => [page.industry, page.area, page.groupType, page.status])).toEqual([
      ["Manufacturing", "North Atlanta", "Key Executive", "draft"],
      ["Home services", "Gwinnett County", "Small Business", "draft"],
      ["Manufacturing", "North Atlanta", "Chief Executive", "published"],
    ]);
    const order = Object.fromEntries(list.map((page) => [page.groupType, page.groupOrder]));
    expect(order["Chief Executive"]).toBeLessThan(order["Small Business"]);
    expect(order["Small Business"]).toBeLessThan(order["Key Executive"]);

    expect(arrangePages(list, {}).map((group) => [group.label, group.pages.length])).toEqual([
      ["Chief Executive", 1],
      ["Small Business", 1],
      ["Key Executive", 1],
    ]);
    expect(arrangePages(list, { arrange: "industry" }).map((group) => [group.label, group.pages.length])).toEqual([
      ["Home services", 1],
      ["Manufacturing", 2],
    ]);
    expect(countPages(list)).toEqual({ all: 3, published: 1, draft: 2, changes: 0 });
  });

  it("files a page under the area's name as the chair rewrote it, and counts a published page with changes waiting", async () => {
    const { site, chair, generate } = await world("alpha");
    const id = await generate({ area: "north atlanta and the towns around it" });
    await publishLandingPage({ siteId: site.id, id, actorUserId: chair.user.id });
    const page = (await loadLandingPage(site.id, id))!;
    const { draft } = page;
    const values = editSchema.parse({ slug: draft.slug, meeting: draft.meeting, sections: draft.sections, memberVideos: draft.memberVideos, copy: { ...draft.copy, areaName: "Roswell" }, chairs: draft.chairs, articles: draft.articles });
    await saveLandingPage({ siteId: site.id, id, values, actorUserId: chair.user.id });

    const [item] = await listLandingPages(site.id);
    expect(item.area).toBe("Roswell");
    expect(item.hasChanges).toBe(true);
    expect(countPages([item])).toEqual({ all: 1, published: 1, draft: 0, changes: 1 });
    expect(arrangePages([item], { show: "changes", arrange: "area" }).map((group) => group.label)).toEqual(["Roswell"]);
  });

  it("lists one site's pages only", async () => {
    const alpha = await world("alpha");
    const bravo = await world("bravo");
    await alpha.generate();
    await bravo.generate({ industry: "Construction", area: "Marietta" });
    expect((await listLandingPages(alpha.site.id)).map((page) => page.industry)).toEqual(["Manufacturing"]);
    expect((await listLandingPages(bravo.site.id)).map((page) => page.industry)).toEqual(["Construction"]);
  });
});
