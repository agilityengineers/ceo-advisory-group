import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { inviteAdvisor } from "@/features/advisors/invite";
import { submitIntroduction } from "@/features/advisors/requests";
import {
  advisorVisible,
  applyPageChange,
  changedParts,
  introNote,
  introRecipients,
  MASKED,
  professionsFrom,
  publicContact,
  readPage,
  readProfile,
  startingPage,
  STARTING_DISCLAIMER,
  type ProfileInput,
} from "@/features/advisors/rules";
import { loadSelf, saveSelf, setOwnContactShown, uploadSelfFile } from "@/features/advisors/self";
import {
  AdvisorError,
  approveChanges,
  changePage,
  discardChanges,
  loadAdvisorForChair,
  loadPublicAdvisor,
  loadPublicPage,
  loadSetup,
  newMembersKey,
  openAdvisorResource,
  publishPage,
  removeAdvisor,
  requestVerification,
  savePageGroupName,
  saveAdvisorByChair,
  setAdvisorMembersOnly,
  setContactShown,
  setRule,
  uploadAdvisorFileByChair,
} from "@/features/advisors/store";
import { loadTargets } from "@/features/chair-page/targets";
import { loadBoard } from "@/features/leads/store";
import { resolveAdvisorAccess } from "@/server/auth/advisor-access";
import { makeSiteContext } from "@/server/auth/guards";
import { tellAdvisorDecision } from "@/features/advisors/decisions";
import { claimInvitations, type Viewer } from "@/server/auth/viewer";
import { advisorDb, platformDb, schema, siteDb } from "@/server/db/client";
import { getSiteFeatures, setSiteFeature } from "@/server/features";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { hostingAddressSite, isAppPath } from "@/server/tenancy/host";
import { findSiteBySlug, forgetSiteCache } from "@/server/tenancy/sites";
import { buildNav } from "@/ui/nav";
import { makeMember, makeSite, makeUser, resetDatabase, seedProgram, switchOn, teamMail, verifyTaGroup } from "./helpers";

const pdf = (name = "guide.pdf") => new File([Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(64, 1)])], name, { type: "application/pdf" });
const png = (name = "me.png") =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)])], name, { type: "image/png" });

/** A site whose group the super admin has verified, with the page switched on. */
async function world(slug = "alpha", options: { verified?: boolean; on?: boolean } = {}) {
  await makeSite(slug);
  await seedProgram("ta");
  const site = (await findSiteBySlug(slug))!;
  const chair = await makeMember(site.id, "chair", `chair@${slug}.test`);
  await platformDb().insert(schema.chairProfiles).values({ siteId: site.id, memberId: chair.member.id, firstName: "Cara", lastName: "Chair" });
  if (options.verified !== false) {
    await verifyTaGroup(site.id, { internalName: "TA 01533", publicName: "Alpha Advisors", chairIds: [chair.member.id] });
    if (options.on !== false) await switchOn(site.id, "trusted_advisors");
  }
  const chairViewer: Viewer = {
    userId: chair.user.id,
    email: chair.user.email,
    name: "Cara Chair",
    isSuperAdmin: false,
    memberships: [{ memberId: chair.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: "chair", capabilities: null }],
  };
  const actor = { userId: chair.user.id, name: "Cara Chair" };
  return { site, chair, chairViewer, actor, host: `${slug}.platform.test` };
}

/** Invites an advisor and signs them in, as their invitation link would. */
async function advisorIn(w: Awaited<ReturnType<typeof world>>, name: string, email: string, profession = "Business law") {
  const invited = await inviteAdvisor({ site: w.site, actor: w.actor, values: { name, email, profession } });
  const user = await makeUser(email);
  await claimInvitations({ userId: user.id, email });
  const members = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, user.id));
  const viewer: Viewer = {
    userId: user.id,
    email,
    name,
    isSuperAdmin: false,
    memberships: members.map((m) => ({ memberId: m.id, siteId: m.siteId, siteSlug: w.site.slug, siteName: w.site.name, role: m.role, capabilities: null })),
  };
  return { id: invited.id, user, viewer };
}

const contact = { email: "ann@firm.example", phone: "(404) 555-0199", booking: "https://cal.example/ann", website: "https://firm.example", linkedin: "https://www.linkedin.com/in/ann-example" };

function profileValues(changes: Partial<ProfileInput> = {}): ProfileInput {
  return {
    name: "Ann Adams",
    title: "Partner",
    firm: "Adams CPA",
    profession: "Accounting and tax",
    photoFileId: null,
    line: "Helps owners keep more of what they earn.",
    about: "Twenty years in tax.",
    services: ["Tax planning", "Audits"],
    referral: { kind: "Family-owned firms", size: "$5M to $50M", situation: "Planning a sale" },
    contact,
    videoLink: "",
    resources: [],
    quote: { text: "", by: "" },
    ...changes,
  };
}

