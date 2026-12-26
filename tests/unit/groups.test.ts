import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { inviteAdvisor } from "@/features/advisors/invite";
import { hostsOf } from "@/features/advisors/public";
import { submitIntroduction } from "@/features/advisors/requests";
import { groupWords, introNote, joinNames } from "@/features/advisors/rules";
import { loadPublicPage, publishPage, signInFacts } from "@/features/advisors/store";
import { loadFrontPageView, PUBLIC_LINKS } from "@/features/front-page/view";
import { groupChairsOf, toPublicGroup } from "@/features/groups/public";
import {
  genericGroupName,
  genericGroupTitle,
  groupDashboardName,
  groupPublicName,
  groupPublicNameStart,
  internalNameProblems,
  isPrivateIdentifier,
  mentionedInternalName,
} from "@/features/groups/rules";
import { loadSiteGroups } from "@/features/groups/store";
import { MeetingError, loadPublicMeeting, publishMeeting, saveMeeting } from "@/features/meetings/store";
import { meetingSchema, startingDoc, type Program } from "@/features/meetings/rules";
import { PROGRAMS } from "@/features/programs/programs.data";
import { claimInvitations } from "@/server/auth/viewer";
import { ensureReferenceData } from "@/server/bootstrap";
import { platformDb, schema } from "@/server/db/client";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { makeGroup, makeMember, makeSite, makeUser, resetDatabase, switchOn, verifyTaGroup } from "./helpers";

/**
 * Groups as the site's own records: the rules on their own, then the
 * owner's acceptance check on a site shaped like Alpharetta. Clarence
 * chairs, Laird co-chairs the Chief Executive group, and Clarence alone
 * chairs the Trusted Advisor group, whose Vistage number is TA 01533.
 */

describe("group names, on their own", () => {
  it("says the generic wording until the chair gives a public name", () => {
    expect(genericGroupName("Trusted Advisor")).toBe("our Trusted Advisor group");
    expect(genericGroupName("Founders group")).toBe("our Founders group");
    expect(genericGroupName("")).toBe("our group");
    expect(genericGroupTitle("Chief Executive")).toBe("Chief Executive group");
    expect(groupPublicName({ publicName: "", type: "Trusted Advisor" })).toBe("our Trusted Advisor group");
    expect(groupPublicNameStart({ publicName: "", type: "Trusted Advisor" })).toBe("Our Trusted Advisor group");
    expect(groupPublicName({ publicName: " Alpharetta Trusted Advisors ", type: "Trusted Advisor" })).toBe("Alpharetta Trusted Advisors");
    expect(groupDashboardName({ internalName: "TA 01533", publicName: "Alpharetta Trusted Advisors", type: "Trusted Advisor" })).toBe("TA 01533");
    expect(groupDashboardName({ internalName: "", publicName: "", type: "Trusted Advisor" })).toBe("Trusted Advisor group");
  });

  it("finds a Vistage number however it is written, and leaves names of words alone", () => {
    const names = ["TA 01533", "Alpharetta CEOs"];
    for (const text of ["Members of TA 01533", "ta-01533 advisors", "The TA01533 group", "Group 01533 meets monthly", "ta 01533"]) {
      expect(mentionedInternalName(text, names), text).toBe("TA 01533");
    }
    for (const text of ["Alpharetta Trusted Advisors", "Call 404-555-0153", "Room 015330", "Alpharetta CEOs meet monthly", ""]) {
      expect(mentionedInternalName(text, names), text).toBeNull();
    }
    expect(isPrivateIdentifier("CE 7120")).toBe(true);
    expect(isPrivateIdentifier("Alpharetta CEOs")).toBe(false);
    expect(internalNameProblems({ headline: "TA 01533 advisors", intro: "Hello" }, names)).toEqual({ headline: expect.stringMatching(/TA 01533.*private/) });
  });

  it("gives visitors a group without its internal name", () => {
    const group = toPublicGroup({
      id: "g",
      publicName: "",
      type: "Trusted Advisor",
      programId: "ta",
      city: "Alpharetta",
      state: "GA",
      description: "",
      linksTo: "advisors",
      chairMemberIds: ["clarence"],
      ...({ internalName: "TA 01533" } as object),
    } as Parameters<typeof toPublicGroup>[0]);
    expect(JSON.stringify(group)).not.toContain("01533");
    expect(group).toMatchObject({ name: "our Trusted Advisor group", title: "Trusted Advisor group", named: false });
    expect(groupWords(group, "Vistage Trusted Advisor group")).toEqual({
      pill: "Vistage Trusted Advisor group",
      memberOf: "our Vistage Trusted Advisor group",
      title: "Our Vistage Trusted Advisor group",
    });
    expect(groupWords({ name: "Alpharetta Trusted Advisors", named: true }, "Vistage Trusted Advisor group").pill).toBe(
      "Alpharetta Trusted Advisors · Vistage Trusted Advisor group",
    );
  });

  it("names a group's chairs, or every chair when none of them has signed in", () => {
    const chairs = [{ memberId: "clarence", name: "Clarence Williams" }, { memberId: "laird", name: "Laird Carmichael" }, { name: "Invited" }];
    expect(groupChairsOf(chairs, { chairMemberIds: ["clarence"] }).map((chair) => chair.name)).toEqual(["Clarence Williams"]);
    expect(groupChairsOf(chairs, { chairMemberIds: ["laird", "clarence"] }).map((chair) => chair.name)).toEqual(["Clarence Williams", "Laird Carmichael"]);
    expect(groupChairsOf(chairs, { chairMemberIds: ["gone"] })).toEqual(chairs);
    expect(groupChairsOf(chairs, null)).toEqual(chairs);
  });
});

