import { beforeEach, describe, expect, it } from "vitest";
import { loadGuestForms, saveGuestForm, saveIndustries } from "@/features/admin/guest-forms";
import { changePage, publishPage } from "@/features/advisors/store";
import { industriesFrom, industriesText, servesLine, STARTING_INDUSTRIES } from "@/features/industries/rules";
import { professionChoices } from "@/features/leads/rules";
import { loadBoard, loadPerson } from "@/features/leads/store";
import { submitGuestRequest } from "@/features/meetings/requests";
import { DRAWN_ASK, guestRequestSchema, meetingSchema, OTHER, readDoc, readGuestForm, startingDoc, type MeetingDoc, type Program } from "@/features/meetings/rules";
import { loadPrograms, loadPublicMeeting, publishMeeting, saveMeeting } from "@/features/meetings/store";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { loadIndustries } from "@/server/industries";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { todayIn } from "@/features/time/zones";
import { makeMember, makeSite, makeUser, resetDatabase, switchOn } from "./helpers";

/**
 * Each meeting type's own guest form: the fields the super admin sets as
 * a new page's starting point, the Trusted Advisor form for leaders of
 * professional service firms, and the one industry list.
 */

const day = (offset: number) => todayIn("America/New_York", new Date(Date.now() + offset * 24 * 60 * 60 * 1000));

async function world(slug = "alpha") {
  await makeSite(slug);
  const site = (await findSiteBySlug(slug))!;
  await switchOn(site.id, "meetings");
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  const programs = await loadPrograms(site.id);
  const type = (id: string) => programs.find((program) => program.id === id)!;
  const publishNew = async (program: Program, changes: Partial<MeetingDoc> = {}) => {
    const values = meetingSchema.parse({ ...startingDoc(program, [chair.member.id]), slug: "guest-day", date: day(10), ...changes });
    const id = await saveMeeting({ siteId: site.id, id: null, values, actorUserId: chair.user.id });
    await publishMeeting({ siteId: site.id, id, actorUserId: chair.user.id });
    return id;
  };
  return { site, chair, type, publishNew, host: `${slug}.platform.test` };
}

/** What a Trusted Advisor guest types. Industries are every box ticked. */
function advisorForm(changes: Record<string, string | string[]> = {}): FormData {
  const form = new FormData();
  const fields: Record<string, string | string[]> = {
    meeting: "guest-day",
    name: "Tara Advisor",
    email: "tara@ledger.example",
    phone: "(404) 555-0123",
    company: "Ledger and Co",
    title: "Managing partner",
    profession: "Accounting and tax",
    industries: ["Manufacturing", "Construction"],
    idealClient: "Family-owned manufacturers",
    referredBy: "Sam Member",
    message: "",
    consent: "yes",
    website: "",
    ...changes,
  };
  for (const [name, value] of Object.entries(fields)) {
    for (const item of Array.isArray(value) ? value : [value]) form.append(name, item);
  }
  return form;
}

describe("the industry list's rules", () => {
  it("reads a typed list one per line, without repeats or commas", () => {
    expect(industriesFrom("Manufacturing\n\n  healthcare \nManufacturing\nOil, gas")).toEqual(["Manufacturing", "healthcare", "Oil gas"]);
    expect(industriesText(["A", "B", "C"])).toBe("A, B and C");
    expect(servesLine(["A"])).toBe("Serves A");
    expect(servesLine(["A", "B", "C"])).toBe("Serves A, B and C");
    expect(servesLine(["A", "B", "C", "D"])).toBe("Serves A, B and 2 more");
  });

  it("offers professions on the board in the site's order, then the others", () => {
    expect(professionChoices(["Marketing", "Business law", "HR and benefits"], ["Wealth planning", "business law", "", "Marketing"])).toEqual(["Marketing", "Business law", "Wealth planning"]);
  });
});

