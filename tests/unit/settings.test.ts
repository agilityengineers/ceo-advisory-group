import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { loadChairs, loadProfile, profileHasName } from "@/features/settings/queries";
import { ProfileError, profileSchema, saveProfile } from "@/features/settings/profile";
import { platformDb, schema } from "@/server/db/client";
import { makeMember, makeSite, resetDatabase } from "./helpers";

const blank = {
  firstName: "",
  lastName: "",
  title: "",
  company: "",
  phone: "",
  publicEmail: "",
  cityState: "",
  linkedinUrl: "",
  bookingUrl: "",
  shortBio: "",
};

const png = (name = "me.png") =>
  new File([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)])], name, {
    type: "image/png",
  });

describe("chair profiles", () => {
  beforeEach(resetDatabase);

  it("saves one chair's profile without touching the co-chair's", async () => {
    const site = await makeSite("alpha");
    const chair = await makeMember(site.id, "chair", "jane@platform.test");
    const coChair = await makeMember(site.id, "co_chair", "john@platform.test");

    await saveProfile({
      siteId: site.id,
      memberId: chair.member.id,
      values: profileSchema.parse({ ...blank, firstName: " Jane ", lastName: "Doe", title: "Vistage Chair" }),
      actorUserId: chair.user.id,
    });

    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({
      firstName: "Jane",
      lastName: "Doe",
      title: "Vistage Chair",
      photoUrl: null,
    });
    expect(await loadProfile(site.id, coChair.member.id)).toMatchObject({ firstName: "", lastName: "" });

    // The co-chair's own save lands on their own row.
    await saveProfile({
      siteId: site.id,
      memberId: coChair.member.id,
      values: profileSchema.parse({ ...blank, firstName: "John", lastName: "Roe" }),
      actorUserId: chair.user.id,
    });
    const rows = await platformDb().select().from(schema.chairProfiles);
    expect(rows.map((r) => r.firstName).sort()).toEqual(["Jane", "John"]);
    expect(await loadChairs(site.id)).toMatchObject([
      { name: "Jane Doe", role: "chair" },
      { name: "John Roe", role: "co_chair" },
    ]);
  });

  it("refuses a chair from another site, and an assistant", async () => {
    const alpha = await makeSite("alpha");
    const bravo = await makeSite("bravo");
    const alice = await makeMember(alpha.id, "chair");
    const bob = await makeMember(bravo.id, "chair");
    const amy = await makeMember(alpha.id, "assistant");
    const values = profileSchema.parse({ ...blank, firstName: "Mallory", lastName: "Wrong" });

    // Site alpha tries to write bravo's chair.
    await expect(
      saveProfile({ siteId: alpha.id, memberId: bob.member.id, values, actorUserId: alice.user.id }),
    ).rejects.toThrow(ProfileError);
    await expect(
      saveProfile({ siteId: alpha.id, memberId: amy.member.id, values, actorUserId: alice.user.id }),
    ).rejects.toThrow(ProfileError);
    expect(await platformDb().select().from(schema.chairProfiles)).toEqual([]);

    // And it cannot read it either.
    await saveProfile({ siteId: bravo.id, memberId: bob.member.id, values: profileSchema.parse({ ...blank, firstName: "Bob", lastName: "Chair" }), actorUserId: bob.user.id });
    expect(await loadProfile(alpha.id, bob.member.id)).toMatchObject({ firstName: "", lastName: "" });
    expect((await loadChairs(alpha.id)).map((c) => c.memberId)).toEqual([alice.member.id]);
  });

  it("can be left half done, and tidies links and email", async () => {
    const site = await makeSite();
    const chair = await makeMember(site.id, "chair");
    const values = profileSchema.parse({
      ...blank,
      firstName: "Jane",
      publicEmail: "Jane@Example.com",
      linkedinUrl: "linkedin.com/in/jane",
      bookingUrl: "https://cal.example.com/jane",
    });
    await saveProfile({ siteId: site.id, memberId: chair.member.id, values, actorUserId: chair.user.id });
    expect(await loadProfile(site.id, chair.member.id)).toMatchObject({
      firstName: "Jane",
      lastName: "",
      publicEmail: "jane@example.com",
      linkedinUrl: "https://linkedin.com/in/jane",
      bookingUrl: "https://cal.example.com/jane",
    });

    expect(profileSchema.safeParse({ ...blank, publicEmail: "not an email" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...blank, bookingUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(profileSchema.safeParse({ ...blank, firstName: "x".repeat(81) }).success).toBe(false);
  });

  it("keeps the photo with the site, and refuses a file that is not a picture", async () => {
    const site = await makeSite();
    const chair = await makeMember(site.id, "chair");
    await saveProfile({
      siteId: site.id,
      memberId: chair.member.id,
      values: profileSchema.parse(blank),
      photo: png(),
      actorUserId: chair.user.id,
    });
    const [file] = await platformDb().select().from(schema.files);
    expect(file).toMatchObject({ siteId: site.id, purpose: "profile_photo", contentType: "image/png" });
    expect((await loadProfile(site.id, chair.member.id)).photoUrl).toBe(`/files/${file.id}/me.png`);

    const fake = new File([Buffer.from("<script>alert(1)</script>")], "me.png", { type: "image/png" });
    await expect(
      saveProfile({ siteId: site.id, memberId: chair.member.id, values: profileSchema.parse(blank), photo: fake, actorUserId: chair.user.id }),
    ).rejects.toThrow(/does not look like/);
    const pdf = new File([Buffer.from("%PDF-1.7")], "me.pdf", { type: "application/pdf" });
    await expect(
      saveProfile({ siteId: site.id, memberId: chair.member.id, values: profileSchema.parse(blank), photo: pdf, actorUserId: chair.user.id }),
    ).rejects.toThrow(/not accepted/);
    // The earlier photo is still the one in use.
    expect((await loadProfile(site.id, chair.member.id)).photoUrl).toBe(`/files/${file.id}/me.png`);
  });

  it("counts a profile as named only with both a first and a last name", async () => {
    const site = await makeSite();
    const chair = await makeMember(site.id, "chair");
    const save = (firstName: string, lastName: string) =>
      saveProfile({
        siteId: site.id,
        memberId: chair.member.id,
        values: profileSchema.parse({ ...blank, firstName, lastName }),
        actorUserId: chair.user.id,
      });
    expect(await profileHasName(site.id, chair.member.id)).toBe(false);
    await save("Jane", "");
    expect(await profileHasName(site.id, chair.member.id)).toBe(false);
    await save("Jane", "Doe");
    expect(await profileHasName(site.id, chair.member.id)).toBe(true);
    const [row] = await platformDb().select().from(schema.chairProfiles).where(eq(schema.chairProfiles.memberId, chair.member.id));
    expect(row.siteId).toBe(site.id);
  });
});