function introForm(changes: Record<string, string> = {}): FormData {
  const form = new FormData();
  const fields = { name: "Gia Guest", email: "gia@example.com", company: "Guest Co", group: "Small Business", advisor: "", need: "Planning to sell my company.", key: "", website: "", ...changes };
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  return form;
}

describe("Trusted Advisors rules, on their own", () => {
  it("starts as drawn: every section on, both brands on, requests to the advisor and the chair, the example disclaimer", () => {
    const page = startingPage();
    expect(page).toMatchObject({
      sections: { why: true, filter: true, intro: true },
      membersOnly: false,
      introTo: "both",
      brands: { vistage: true, own: true },
      disclaimer: STARTING_DISCLAIMER,
    });
    expect(page.professions).toEqual(["Accounting and tax", "Business law", "Banking and lending", "HR and benefits", "Marketing", "Insurance and risk"]);
    expect(readPage({})).toEqual(startingPage());
  });

  it("reads the professions typed with commas, without repeats", () => {
    expect(professionsFrom(" Tax ,Law,, tax , Banking ")).toEqual(["Tax", "Law", "Banking"]);
    const changed = applyPageChange(startingPage(), { field: "professions", value: "Tax, Law" });
    expect(changed.professions).toEqual(["Tax", "Law"]);
    expect(applyPageChange(startingPage(), { field: "brand", key: "vistage", value: false }).brands).toEqual({ vistage: false, own: true });
  });

  it("sends a request where the chair chose, and to the chairs when no advisor was chosen", () => {
    expect(introRecipients("both", true)).toEqual({ advisor: true, chairs: true });
    expect(introRecipients("chair", true)).toEqual({ advisor: false, chairs: true });
    expect(introRecipients("advisor", true)).toEqual({ advisor: true, chairs: false });
    expect(introRecipients("advisor", false)).toEqual({ advisor: false, chairs: true });
    expect(introNote("both", "Cara Chair", "profile")).toBe("Your request goes to the advisor and to Cara Chair.");
    expect(introNote("chair", "Cara Chair", "page")).toBe("Your request goes to Cara Chair.");
  });

  it("replaces private contact details with fixed text and keeps nothing of them", () => {
    const hidden = publicContact(contact, false);
    const text = JSON.stringify(hidden);
    for (const value of Object.values(contact)) expect(text).not.toContain(value);
    expect(text).toContain(MASKED.email);
    expect(publicContact(contact, true)).toMatchObject({ kind: "shown", email: contact.email });
  });

  it("shows a members-only advisor or page only to members", () => {
    expect(advisorVisible({ pageMembersOnly: false, advisorMembersOnly: false, member: false })).toBe(true);
    expect(advisorVisible({ pageMembersOnly: false, advisorMembersOnly: true, member: false })).toBe(false);
    expect(advisorVisible({ pageMembersOnly: true, advisorMembersOnly: false, member: false })).toBe(false);
    expect(advisorVisible({ pageMembersOnly: true, advisorMembersOnly: true, member: true })).toBe(true);
  });

  it("keeps the advisor's sign-in and screens on the app's own address, and the page on the site's", () => {
    expect(isAppPath("/advisor")).toBe(true);
    expect(isAppPath("/advisor/sign-in")).toBe(true);
    expect(isAppPath("/advisor/mike/preview")).toBe(true);
    expect(isAppPath("/trusted-advisors")).toBe(false);
    expect(isAppPath("/advisors")).toBe(false);
    expect(hostingAddressSite("my-app.replit.app", "/advisor/sign-in", "clarence", "example.com")).toBeNull();
    expect(hostingAddressSite("my-app.replit.app", "/trusted-advisors", "clarence", "example.com")).toBe("clarence.example.com");
  });

  it("names the parts of a profile an advisor changed", () => {
    const live = readProfile({ name: "Ann", contact: { email: "a@b.co" } });
    expect(changedParts(live, readProfile({ name: "Ann", contact: { email: "c@d.co" }, services: ["Tax"] }))).toEqual(["Services", "Contact details"]);
  });
});