describe("a meeting type's guest form", () => {
  it("reads whatever was stored, with anything missing as drawn", () => {
    expect(readGuestForm(null)).toEqual({ ask: DRAWN_ASK, firm: false });
    expect(readGuestForm({ ask: { employees: false, profession: true }, firm: true })).toEqual({ ask: { ...DRAWN_ASK, employees: false, profession: true }, firm: true });
  });

  it("keeps a page saved before the new fields existed as it was", () => {
    const old = readDoc({ ask: { phone: true, company: false, title: true, employees: true, revenue: true, message: true } });
    expect(old.ask).toEqual({ ...DRAWN_ASK, company: false });
  });

  it("asks a Trusted Advisor guest for a profession from the list or their own, and the industries they serve", () => {
    const fields = { ...DRAWN_ASK, employees: false, revenue: false, profession: true, industries: true, idealClient: true, referredBy: true, firm: true };
    const schema = guestRequestSchema(fields, { professions: ["Accounting and tax", "Business law"], industries: ["Manufacturing", "Healthcare"] });
    const base = { name: "Tara", email: "tara@x.example", phone: "4045550123", company: "Ledger", title: "Partner", consent: "yes" };
    const errors = (input: Record<string, unknown>) => {
      const parsed = schema.safeParse(input);
      return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join("."), issue.message]));
    };
    expect(errors({ ...base, company: "", title: "" })).toEqual({
      company: "Enter your firm.",
      title: "Enter your title or role.",
      profession: "Choose your profession.",
      industries: "Choose at least one industry you serve.",
    });
    // Every message at once, with the others on the form.
    expect(errors({ ...base, name: "", consent: "" })).toEqual({
      name: "Enter your full name.",
      consent: "Tick the box to agree to be contacted. We cannot take your request without it.",
      profession: "Choose your profession.",
      industries: "Choose at least one industry you serve.",
    });
    expect(errors({ ...base, profession: "Astrology", industries: ["Space"] })).toEqual({
      profession: "Choose your profession from the list, or choose Other.",
      industries: "Choose industries from the list, or tick Other.",
    });
    expect(errors({ ...base, profession: OTHER, industryOther: "yes" })).toEqual({
      professionOther: "Enter your profession.",
      industryOtherText: "Enter the other industries you serve.",
    });
    expect(
      schema.parse({ ...base, profession: OTHER, professionOther: " Wealth  planning ", industries: ["healthcare"], industryOther: "yes", industryOtherText: "Oil and gas, Mining" }),
    ).toMatchObject({ profession: "Wealth planning", industries: ["Healthcare", "Oil and gas", "Mining"], idealClient: "", referredBy: "" });
    // One industry ticked is enough, as a single value.
    expect(schema.parse({ ...base, profession: "business law", industries: "Manufacturing" })).toMatchObject({ profession: "Business law", industries: ["Manufacturing"] });
  });
});

