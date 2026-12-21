import { beforeEach, describe, expect, it } from "vitest";
import { landingPath } from "@/features/settings/landing";
import { profileSchema, saveProfile } from "@/features/settings/profile";
import { makeSiteContext } from "@/server/auth/guards";
import { CAPABILITIES } from "@/server/auth/permissions";
import type { Viewer } from "@/server/auth/viewer";
import { ensureReferenceData } from "@/server/bootstrap";
import type { SiteRole } from "@/server/db/schema";
import { getSiteFeatures } from "@/server/features";
import { firstScreen, shellForSite } from "@/ui/shell";
import { makeMember, makeSite, resetDatabase, switchOn } from "./helpers";

type Site = Awaited<ReturnType<typeof makeSite>>;

/** The signed-in person as the guards see them, built from real rows. */
async function viewerFor(
  site: Site,
  role: SiteRole | null,
  options: { capabilities?: string[] | null; superAdmin?: boolean; fullAccess?: boolean } = {},
) {
  const made = role ? await makeMember(site.id, role, undefined, options.capabilities ?? null) : null;
  const viewer: Viewer = {
    userId: made?.user.id ?? "00000000-0000-4000-8000-000000000000",
    email: made?.user.email ?? "owner@platform.test",
    name: "Someone",
    isSuperAdmin: options.superAdmin ?? false,
    memberships: made
      ? [{ memberId: made.member.id, siteId: site.id, siteSlug: site.slug, siteName: site.name, role: role!, capabilities: made.member.capabilities, fullAccess: options.fullAccess ?? false }]
      : [],
  };
  const context = makeSiteContext(viewer, site, await getSiteFeatures(site.id));
  return { viewer, context, made };
}

const blank = { firstName: "", lastName: "", title: "", company: "", phone: "", publicEmail: "", cityState: "", linkedinUrl: "", bookingUrl: "", shortBio: "" };

describe("what a person may open on a site", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
  });

  it("gives an assistant the two starting screens and nothing else", async () => {
    const site = await makeSite("alpha");
    const { context } = await viewerFor(site, "assistant");
    expect(CAPABILITIES.filter((c) => context!.can(c))).toEqual(["meetings.edit", "leads.work"]);
    expect(context).toMatchObject({ role: "assistant", isChair: false });
    expect(shellForSite(context!).nav.flatMap((g) => g.links.map((l) => l.label))).toEqual([
      "Group meeting pages",
      "Guests & leads",
    ]);
  });

  it("gives an assistant with Full access every screen a chair has, and the keys, while they stay an assistant", async () => {
    const site = await makeSite("alpha");
    const chair = await viewerFor(site, "chair");
    const { context } = await viewerFor(site, "assistant", { capabilities: ["leads.work"], fullAccess: true });
    expect(CAPABILITIES.filter((c) => context!.holds(c))).toEqual(CAPABILITIES.filter((c) => chair.context!.holds(c)));
    expect(context).toMatchObject({ role: "assistant", isChair: false, fullAccess: true, actsAsChair: true });

    const plain = await viewerFor(site, "assistant", { capabilities: [...CAPABILITIES] });
    expect(plain.context).toMatchObject({ fullAccess: false, actsAsChair: false });
  });

  it("adds the screens a chair has given, including Profile & integrations and Team & access", async () => {
    const site = await makeSite("alpha");
    const { context } = await viewerFor(site, "assistant", {
      capabilities: ["meetings.edit", "leads.work", "site.settings", "site.team", "front_page.edit"],
    });
    expect(context!.can("site.settings")).toBe(true);
    expect(context!.can("site.team")).toBe(true);
    expect(context!.can("front_page.edit")).toBe(true);
    expect(context!.can("chair_page.edit")).toBe(false);
    // Still an assistant: keys and other people's access stay with the chairs.
    expect(context!.isChair).toBe(false);
    expect(shellForSite(context!).nav.flatMap((g) => g.links.map((l) => l.label))).toEqual([
      "Profile & integrations",
      "Front page",
      "Team & access",
      "Group meeting pages",
      "Guests & leads",
    ]);
    expect(shellForSite(context!).roleLabel).toBe("Assistant");
  });

  it("keeps a granted screen closed while its feature is switched off for the site", async () => {
    const site = await makeSite("alpha");
    const { viewer } = await viewerFor(site, "assistant", { capabilities: ["events.edit", "advisors.manage"] });
    const off = makeSiteContext(viewer, site, await getSiteFeatures(site.id))!;
    expect(off.can("events.edit")).toBe(false);
    expect(off.holds("events.edit")).toBe(true);
    await switchOn(site.id, "events");
    const on = makeSiteContext(viewer, site, await getSiteFeatures(site.id))!;
    expect(on.can("events.edit")).toBe(true);
    // Trusted Advisors setup shows to whoever holds it, so the group can be asked for.
    expect(shellForSite(on).nav.flatMap((g) => g.links.map((l) => l.label))).toEqual(["Events", "Trusted Advisors"]);
  });

  it("gives nobody a way into a site they do not belong to", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const { viewer } = await viewerFor(alpha, "chair");
    expect(makeSiteContext(viewer, bravo, await getSiteFeatures(bravo.id))).toBeNull();
    const granted = await viewerFor(alpha, "assistant", { capabilities: ["site.settings", "site.team"] });
    expect(makeSiteContext(granted.viewer, bravo, await getSiteFeatures(bravo.id))).toBeNull();
  });

  it("treats the super admin as a chair on any site", async () => {
    const site = await makeSite("alpha");
    const { context } = await viewerFor(site, null, { superAdmin: true });
    expect(context).toMatchObject({ role: "chair", isChair: true, actingAsSuperAdmin: true, memberId: null });
    expect(context!.can("site.settings")).toBe(true);
  });
});