describe("Trusted Advisors", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
    forgetSiteCache();
  });

  describe("the verification lock", () => {
    it("keeps the page and its switch off until the super admin verifies the group, and asking emails the super admin", async () => {
      const w = await world("alpha", { verified: false });
      expect((await getSiteFeatures(w.site.id)).isOn("trusted_advisors")).toBe(false);
      await expect(setSiteFeature({ siteId: w.site.id, featureKey: "trusted_advisors", enabled: true, actorUserId: w.actor.userId })).rejects.toThrow(/verified/);
      // Even a switch stored on stays off while the group is not verified.
      await switchOn(w.site.id, "trusted_advisors");
      expect((await getSiteFeatures(w.site.id)).isOn("trusted_advisors")).toBe(false);

      const before = await loadSetup(w.site.id);
      expect(before.verification.status).toBe("none");
      const told = await requestVerification({ site: w.site, viewer: w.chairViewer, internalName: "TA 01533" });
      expect(told).toEqual(["owner@platform.test"]);
      const mail = fakeWorld().sent.find((sent) => sent.to === "owner@platform.test");
      expect(mail?.subject).toBe(`Trusted Advisor group to verify: ${w.site.name}`);
      expect(mail?.from).toMatch(/^noreply@/);
      // The super admin checks the group with Vistage, so the email names it by its Vistage number.
      expect(mail?.text).toContain("Trusted Advisor group: TA 01533");
      const after = await loadSetup(w.site.id);
      expect(after.verification).toMatchObject({ status: "requested", internalName: "TA 01533", publicName: "" });
      // Asking made the site's Trusted Advisor group, led by its chair.
      const [made] = await platformDb().select().from(schema.groups).where(eq(schema.groups.siteId, w.site.id));
      expect(made).toMatchObject({ programId: "ta", internalName: "TA 01533", publicName: "" });

      // The nav keeps the screen for asking, and drops it once verified while off.
      const nav = (taVerified: boolean, on: boolean) =>
        buildNav({ siteSlug: "alpha", can: () => true, managesAdvisors: true, trustedAdvisorsOn: on, taVerified, isSuperAdmin: false })
          .flatMap((group) => group.links.map((link) => link.label))
          .includes("Trusted Advisors");
      expect(nav(false, false)).toBe(true);
      expect(nav(true, false)).toBe(false);
      expect(nav(true, true)).toBe(true);
    });

    it("is for the site's verified Trusted Advisor group, named on the screen by both its names", async () => {
      const w = await world("alpha");
      const setup = await loadSetup(w.site.id);
      expect(setup.verification).toMatchObject({ status: "verified", internalName: "TA 01533", publicName: "Alpha Advisors" });
      expect(setup.isPublished).toBe(false);
      expect(setup.reviewChanges).toBe(true);
      expect(setup.advisorsChoose).toBe(true);
    });
  });

  describe("the page", () => {
    it("is a draft until the chair publishes, and visitors read only the published copy", async () => {
      const w = await world();
      await changePage({ siteId: w.site.id, change: { field: "headline", value: "Our advisors" }, actorUserId: w.actor.userId });
      expect(await loadPublicPage(w.site)).toBeNull();
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect((await loadPublicPage(w.site))?.doc.headline).toBe("Our advisors");
      await changePage({ siteId: w.site.id, change: { field: "headline", value: "Changed" }, actorUserId: w.actor.userId });
      expect((await loadPublicPage(w.site))?.doc.headline).toBe("Our advisors");
      expect((await loadSetup(w.site.id)).hasChanges).toBe(true);
    });

    it("refuses page wording that names the group by its Vistage number", async () => {
      const w = await world();
      for (const value of ["Members of TA 01533 only", "Advisors from group 01533", "The TA01533 advisors"]) {
        const error = await changePage({ siteId: w.site.id, change: { field: "headline", value }, actorUserId: w.actor.userId }).catch((caught: unknown) => caught);
        expect(error).toBeInstanceOf(AdvisorError);
        expect((error as AdvisorError).fields.headline).toMatch(/private/);
      }
      // A public name may not carry it either.
      await expect(savePageGroupName({ siteId: w.site.id, publicName: "TA 01533 Alpharetta", actorUserId: w.actor.userId })).rejects.toThrow(/private/);
      await savePageGroupName({ siteId: w.site.id, publicName: "Alpharetta Trusted Advisors", actorUserId: w.actor.userId });
      expect((await loadSetup(w.site.id)).verification.publicName).toBe("Alpharetta Trusted Advisors");
    });

    it("links the chair page's Trusted Advisor group card once the page is published and switched on", async () => {
      const w = await world();
      expect((await loadTargets(w.site, await getSiteFeatures(w.site.id))).advisorsPage).toBeNull();
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect((await loadTargets(w.site, await getSiteFeatures(w.site.id))).advisorsPage).toBe("/trusted-advisors");
      await switchOn(w.site.id, "trusted_advisors", false);
      expect((await loadTargets(w.site, await getSiteFeatures(w.site.id))).advisorsPage).toBeNull();
    });
  });

  describe("inviting an advisor", () => {
    it("records an advisor invitation and profile, emails it in the chair's name, and adds a new profession", async () => {
      const w = await world();
      const invited = await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann Adams", email: " Ann@Firm.example ", profession: "Wealth planning" } });
      expect(invited).toMatchObject({ email: "ann@firm.example", emailed: true });
      const [invitation] = await platformDb().select().from(schema.invitations).where(eq(schema.invitations.email, "ann@firm.example"));
      expect(invitation).toMatchObject({ role: "advisor", status: "pending", name: "Ann Adams" });
      const mail = fakeWorld().sent.find((sent) => sent.to === "ann@firm.example");
      expect(mail?.subject).toBe("You are invited to Alpha Advisors");
      expect(mail?.fromName).toBe("Cara Chair");
      const setup = await loadSetup(w.site.id);
      expect(setup.advisors).toEqual([expect.objectContaining({ name: "Ann Adams", slug: "ann-adams", status: "invited", contactShown: true, membersOnly: false })]);
      expect(setup.draft.professions).toContain("Wealth planning");
    });

    it("refuses someone already on the team, and a second invitation to the same address", async () => {
      const w = await world();
      await expect(inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Cara", email: "chair@alpha.test", profession: "" } })).rejects.toThrow(/team/);
      await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann", email: "ann@firm.example", profession: "" } });
      await expect(inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann", email: "ann@firm.example", profession: "" } })).rejects.toThrow(/already waiting/);
      const error = await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "", email: "nope", profession: "" } }).catch((caught: unknown) => caught);
      expect(Object.keys((error as AdvisorError).fields).sort()).toEqual(["email", "name"]);
    });

    it("links the profile to the advisor's membership when they first sign in, as Signed in", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      expect(ann.viewer.memberships).toEqual([expect.objectContaining({ role: "advisor", siteId: w.site.id })]);
      const access = await resolveAdvisorAccess(ann.viewer, w.site.slug);
      expect(access?.advisorId).toBe(ann.id);
      expect((await loadSetup(w.site.id)).advisors[0].status).toBe("signed_in");
    });

    it("gives two advisors with one name two page names", async () => {
      const w = await world();
      await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann Adams", email: "a1@firm.example", profession: "" } });
      await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Ann Adams", email: "a2@firm.example", profession: "" } });
      expect((await loadSetup(w.site.id)).advisors.map((a) => a.slug)).toEqual(["ann-adams", "ann-adams-2"]);
    });
  });

  describe("who reaches an advisor's own screen", () => {
    it("lets only the advisor in, only while the page is on, and never into the chair's dashboard", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      // The advisor is not one of the site's team: no dashboard screen opens to them.
      expect(makeSiteContext(ann.viewer, w.site, await getSiteFeatures(w.site.id))).toBeNull();
      expect(await resolveAdvisorAccess(w.chairViewer, w.site.slug)).toBeNull();
      expect(await resolveAdvisorAccess(ann.viewer, "bravo")).toBeNull();
      await switchOn(w.site.id, "trusted_advisors", false);
      expect(await resolveAdvisorAccess(ann.viewer, w.site.slug)).toBeNull();
    });

    it("ends access and takes the page down when the chair removes the advisor", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect(await loadPublicAdvisor(w.site, "ann-adams")).not.toBeNull();
      await removeAdvisor({ siteId: w.site.id, id: ann.id, actorUserId: w.actor.userId });
      expect(await loadPublicAdvisor(w.site, "ann-adams")).toBeNull();
      expect(await resolveAdvisorAccess(ann.viewer, w.site.slug)).toBeNull();
      const [member] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, ann.user.id));
      expect(member.status).toBe("removed");
    });

    it("takes back an invitation that was never used", async () => {
      const w = await world();
      const invited = await inviteAdvisor({ site: w.site, actor: w.actor, values: { name: "Bo", email: "bo@firm.example", profession: "" } });
      await removeAdvisor({ siteId: w.site.id, id: invited.id, actorUserId: w.actor.userId });
      const [invitation] = await platformDb().select().from(schema.invitations).where(eq(schema.invitations.email, "bo@firm.example"));
      expect(invitation.status).toBe("revoked");
      const user = await makeUser("bo@firm.example");
      expect(await claimInvitations({ userId: user.id, email: "bo@firm.example" })).toBe(0);
    });
  });

  describe("an advisor's own door", () => {
    async function two() {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      const bo = await advisorIn(w, "Bo Banks", "bo@firm.example");
      await setRule({ siteId: w.site.id, rule: "reviewChanges", on: false, actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;
      return { w, ann, bo, access };
    }

    it("reads only the advisor's own row and the files they uploaded", async () => {
      const { w, ann, bo, access } = await two();
      const boFile = await uploadAdvisorFileByChair({ siteId: w.site.id, kind: "resource", file: pdf(), actorUserId: w.actor.userId });
      const own = await uploadSelfFile(access, "resource", pdf("mine.pdf"));
      await advisorDb(w.site.id, ann.id, ann.user.id, async (tx) => {
        const rows = await tx.select({ id: schema.advisors.id }).from(schema.advisors);
        expect(rows.map((row) => row.id)).toEqual([ann.id]);
        expect(await tx.select().from(schema.advisors).where(eq(schema.advisors.id, bo.id))).toEqual([]);
        const files = await tx.select({ id: schema.files.id }).from(schema.files);
        expect(files.map((file) => file.id)).toEqual([own.fileId]);
        expect(files.map((file) => file.id)).not.toContain(boFile.fileId);
        const changed = await tx.update(schema.advisors).set({ updatedAt: new Date() }).where(eq(schema.advisors.id, bo.id)).returning();
        expect(changed).toEqual([]);
      });
    });

    it("cannot read leads, profiles, the page's settings or the site's people, nor change who can see it", async () => {
      const { w, ann } = await two();
      const denied = async (query: string) => {
        const error = await advisorDb(w.site.id, ann.id, ann.user.id, (tx) => tx.execute(sql.raw(query))).then(
          () => null,
          (caught: unknown) => caught as Error & { cause?: Error },
        );
        expect(error?.cause?.message ?? "", `an advisor must not run: ${query}`).toMatch(/permission denied/);
      };
      await denied("select * from leads");
      await denied("select * from chair_profiles");
      await denied("select * from advisor_pages");
      await denied("select * from site_members");
      await denied("select * from users");
      await denied("select * from invitations");
      await denied("select * from email_log");
      await denied("select * from audit_log");
      await denied("select * from groups");
      await denied("select * from group_chairs");
      await denied("select * from group_verifications");
      await denied(`update advisors set members_only = false`);
      await denied(`update advisors set slug = 'taken'`);
      await denied(`update advisors set member_id = null`);
      // What it may ask for: the page's few facts and the chairs' names.
      const facts = await advisorDb(w.site.id, ann.id, ann.user.id, (tx) => tx.execute(sql`select * from app_advisor_page_facts()`));
      expect(Object.keys(facts.rows[0] as object).sort()).toEqual(["advisors_choose", "is_published", "page", "professions", "review_changes"]);
      expect(JSON.stringify(facts.rows[0])).not.toContain((await loadSetup(w.site.id)).membersKey);
      const chairs = await advisorDb(w.site.id, ann.id, ann.user.id, (tx) => tx.execute(sql`select * from app_event_site_chairs()`));
      expect(chairs.rows).toEqual([expect.objectContaining({ chair_name: "Cara Chair" })]);
      // The page's group: its public name and its chairs, never its Vistage name or number.
      const group = await advisorDb(w.site.id, ann.id, ann.user.id, (tx) => tx.execute(sql`select * from app_advisor_page_group()`));
      expect(Object.keys(group.rows[0] as object).sort()).toEqual(["chair_ids", "city", "group_id", "group_type", "public_name", "state"]);
      expect(group.rows[0]).toMatchObject({ public_name: "Alpha Advisors", group_type: "Trusted Advisor" });
      expect(JSON.stringify(group.rows)).not.toContain("01533");
    });

    it("cannot reach another site, even with the other site's advisor id", async () => {
      const { ann } = await two();
      const other = await world("bravo");
      const bob = await advisorIn(other, "Bob Bell", "bob@other.example");
      const seen = await advisorDb(other.site.id, bob.id, ann.user.id, (tx) => tx.select().from(schema.files));
      expect(seen).toEqual([]);
      const crossed = await advisorDb(other.site.id, ann.id, ann.user.id, (tx) => tx.select().from(schema.advisors));
      expect(crossed).toEqual([]);
    });
  });

  describe("review of an advisor's changes", () => {
    it("keeps changes apart while review is on, and the chair approves or discards them", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;

      expect(await saveSelf(access, profileValues({ line: "First version" }))).toEqual({ live: false });
      expect((await loadPublicAdvisor(w.site, "ann-adams"))?.advisor.line).toBe("");
      expect(fakeWorld().sent.find((mail) => mail.to === "chair@alpha.test")?.subject).toBe("Ann Adams sent changes to their profile");
      const waiting = await loadAdvisorForChair(w.site.id, ann.id);
      expect(waiting?.status).toBe("review");
      expect(waiting?.pending?.parts).toContain("One line on who they help");
      // The advisor carries on from what they sent.
      expect((await loadSelf(access)).start.line).toBe("First version");

      await discardChanges({ siteId: w.site.id, id: ann.id, actorUserId: w.actor.userId });
      expect((await loadAdvisorForChair(w.site.id, ann.id))?.pending).toBeNull();
      expect((await loadPublicAdvisor(w.site, "ann-adams"))?.advisor.line).toBe("");

      // The advisor hears what became of their changes, in the chair's name.
      await tellAdvisorDecision(w.site, ann.id, "discarded");
      expect(fakeWorld().sent.at(-1)).toMatchObject({ to: "ann@firm.example", fromName: "Cara Chair", from: "noreply@platform.test", subject: "About the changes to your profile" });
      expect(fakeWorld().sent.at(-1)?.text).toContain(`The changes you sent to your profile on ${w.site.name} were not added. Your page stays as it was.`);
      await tellAdvisorDecision(w.site, ann.id, "approved");
      const approved = fakeWorld().sent.at(-1)!;
      expect(approved).toMatchObject({ to: "ann@firm.example", subject: "Your changes are on the page" });
      expect(approved.text).toBe(
        ["Hello Ann,", "", `The changes you sent to your profile on ${w.site.name} were approved. The page shows them now.`, "", "See or change your profile here:", `https://app.platform.test/advisor/${w.site.slug}`].join("\n"),
      );
      expect(approved.html).toContain(">Open my profile</a>");

      await saveSelf(access, profileValues({ line: "Second version" }));
      await approveChanges({ siteId: w.site.id, id: ann.id, actorUserId: w.actor.userId });
      expect((await loadPublicAdvisor(w.site, "ann-adams"))?.advisor.line).toBe("Second version");
      expect((await loadSetup(w.site.id)).advisors[0].status).toBe("signed_in");
    });

    it("puts changes live at once while review is off", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      await setRule({ siteId: w.site.id, rule: "reviewChanges", on: false, actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;
      expect(await saveSelf(access, profileValues({ line: "Live now" }))).toEqual({ live: true });
      expect((await loadPublicAdvisor(w.site, "ann-adams"))?.advisor.line).toBe("Live now");
      expect(fakeWorld().sent.filter((mail) => mail.to === "chair@alpha.test")).toEqual([]);
    });

    it("lets the chair edit an advisor's page in full, live at once", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      const photo = await uploadAdvisorFileByChair({ siteId: w.site.id, kind: "photo", file: png(), actorUserId: w.actor.userId });
      await saveAdvisorByChair({
        siteId: w.site.id,
        id: ann.id,
        values: profileValues({ photoFileId: photo.fileId, videoLink: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", resources: [{ kind: "link", id: "res001", title: "Tax guide", url: "https://firm.example/guide", type: "article" }] }),
        actorUserId: w.actor.userId,
      });
      const shown = (await loadPublicAdvisor(w.site, "ann-adams"))!.advisor;
      expect(shown).toMatchObject({ name: "Ann Adams", titleFirm: "Partner, Adams CPA", photoUrl: photo.url, video: expect.objectContaining({ videoId: "dQw4w9WgXcQ" }) });
      expect(shown.resources).toEqual([expect.objectContaining({ title: "Tax guide", typeLabel: "Article", href: "/trusted-advisors/ann-adams/resources/res001" })]);

      // The advisor can save without losing the photo the chair uploaded, which their door cannot read.
      await setRule({ siteId: w.site.id, rule: "reviewChanges", on: false, actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;
      const start = (await loadSelf(access)).start;
      await saveSelf(access, { ...start, line: "Mine now" });
      expect((await loadPublicAdvisor(w.site, "ann-adams"))!.advisor).toMatchObject({ line: "Mine now", photoUrl: photo.url });
    });

    it("refuses a file the advisor's door cannot see", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await setRule({ siteId: w.site.id, rule: "reviewChanges", on: false, actorUserId: w.actor.userId });
      const chairsFile = await uploadAdvisorFileByChair({ siteId: w.site.id, kind: "resource", file: pdf(), actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;
      await saveSelf(access, profileValues({ resources: [{ kind: "file", id: "res002", title: "Stolen", fileId: chairsFile.fileId }] }));
      expect((await loadAdvisorForChair(w.site.id, ann.id))?.live.resources).toEqual([]);
    });
  });

  describe("contact details", () => {
    async function published() {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await setRule({ siteId: w.site.id, rule: "reviewChanges", on: false, actorUserId: w.actor.userId });
      const access = (await resolveAdvisorAccess(ann.viewer, w.site.slug))!;
      await saveSelf(access, profileValues({ resources: [] }));
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      return { w, ann, access };
    }

    it("show by default", async () => {
      const { w } = await published();
      const shown = (await loadPublicAdvisor(w.site, "ann-adams"))!.advisor;
      expect(shown.contact).toMatchObject({ kind: "shown", email: contact.email, phone: contact.phone });
      expect((await loadPublicPage(w.site))!.cards[0].contactShown).toBe(true);
    });

    it("never leave the server once private: not in the profile, the list, the form's answer or the request", async () => {
      const { w, ann } = await published();
      await setContactShown({ siteId: w.site.id, id: ann.id, shown: false, actorUserId: w.actor.userId });
      const everything = JSON.stringify([await loadPublicAdvisor(w.site, "ann-adams"), await loadPublicPage(w.site)]);
      for (const value of Object.values(contact)) expect(everything).not.toContain(value);
      expect(everything).toContain(MASKED.email);
      const answer = await submitIntroduction(w.host, "10.0.0.1", introForm({ advisor: "ann-adams" }));
      expect(answer.state.status).toBe("sent");
      for (const value of Object.values(contact)) expect(JSON.stringify(answer.state)).not.toContain(value);
    });

    it("are the advisor's own choice only while the chair allows it", async () => {
      const { w, access } = await published();
      const rows = await setOwnContactShown(access, false);
      expect(rows.every((row) => row.hidden)).toBe(true);
      expect((await loadPublicAdvisor(w.site, "ann-adams"))!.advisor.contact.kind).toBe("private");
      await setRule({ siteId: w.site.id, rule: "advisorsChoose", on: false, actorUserId: w.actor.userId });
      await expect(setOwnContactShown(access, true)).rejects.toThrow(/chair decides/);
      expect((await loadPublicAdvisor(w.site, "ann-adams"))!.advisor.contact.kind).toBe("private");
      // The chair can still change it.
      await setContactShown({ siteId: w.site.id, id: access.advisorId, shown: true, actorUserId: w.actor.userId });
      expect((await loadPublicAdvisor(w.site, "ann-adams"))!.advisor.contact.kind).toBe("shown");
    });
  });

  describe("who can see the page", () => {
    it("hides a members-only page's list and every profile without the key", async () => {
      const w = await world();
      await advisorIn(w, "Ann Adams", "ann@firm.example");
      await changePage({ siteId: w.site.id, change: { field: "membersOnly", value: true }, actorUserId: w.actor.userId });
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      const key = (await loadSetup(w.site.id)).membersKey;
      const visitor = (await loadPublicPage(w.site))!;
      expect(visitor).toMatchObject({ locked: true, cards: [], choices: [] });
      expect(await loadPublicAdvisor(w.site, "ann-adams")).toBeNull();
      expect(await loadPublicAdvisor(w.site, "ann-adams", { key: "wrong" })).toBeNull();
      const member = (await loadPublicPage(w.site, { key }))!;
      expect(member.locked).toBe(false);
      expect(member.cards[0].href).toBe(`/trusted-advisors/ann-adams?key=${encodeURIComponent(key)}`);
      expect(await loadPublicAdvisor(w.site, "ann-adams", { key })).not.toBeNull();
      // A new private link: the old one stops working.
      await newMembersKey({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect((await loadPublicPage(w.site, { key }))!.locked).toBe(true);
    });

    it("hides a members-only advisor, their profile and their resources without the key", async () => {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await advisorIn(w, "Bo Banks", "bo@firm.example", "Marketing");
      const file = await uploadAdvisorFileByChair({ siteId: w.site.id, kind: "resource", file: pdf(), actorUserId: w.actor.userId });
      await saveAdvisorByChair({ siteId: w.site.id, id: ann.id, values: profileValues({ resources: [{ kind: "file", id: "res003", title: "Guide", fileId: file.fileId }] }), actorUserId: w.actor.userId });
      await setAdvisorMembersOnly({ siteId: w.site.id, id: ann.id, membersOnly: true, actorUserId: w.actor.userId });
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      const key = (await loadSetup(w.site.id)).membersKey;
      expect((await loadPublicPage(w.site))!.cards.map((c) => c.name)).toEqual(["Bo Banks"]);
      expect(await loadPublicAdvisor(w.site, "ann-adams")).toBeNull();
      expect(await openAdvisorResource(w.site, "ann-adams", "res003", null)).toBeNull();
      expect((await loadPublicPage(w.site, { key }))!.cards.map((c) => [c.name, c.membersOnly])).toEqual([
        ["Ann Adams", true],
        ["Bo Banks", false],
      ]);
      expect(await openAdvisorResource(w.site, "ann-adams", "res003", key)).toMatchObject({ kind: "file" });
      // An introduction to a hidden advisor is refused without the key.
      const refused = await submitIntroduction(w.host, "10.0.0.2", introForm({ advisor: "ann-adams" }));
      expect(refused.state.errors?.advisor).toBeTruthy();
      const allowed = await submitIntroduction(w.host, "10.0.0.2", introForm({ advisor: "ann-adams", key }));
      expect(allowed.state.status).toBe("sent");
    });

    it("filters by profession, from the address", async () => {
      const w = await world();
      await advisorIn(w, "Ann Adams", "ann@firm.example", "Accounting and tax");
      await advisorIn(w, "Bo Banks", "bo@firm.example", "Marketing");
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect((await loadPublicPage(w.site, { profession: "marketing" }))!).toMatchObject({ profession: "Marketing", cards: [expect.objectContaining({ name: "Bo Banks" })] });
      expect((await loadPublicPage(w.site, { profession: "Unknown" }))!.cards).toHaveLength(2);
      expect((await loadPublicPage(w.site))!.counts).toEqual({ advisors: 2, professions: 2 });
    });
  });

  describe("introduction requests", () => {
    async function ready(route: "both" | "chair" | "advisor") {
      const w = await world();
      const ann = await advisorIn(w, "Ann Adams", "ann@firm.example");
      await changePage({ siteId: w.site.id, change: { field: "introTo", value: route }, actorUserId: w.actor.userId });
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      resetFakeWorld();
      return { w, ann };
    }

    it("go to the advisor and the chair by default, and put the person on the board", async () => {
      const { w } = await ready("both");
      const result = await submitIntroduction(w.host, "10.0.1.1", introForm({ advisor: "ann-adams" }));
      expect(result.sent).toMatchObject({ advisorEmailedTo: "ann@firm.example", teamEmailedTo: ["chair@alpha.test"] });
      const to = fakeWorld().sent.map((mail) => mail.to).sort();
      // The advisor, the chair, and the person who asked, who was promised "You will hear back by email."
      expect(to).toEqual(["ann@firm.example", "chair@alpha.test", "gia@example.com"]);
      const thanks = fakeWorld().sent.find((mail) => mail.to === "gia@example.com")!;
      expect(thanks).toMatchObject({ subject: "We have your introduction request", fromName: "Cara Chair", from: "noreply@platform.test" });
      expect(thanks.text).toBe(["Hello Gia,", "", "Thank you for asking for an introduction to Ann Adams.", "", "You will hear back by email.", "", "If you have a question in the meantime, reply to this email."].join("\n"));
      // Nothing they typed is sent back to them.
      expect(thanks.text).not.toContain("Guest Co");
      expect(fakeWorld().sent.find((mail) => mail.to === "ann@firm.example")).toMatchObject({ subject: "Introduction request from Gia Guest", fromName: "Cara Chair" });
      const board = await loadBoard(w.site.id);
      const person = board.cards.find((p) => p.name === "Gia Guest");
      expect(person).toMatchObject({ kind: "introduction", sourceLabel: "Trusted Advisors page · Ann Adams" });
    });

    it("go to the chair only, or the advisor only, as the chair chose", async () => {
      const chairOnly = await ready("chair");
      await submitIntroduction(chairOnly.w.host, "10.0.1.2", introForm({ advisor: "ann-adams" }));
      expect(teamMail().map((mail) => mail.to)).toEqual(["chair@alpha.test"]);

      await resetDatabase();
      forgetSiteCache();
      const advisorOnly = await ready("advisor");
      await submitIntroduction(advisorOnly.w.host, "10.0.1.3", introForm({ advisor: "ann-adams" }));
      expect(teamMail().map((mail) => mail.to)).toEqual(["ann@firm.example"]);
      // Still on the board.
      expect((await loadBoard(advisorOnly.w.site.id)).cards.map((p) => p.name)).toEqual(["Gia Guest"]);
    });

    it("with no advisor chosen, go to the chair whatever the setting", async () => {
      const { w } = await ready("advisor");
      await submitIntroduction(w.host, "10.0.1.4", introForm({ advisor: "" }));
      expect(teamMail().map((mail) => mail.to)).toEqual(["chair@alpha.test"]);
      expect(fakeWorld().sent.find((mail) => mail.subject === "We have your introduction request")?.text).toContain("Thank you for asking for an introduction to a Trusted Advisor.");
      const person = (await loadBoard(w.site.id)).cards[0];
      expect(person.sourceLabel).toBe("Trusted Advisors page");
    });

    it("check what is typed, catch robots, and limit how many come from one address", async () => {
      const { w } = await ready("both");
      const missing = await submitIntroduction(w.host, "10.0.1.5", introForm({ name: "", email: "x", need: "" }));
      expect(Object.keys(missing.state.errors ?? {}).sort()).toEqual(["email", "name", "need"]);
      const robot = await submitIntroduction(w.host, "10.0.1.5", introForm({ website: "spam" }));
      expect(robot).toMatchObject({ state: { status: "sent" }, sent: null });
      for (let i = 0; i < 5; i += 1) expect((await submitIntroduction(w.host, "10.0.1.6", introForm())).state.status).toBe("sent");
      expect((await submitIntroduction(w.host, "10.0.1.6", introForm())).state.message).toMatch(/Too many/);
    });

    it("are refused when the page is off, unpublished or has no form, and on another site's address", async () => {
      const { w } = await ready("both");
      await changePage({ siteId: w.site.id, change: { field: "section", key: "intro", value: false }, actorUserId: w.actor.userId });
      await publishPage({ siteId: w.site.id, actorUserId: w.actor.userId });
      expect((await submitIntroduction(w.host, "10.0.1.7", introForm())).state.message).toMatch(/not taking requests/);
      await switchOn(w.site.id, "trusted_advisors", false);
      expect((await submitIntroduction(w.host, "10.0.1.7", introForm())).state.message).toMatch(/not taking requests/);
      expect((await submitIntroduction("nowhere.platform.test", "10.0.1.7", introForm())).state.message).toMatch(/not taking requests/);
    });
  });

  describe("site isolation", () => {
    it("shows a site only its own page and advisors", async () => {
      const a = await world("alpha");
      const b = await world("bravo");
      await inviteAdvisor({ site: a.site, actor: a.actor, values: { name: "Ann", email: "ann@a.example", profession: "" } });
      await inviteAdvisor({ site: b.site, actor: b.actor, values: { name: "Bob", email: "bob@b.example", profession: "" } });
      await publishPage({ siteId: b.site.id, actorUserId: b.actor.userId });
      const seen = await siteDb(a.site.id, async (tx) => ({
        advisors: await tx.select().from(schema.advisors),
        pages: await tx.select().from(schema.advisorPages),
      }));
      expect(seen.advisors.map((row) => row.email)).toEqual(["ann@a.example"]);
      expect(seen.pages.map((row) => row.siteId)).toEqual([a.site.id]);
      await expect(
        siteDb(a.site.id, (tx) => tx.insert(schema.advisors).values({ siteId: b.site.id, slug: "x", email: "x@x.example", profile: {} })),
      ).rejects.toThrow();
      expect(await loadPublicAdvisor(a.site, "bob")).toBeNull();
    });
  });
});