describe("guest forms by meeting type", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
    forgetSiteCache();
  });

  it("starts a new Trusted Advisor page with its own fields, and a Chief Executive page as before", async () => {
    const { type } = await world();
    const ta = startingDoc(type("ta"), []);
    expect(ta.ask).toEqual({
      phone: true,
      company: true,
      title: true,
      employees: false,
      revenue: false,
      profession: true,
      industries: true,
      idealClient: true,
      referredBy: true,
      message: true,
    });
    expect(type("ta").guestForm.firm).toBe(true);
    expect(startingDoc(type("ce"), []).ask).toEqual(DRAWN_ASK);
    expect(type("ce").guestForm.firm).toBe(false);
    for (const id of ["sb", "ke", "al", "el", "vi", "custom"]) expect(startingDoc(type(id), []).ask, id).toEqual(DRAWN_ASK);
  });

  it("shows the public Trusted Advisor form those fields, and the chair can turn employees and revenue back on", async () => {
    const { site, type, publishNew } = await world();
    await publishNew(type("ta"));
    const meeting = (await loadPublicMeeting(site, "guest-day"))!;
    expect(meeting.fields).toMatchObject({ employees: false, revenue: false, profession: true, industries: true, idealClient: true, referredBy: true, firm: true });
    // No Trusted Advisors page yet: the professions it starts with. The platform's industries.
    expect(meeting.choices.professions).toEqual(["Accounting and tax", "Business law", "Banking and lending", "HR and benefits", "Marketing", "Insurance and risk"]);
    expect(meeting.choices.industries).toEqual([...STARTING_INDUSTRIES]);

    const { site: beta, type: betaType, publishNew: betaPublish } = await world("beta");
    await betaPublish(betaType("ta"), { ask: { ...startingDoc(betaType("ta"), []).ask, employees: true, revenue: true } });
    expect((await loadPublicMeeting(beta, "guest-day"))!.fields).toMatchObject({ employees: true, revenue: true });
  });

  it("offers the professions of the site's published Trusted Advisors page", async () => {
    const { site, chair, type, publishNew } = await world();
    await changePage({ siteId: site.id, actorUserId: chair.user.id, change: { field: "professions", value: "Business law, Wealth planning" } });
    await publishNew(type("ta"));
    // The draft list is the chair's until they publish the page.
    expect((await loadPublicMeeting(site, "guest-day"))!.choices.professions).toEqual(["Accounting and tax", "Business law", "Banking and lending", "HR and benefits", "Marketing", "Insurance and risk"]);
    await changePage({ siteId: site.id, actorUserId: chair.user.id, change: { field: "groupName", value: "Atlanta Trusted Advisors" } });
    await publishPage({ siteId: site.id, actorUserId: chair.user.id });
    expect((await loadPublicMeeting(site, "guest-day"))!.choices.professions).toEqual(["Business law", "Wealth planning"]);
  });

  it("puts a Trusted Advisor guest on the board with their profession and industries, and the email says them", async () => {
    const { site, type, publishNew, host } = await world();
    await publishNew(type("ta"));
    expect(await submitGuestRequest(host, "203.0.113.9", advisorForm())).toMatchObject({ status: "sent" });

    const board = await loadBoard(site.id);
    expect(board.cards[0]).toMatchObject({
      name: "Tara Advisor",
      company: "Ledger and Co",
      sourceLabel: "Group meeting page · Trusted Advisor",
      profession: "Accounting and tax",
      industries: ["Manufacturing", "Construction"],
      employees: "",
      revenue: "",
    });
    expect(board.professions).toEqual(["Accounting and tax"]);
    expect(await loadPerson(site.id, board.cards[0].id)).toMatchObject({
      company: "Ledger and Co",
      title: "Managing partner",
      firm: true,
      profession: "Accounting and tax",
      industries: ["Manufacturing", "Construction"],
      idealClient: "Family-owned manufacturers",
      referredBy: "Sam Member",
    });

    const [email] = fakeWorld().sent;
    expect(email.subject).toBe("New guest request: Tara Advisor");
    expect(email.text).toContain("Firm: Ledger and Co");
    expect(email.text).toContain("Title or role: Managing partner");
    expect(email.text).toContain("Profession: Accounting and tax");
    expect(email.text).toContain("Industries served: Manufacturing and Construction");
    expect(email.text).toContain("Ideal client: Family-owned manufacturers");
    expect(email.text).toContain("Referred by: Sam Member");
    expect(email.text).not.toContain("Size:");
  });

  it("takes a profession and industries typed under Other", async () => {
    const { site, type, publishNew, host } = await world();
    await publishNew(type("ta"));
    const form = advisorForm({ profession: OTHER, professionOther: "Wealth planning", industries: [], industryOther: "yes", industryOtherText: "Aviation" });
    expect(await submitGuestRequest(host, "203.0.113.9", form)).toMatchObject({ status: "sent" });
    const [row] = await platformDb().select().from(schema.leads);
    expect(row).toMatchObject({ profession: "Wealth planning", industries: ["Aviation"] });
    expect((await loadBoard(site.id)).professions).toEqual(["Wealth planning"]);
  });

  it("leaves a Chief Executive request as it was", async () => {
    const { type, publishNew, host } = await world();
    await publishNew(type("ce"));
    const form = advisorForm({ company: "Guest Co", title: "CEO", employees: "11 to 50", revenue: "$5M to $20M", profession: "Marketing" });
    expect(await submitGuestRequest(host, "203.0.113.9", form)).toMatchObject({ status: "sent" });
    const [row] = await platformDb().select().from(schema.leads);
    // Not asked on this page, so not kept, whatever was sent.
    expect(row).toMatchObject({ employees: "11 to 50", revenue: "$5M to $20M", profession: null, industries: [], idealClient: null, referredBy: null, details: {} });
    expect(fakeWorld().sent[0].text).toContain("Company: Guest Co");
    expect(fakeWorld().sent[0].text).toContain("Size: 11 to 50 employees · $5M to $20M");
    expect(fakeWorld().sent[0].text).not.toContain("Profession");
  });
});