describe("the owner's acceptance check", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
    resetFakeWorld();
  });

  const CE: Program = (() => {
    const seed = PROGRAMS.find((program) => program.id === "ce")!;
    return { ...seed, exploreUrl: seed.url };
  })();
  const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  async function alpharetta() {
    await makeSite("alpharetta");
    const site = (await findSiteBySlug("alpharetta"))!;
    const clarence = await makeMember(site.id, "chair", "clarence@alpharetta.test");
    const laird = await makeMember(site.id, "co_chair", "laird@alpharetta.test");
    const profile = (memberId: string, firstName: string, lastName: string) =>
      platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId, firstName, lastName });
    await profile(clarence.member.id, "Clarence", "Williams");
    await profile(laird.member.id, "Laird", "Carmichael");
    await platformDb().update(schema.sites).set({ chairsMode: "co" }).where(eq(schema.sites.id, site.id));
    const ce = await makeGroup(site.id, { programId: "ce", internalName: "CE 7120", chairIds: [clarence.member.id, laird.member.id] });
    const ta = await verifyTaGroup(site.id, { internalName: "TA 01533", chairIds: [clarence.member.id] });
    await switchOn(site.id, "trusted_advisors");
    const actor = { userId: clarence.user.id, name: "Clarence Williams" };
    return { site, clarence, laird, ce, ta, actor };
  }

  it("names only Clarence on the Trusted Advisors page and in its introduction wording, and never prints 01533", async () => {
    const w = await alpharetta();
    await publishPage({ siteId: w.site.id, actorUserId: w.clarence.user.id });
    const page = (await loadPublicPage(w.site))!;
    expect(JSON.stringify(page)).not.toContain("01533");
    expect(page.group).toMatchObject({ name: "our Trusted Advisor group", named: false });

    const { view } = await loadFrontPageView(w.site, "published", PUBLIC_LINKS, { articles: false });
    // The front page shows both chairs: the site-wide Co-chairs setting is unchanged.
    expect(view.chairs.map((chair) => chair.name)).toEqual(["Clarence Williams", "Laird Carmichael"]);
    const hosts = hostsOf(view, page.group);
    expect(hosts.map((host) => host.name)).toEqual(["Clarence Williams"]);
    expect(introNote(page.doc.introTo, joinNames(hosts.map((host) => host.name), "or"), "page")).toBe("Your request goes to the advisor and to Clarence Williams.");
    expect(groupWords(page.group, "Vistage Trusted Advisor group").memberOf).toBe("our Vistage Trusted Advisor group");

    // The advisor sign-in names the group the same way.
    expect(JSON.stringify(await signInFacts(w.site.id))).not.toContain("01533");
  });

  it("emails an introduction to Clarence and the advisor only", async () => {
    const w = await alpharetta();
    await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann Adams", email: "ann@firm.example", profession: "Business law" } });
    const advisor = await makeUser("ann@firm.example");
    await claimInvitations({ userId: advisor.id, email: "ann@firm.example" });
    // The invitation names no Vistage number either.
    expect(JSON.stringify(fakeWorld().sent)).not.toContain("01533");
    await publishPage({ siteId: w.site.id, actorUserId: w.clarence.user.id });
    resetFakeWorld();

    const form = new FormData();
    const fields = { name: "Gia Guest", email: "gia@example.com", company: "Guest Co", group: "Small Business", advisor: "ann-adams", need: "Planning to sell.", key: "", website: "" };
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    const result = await submitIntroduction("alpharetta.platform.test", "10.9.0.1", form);
    expect(result.sent).toMatchObject({ advisorEmailedTo: "ann@firm.example", teamEmailedTo: ["clarence@alpharetta.test"] });
    // The advisor and Clarence get the request; Gia gets word that it arrived.
    expect(fakeWorld().sent.map((mail) => mail.to).sort()).toEqual(["ann@firm.example", "clarence@alpharetta.test", "gia@example.com"]);
    const advisorMail = fakeWorld().sent.find((mail) => mail.to === "ann@firm.example")!;
    expect(advisorMail.text).toContain("Clarence Williams has a copy of this request.");
    expect(advisorMail.text).not.toContain("Laird");
  });

  it("still names both Clarence and Laird on the Chief Executive meeting page", async () => {
    const w = await alpharetta();
    const values = meetingSchema.parse({ ...startingDoc(CE, [w.clarence.member.id, w.laird.member.id]), slug: "january-19", date: day(30) });
    const id = await saveMeeting({ siteId: w.site.id, id: null, values, actorUserId: w.clarence.user.id });
    await publishMeeting({ siteId: w.site.id, id, actorUserId: w.clarence.user.id });
    const meeting = (await loadPublicMeeting(w.site, "january-19"))!;
    expect(meeting.group?.id).toBe(w.ce.id);
    expect(JSON.stringify(meeting)).not.toContain("7120");
    const { view } = await loadFrontPageView(w.site, "published", PUBLIC_LINKS, { articles: false });
    expect(groupChairsOf(view.everyChair, meeting.group).map((chair) => chair.name)).toEqual(["Clarence Williams", "Laird Carmichael"]);

    // With the front page set to one chair, the meeting page still names both: it follows its group.
    await platformDb().update(schema.sites).set({ chairsMode: "single" }).where(eq(schema.sites.id, w.site.id));
    const single = (await loadFrontPageView(w.site, "published", PUBLIC_LINKS, { articles: false })).view;
    expect(groupChairsOf(single.everyChair, meeting.group).map((chair) => chair.name)).toEqual(["Clarence Williams", "Laird Carmichael"]);
  });

  it("refuses meeting page wording that names a group by its Vistage number", async () => {
    const w = await alpharetta();
    const values = meetingSchema.parse({ ...startingDoc(CE, [w.clarence.member.id]), slug: "ce-7120-guest-day", headline: "Guest day at CE 7120" });
    const error = await saveMeeting({ siteId: w.site.id, id: null, values, actorUserId: w.clarence.user.id }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MeetingError);
    expect((error as MeetingError).errors).toMatchObject({ headline: expect.stringMatching(/private/), slug: expect.stringMatching(/internal Vistage group name or number/) });
  });

  it("ticks a chair or co-chair who joins later on every group, which the chair can untick", async () => {
    const w = await alpharetta();
    const site = w.site;
    await platformDb().insert(schema.invitations).values({ siteId: site.id, email: "nora@alpharetta.test", role: "co_chair" });
    const nora = await makeUser("nora@alpharetta.test");
    await claimInvitations({ userId: nora.id, email: "nora@alpharetta.test" });
    const [membership] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, nora.id));
    const groups = await loadSiteGroups(site.id);
    for (const group of groups) expect(group.chairMemberIds).toContain(membership.id);
    // Another site's groups are not touched.
    const other = await makeSite("bravo");
    const otherGroup = await makeGroup(other.id, { programId: "ce" });
    expect(await platformDb().select().from(schema.groupChairs).where(eq(schema.groupChairs.groupId, otherGroup.id))).toEqual([]);
  });
});