describe("where a person lands after signing in", () => {
  beforeEach(async () => {
    await resetDatabase();
    await ensureReferenceData();
  });

  it("sends a chair to Profile & integrations until their profile has a first and last name, then to Front page", async () => {
    const site = await makeSite("alpha");
    const { context, made } = await viewerFor(site, "chair");
    expect(await landingPath(context!)).toBe("/dashboard/alpha/profile");

    const save = (firstName: string, lastName: string) =>
      saveProfile({ siteId: site.id, memberId: made!.member.id, values: profileSchema.parse({ ...blank, firstName, lastName }), actorUserId: made!.user.id });
    await save("Jane", "");
    expect(await landingPath(context!)).toBe("/dashboard/alpha/profile");
    await save("Jane", "Doe");
    expect(await landingPath(context!)).toBe("/dashboard/alpha/front-page");
  });

  it("judges a co-chair by their own profile, not the chair's", async () => {
    const site = await makeSite("alpha");
    const chair = await viewerFor(site, "chair");
    const coChair = await viewerFor(site, "co_chair");
    await saveProfile({ siteId: site.id, memberId: chair.made!.member.id, values: profileSchema.parse({ ...blank, firstName: "Jane", lastName: "Doe" }), actorUserId: chair.made!.user.id });
    expect(await landingPath(chair.context!)).toBe("/dashboard/alpha/front-page");
    expect(await landingPath(coChair.context!)).toBe("/dashboard/alpha/profile");
  });

  it("sends an assistant to the first screen they may use", async () => {
    const site = await makeSite("alpha");
    const usual = await viewerFor(site, "assistant");
    expect(await landingPath(usual.context!)).toBe("/dashboard/alpha/meetings");
    const leadsOnly = await viewerFor(site, "assistant", { capabilities: ["leads.work"] });
    expect(await landingPath(leadsOnly.context!)).toBe("/dashboard/alpha/leads");
    const withProfile = await viewerFor(site, "assistant", { capabilities: ["site.settings", "leads.work"] });
    expect(await landingPath(withProfile.context!)).toBe("/dashboard/alpha/profile");
    const nothing = await viewerFor(site, "assistant", { capabilities: [] });
    expect(await landingPath(nothing.context!)).toBeNull();
    expect(firstScreen(nothing.context!)).toBeNull();
  });
});