describe("the super admin's guest forms and industries", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
  });

  it("changes the fields new pages of a type start with, and leaves pages already made alone", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const { site, type, publishNew } = await world();
    await publishNew(type("ke"));
    const ke = (await loadGuestForms()).find((row) => row.programId === "ke")!;
    expect(ke).toMatchObject({ askRevenue: false, form: { ask: DRAWN_ASK, firm: false } });

    expect(await saveGuestForm({ programId: "ke", form: { ask: { ...DRAWN_ASK, employees: false, referredBy: true }, firm: false }, actorUserId: owner.id })).toBe(true);
    expect(await saveGuestForm({ programId: "nope", form: { ask: DRAWN_ASK, firm: false }, actorUserId: owner.id })).toBe(false);
    const programs = await loadPrograms(site.id);
    expect(startingDoc(programs.find((program) => program.id === "ke")!, []).ask).toMatchObject({ employees: false, referredBy: true });
    expect((await loadPublicMeeting(site, "guest-day"))!.fields).toMatchObject({ employees: true, referredBy: false });
    const audit = (await platformDb().select().from(schema.auditLog)).find((row) => row.action === "program.guest_form_set");
    expect(audit).toMatchObject({ action: "program.guest_form_set", targetId: "ke", actorUserId: owner.id });
  });

  it("keeps one industry list, and what people chose stays as they chose it", async () => {
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const before = await loadIndustries();
    try {
      expect(before).toEqual([...STARTING_INDUSTRIES]);
      expect(await saveIndustries({ typed: "Mining\nAviation\nmining\n", actorUserId: owner.id })).toEqual(["Mining", "Aviation"]);
      expect(await loadIndustries()).toEqual(["Mining", "Aviation"]);
    } finally {
      await saveIndustries({ typed: before.join("\n"), actorUserId: owner.id });
    }
    expect(await loadIndustries()).toEqual(before);
  });

  it("is the platform's own: no site's door reaches the industry list", async () => {
    const site = await makeSite("gamma");
    const { siteDb } = await import("@/server/db/client");
    const { sql } = await import("drizzle-orm");
    await expect(siteDb(site.id, (tx) => tx.execute(sql`select count(*) from industries`))).rejects.toThrow();
  });
});

describe("Trusted Advisor landing pages and profiles", () => {
  it("tells the AI the readers' profession and the industries they serve, not company size", async () => {
    const { buildPrompt } = await import("@/features/landing-pages/prompt");
    const { readDoc: readLanding, sizeText, isAdvisorGroup } = await import("@/features/landing-pages/rules");
    const facts = {
      industry: "Accounting",
      area: "North Atlanta",
      revenue: "Any size",
      employees: "Any size",
      angle: "",
      program: { name: "Trusted Advisor Program", who: "Professional service leaders.", format: "Half-day meetings." },
      chairFirstNames: "Ann",
      siteName: "Alpha CEO Group",
      chairCity: "",
      knownTowns: [],
      answers: [],
      meeting: null,
    };
    const advisor = buildPrompt({ ...facts, advisor: { profession: "Accounting and tax", industriesServed: ["Manufacturing", "Healthcare"] } });
    expect(advisor).toContain("Their profession: Accounting and tax");
    expect(advisor).toContain("Industries their clients are in: Manufacturing, Healthcare");
    expect(advisor).not.toContain("Company revenue");
    expect(advisor).not.toContain("Number of employees");
    const any = buildPrompt({ ...facts, advisor: { profession: "", industriesServed: [] } });
    expect(any).toContain("Their profession: Any professional service");
    expect(any).toContain("Industries their clients are in: Any");
    const company = buildPrompt({ ...facts, revenue: "$5M to $20M", advisor: null });
    expect(company).toContain("Company revenue: $5M to $20M");
    expect(company).not.toContain("Their profession");

    expect(isAdvisorGroup("ta")).toBe(true);
    expect(isAdvisorGroup("ce")).toBe(false);
    const page = readLanding({ programId: "ta", profession: "Business law", industriesServed: ["Healthcare", 7, "Healthcare"] });
    expect(page).toMatchObject({ profession: "Business law", industriesServed: ["Healthcare"] });
    expect(sizeText(page)).toBe("Business law");
    // A page made before these existed has none.
    expect(readLanding({ programId: "ce", revenue: "Over $20M" })).toMatchObject({ profession: "", industriesServed: [] });
  });

  it("keeps the industries an advisor serves on their profile, and names the change", async () => {
    const { readProfile, changedParts } = await import("@/features/advisors/rules");
    const live = readProfile({ name: "Tara" });
    expect(live.industries).toEqual([]);
    const pending = readProfile({ name: "Tara", industries: ["Manufacturing", "manufacturing", "", "Healthcare"] });
    expect(pending.industries).toEqual(["Manufacturing", "Healthcare"]);
    expect(changedParts(live, pending)).toEqual(["Industries served"]);
  });
});
