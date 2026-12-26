import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { loadTeam } from "@/features/team/queries";
import {
  canChangeAccess,
  canGrantFullAccess,
  canInvite,
  canRemove,
  describeAccess,
  roleChoices,
  type TeamActor,
} from "@/features/team/rules";
import {
  changeRole,
  invitePerson,
  removePerson,
  setAssistantAccess,
  setFullAccess,
  TeamError,
  type TeamContext,
} from "@/features/team/team";
import { capabilitiesFor } from "@/server/auth/permissions";
import { claimInvitations } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { PLATFORM } from "@/features/platform/identity";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeGroup, makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

const superAdmin: TeamActor = { isSuperAdmin: true, isChair: true, memberId: null };
const chair: TeamActor = { isSuperAdmin: false, isChair: true, memberId: "chair-1" };
const assistant: TeamActor = { isSuperAdmin: false, isChair: false, memberId: "assistant-1" };
const member = (role: "chair" | "co_chair" | "assistant", id = "someone") => ({ kind: "member" as const, id, role });
const invited = (role: "chair" | "co_chair" | "assistant") => ({ kind: "invitation" as const, id: "invite-1", role });

describe("Team & access rules", () => {
  it("lets only the super admin remove a chair or a co-chair", () => {
    for (const role of ["chair", "co_chair"] as const) {
      expect(canRemove(superAdmin, member(role)), role).toBe(true);
      expect(canRemove(chair, member(role)), role).toBe(false);
      expect(canRemove(assistant, member(role)), role).toBe(false);
    }
  });

  it("lets chairs remove assistants, and an assistant with this screen too", () => {
    expect(canRemove(chair, member("assistant"))).toBe(true);
    expect(canRemove(superAdmin, member("assistant"))).toBe(true);
    expect(canRemove(assistant, member("assistant", "assistant-2"))).toBe(true);
  });

  it("lets nobody remove themselves", () => {
    expect(canRemove(chair, member("chair", "chair-1"))).toBe(false);
    expect(canRemove(assistant, member("assistant", "assistant-1"))).toBe(false);
    expect(canRemove({ ...superAdmin, memberId: "owner-1" }, member("chair", "owner-1"))).toBe(false);
    expect(canRemove({ ...superAdmin, memberId: "owner-1" }, member("assistant", "owner-1"))).toBe(false);
  });

  it("lets a chair take back a co-chair invitation that has not been used, but not the site's chair invitation", () => {
    expect(canRemove(chair, invited("co_chair"))).toBe(true);
    expect(canRemove(assistant, invited("co_chair"))).toBe(false);
    expect(canRemove(assistant, invited("assistant"))).toBe(true);
    expect(canRemove(chair, invited("chair"))).toBe(false);
    expect(canRemove(superAdmin, invited("chair"))).toBe(true);
  });

  it("offers Co-chair only to chairs, and only while the Co-chairs feature is on", () => {
    expect(canInvite(chair, "co_chair", true)).toBe(true);
    expect(canInvite(chair, "co_chair", false)).toBe(false);
    expect(canInvite(assistant, "co_chair", true)).toBe(false);
    expect(canInvite(assistant, "assistant", false)).toBe(true);
    expect(canInvite(superAdmin, "chair", true)).toBe(false);
    expect(canInvite(chair, "advisor", true)).toBe(false);
  });

  it("lets only the super admin make a co-chair an assistant", () => {
    expect(roleChoices(superAdmin, member("co_chair"), true)).toEqual(["co_chair", "assistant"]);
    expect(roleChoices(chair, member("co_chair"), true)).toEqual([]);
    expect(roleChoices(chair, member("assistant"), true)).toEqual(["co_chair", "assistant"]);
    expect(roleChoices(chair, member("assistant"), false)).toEqual([]);
    expect(roleChoices(chair, invited("co_chair"), true)).toEqual(["co_chair", "assistant"]);
    expect(roleChoices(superAdmin, member("chair"), true)).toEqual([]);
    expect(roleChoices(assistant, member("assistant", "assistant-2"), true)).toEqual([]);
    expect(roleChoices(chair, member("chair", "chair-1"), true)).toEqual([]);
  });

  it("lets only a chair, co-chair or the super admin change what an assistant can use", () => {
    expect(canChangeAccess(chair, member("assistant"))).toBe(true);
    expect(canChangeAccess(superAdmin, invited("assistant"))).toBe(true);
    expect(canChangeAccess(assistant, member("assistant", "assistant-2"))).toBe(false);
    expect(canChangeAccess(assistant, member("assistant", "assistant-1"))).toBe(false);
    expect(canChangeAccess(chair, member("co_chair"))).toBe(false);
  });

  it("lets only the super admin give an assistant Full access, and only once they have signed in", () => {
    expect(canGrantFullAccess(superAdmin, member("assistant"))).toBe(true);
    expect(canGrantFullAccess(chair, member("assistant"))).toBe(false);
    expect(canGrantFullAccess({ ...assistant, fullAccess: true }, member("assistant", "assistant-2"))).toBe(false);
    expect(canGrantFullAccess(superAdmin, invited("assistant"))).toBe(false);
    expect(canGrantFullAccess(superAdmin, member("co_chair"))).toBe(false);
  });

  it("lets an assistant with Full access change what other assistants can use, but not their own or a chair's role", () => {
    const full: TeamActor = { ...assistant, fullAccess: true };
    expect(canChangeAccess(full, member("assistant", "assistant-2"))).toBe(true);
    expect(canChangeAccess(full, member("assistant", "assistant-1"))).toBe(false);
    expect(roleChoices(full, member("assistant", "assistant-2"), true)).toEqual([]);
    expect(canInvite(full, "co_chair", true)).toBe(false);
    expect(canRemove(full, member("co_chair"))).toBe(false);
  });

  it("words the Can manage column as drawn, and names extra screens", () => {
    expect(describeAccess("assistant", null, true)).toBe("Everything, on behalf of the chairs");
    expect(describeAccess("chair", null)).toBe("Everything");
    expect(describeAccess("co_chair", null)).toBe("Everything, the same as the chair");
    expect(describeAccess("assistant", null)).toBe("Group meeting pages and guest requests");
    expect(describeAccess("assistant", ["leads.work", "meetings.edit"])).toBe("Group meeting pages and guest requests");
    expect(describeAccess("assistant", ["meetings.edit", "leads.work", "front_page.edit"])).toBe(
      "Front page, Group meeting pages and Guests & leads",
    );
    expect(describeAccess("assistant", ["leads.work"])).toBe("Guests & leads");
    expect(describeAccess("assistant", [])).toBe("Nothing yet");
  });
});

describe("Team & access on the server", () => {
  beforeEach(async () => {
    await resetDatabase();
    resetFakeWorld();
  });

  async function world() {
    const site = await makeSite("alpha");
    const jane = await makeMember(site.id, "chair", "jane@platform.test");
    const john = await makeMember(site.id, "co_chair", "john@platform.test");
    const amy = await makeMember(site.id, "assistant", "amy@platform.test");
    const owner = await makeUser("owner@platform.test", { superAdmin: true });
    const context = (actor: TeamActor & { userId: string; name: string }, coChairsOn = true): TeamContext => ({
      site: { id: site.id, name: site.name },
      actor,
      coChairsOn,
    });
    return {
      site,
      jane,
      john,
      amy,
      asChair: (coChairsOn = true) =>
        context({ userId: jane.user.id, name: "Jane Doe", isSuperAdmin: false, isChair: true, memberId: jane.member.id }, coChairsOn),
      asOwner: () => context({ userId: owner.id, name: "Owner", isSuperAdmin: true, isChair: true, memberId: null }),
      asAssistant: (who = amy) =>
        context({ userId: who.user.id, name: who.user.email, isSuperAdmin: false, isChair: false, memberId: who.member.id }),
    };
  }

  const memberRow = async (id: string) =>
    (await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.id, id)))[0];

  it("invites an assistant: records the invitation and emails it from the invite address in the chair's name", async () => {
    const w = await world();
    await platformDb().insert(schema.chairProfiles).values({ siteId: w.site.id, memberId: w.jane.member.id, firstName: "Jane", lastName: "Doe" });

    const result = await invitePerson(w.asChair(), { email: " Zoe@Example.com ", role: "assistant" });
    expect(result).toEqual({ email: "zoe@example.com", role: "assistant", emailed: true });

    const invitations = await platformDb().select().from(schema.invitations);
    expect(invitations).toHaveLength(1);
    expect(invitations[0]).toMatchObject({ siteId: w.site.id, email: "zoe@example.com", role: "assistant", status: "pending", invitedByUserId: w.jane.user.id });

    const [mail] = await platformDb().select().from(schema.emailLog);
    expect(mail).toMatchObject({
      siteId: w.site.id,
      kind: "team_invitation",
      toEmail: "zoe@example.com",
      fromEmail: "invitation@platform.test",
      fromName: "Jane Doe",
    });

    const team = await loadTeam(w.site.id);
    expect(team.map((p) => [p.email, p.role, p.status])).toEqual([
      ["jane@platform.test", "chair", "active"],
      ["john@platform.test", "co_chair", "active"],
      ["amy@platform.test", "assistant", "active"],
      ["zoe@example.com", "assistant", "invited"],
    ]);
  });

  it("welcomes a person once their invitation has become a way in, and says where to sign in next time", async () => {
    const w = await world();
    await invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" });
    const zoe = await makeUser("zoe@example.com");

    expect(await claimInvitations({ userId: zoe.id, email: "zoe@example.com" })).toBe(1);
    const mail = fakeWorld().sent.at(-1)!;
    // Their account is the platform's to speak about: its name, its address, and nothing in a chair's name.
    expect(mail).toMatchObject({ to: "zoe@example.com", from: "noreply@platform.test", fromName: PLATFORM.name, subject: `Welcome to ${PLATFORM.name}` });
    expect(mail.text).toBe(
      ["Hello,", "", `You now have access to ${w.site.name} on ${PLATFORM.name}.`, "", "Sign in any time here:", "https://app.platform.test/sign-in", "", "Keep this email, so you can find your way back."].join("\n"),
    );
    expect(mail.html).toContain(">Sign in</a>");

    // Once only: nothing is waiting the second time.
    const before = fakeWorld().sent.length;
    expect(await claimInvitations({ userId: zoe.id, email: "zoe@example.com" })).toBe(0);
    expect(fakeWorld().sent).toHaveLength(before);
  });

  it("leaves an invitation waiting, and welcomes nobody, while the super admin is viewing as the person", async () => {
    const w = await world();
    await invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" });
    const zoe = await makeUser("zoe@example.com");
    const before = fakeWorld().sent.length;
    expect(await claimInvitations({ userId: zoe.id, email: "zoe@example.com", impersonatedBy: { userId: w.jane.user.id, name: "Owner" } as never })).toBe(0);
    expect(fakeWorld().sent).toHaveLength(before);
  });

  it("offers Co-chair only when the feature is on, and never to an assistant", async () => {
    const w = await world();
    await expect(invitePerson(w.asChair(false), { email: "co@example.com", role: "co_chair" })).rejects.toThrow("Co-chairs are not switched on");
    await expect(invitePerson(w.asAssistant(), { email: "co@example.com", role: "co_chair" })).rejects.toThrow(TeamError);
    await expect(invitePerson(w.asChair(), { email: "boss@example.com", role: "chair" })).rejects.toThrow(TeamError);
    await expect(invitePerson(w.asChair(), { email: "not-an-email", role: "assistant" })).rejects.toThrow("Enter the person's email address.");
    expect(await platformDb().select().from(schema.invitations)).toEqual([]);

    await invitePerson(w.asChair(), { email: "co@example.com", role: "co_chair" });
    await invitePerson(w.asAssistant(), { email: "helper@example.com", role: "assistant" });
    expect((await platformDb().select().from(schema.invitations)).map((i) => i.role).sort()).toEqual(["assistant", "co_chair"]);
  });

  it("does not invite someone twice, or someone who can already sign in", async () => {
    const w = await world();
    await expect(invitePerson(w.asChair(), { email: "amy@platform.test", role: "assistant" })).rejects.toThrow("can already sign in");
    await invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" });
    await expect(invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" })).rejects.toThrow("already waiting");
  });

  it("refuses a chair who tries to remove the co-chair, and lets the super admin", async () => {
    const w = await world();
    await expect(removePerson(w.asChair(), "member", w.john.member.id)).rejects.toThrow("Only the super admin can remove a co-chair.");
    expect((await memberRow(w.john.member.id)).status).toBe("active");

    await removePerson(w.asOwner(), "member", w.john.member.id);
    const removed = await memberRow(w.john.member.id);
    expect(removed.status).toBe("removed");
    expect(removed.removedAt).toBeInstanceOf(Date);
    expect((await loadTeam(w.site.id)).map((p) => p.email)).toEqual(["jane@platform.test", "amy@platform.test"]);
  });

  it("lets a chair remove an assistant, and nobody remove themselves", async () => {
    const w = await world();
    await expect(removePerson(w.asChair(), "member", w.jane.member.id)).rejects.toThrow("You cannot remove yourself.");
    await expect(removePerson(w.asAssistant(), "member", w.amy.member.id)).rejects.toThrow("You cannot remove yourself.");
    await expect(removePerson(w.asAssistant(), "member", w.jane.member.id)).rejects.toThrow(TeamError);

    await removePerson(w.asChair(), "member", w.amy.member.id);
    expect((await memberRow(w.amy.member.id)).status).toBe("removed");
    const log = await platformDb().select().from(schema.auditLog);
    expect(log.at(-1)).toMatchObject({ action: "team.removed", actorUserId: w.jane.user.id, metadata: { email: "amy@platform.test", role: "assistant" } });
  });

  it("takes back an unused invitation", async () => {
    const w = await world();
    await invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" });
    const [invitation] = await platformDb().select().from(schema.invitations);
    await removePerson(w.asAssistant(), "invitation", invitation.id);
    const [after] = await platformDb().select().from(schema.invitations);
    expect(after.status).toBe("revoked");
    // A revoked invitation no longer lets its owner in.
    const zoe = await makeUser("zoe@example.com");
    expect(await claimInvitations({ userId: zoe.id, email: "zoe@example.com" })).toBe(0);
  });

  it("refuses a chair who tries to make the co-chair an assistant, and lets the super admin", async () => {
    const w = await world();
    await expect(changeRole(w.asChair(), "member", w.john.member.id, "assistant")).rejects.toThrow(
      "Only the super admin can change a co-chair to an assistant.",
    );
    expect((await memberRow(w.john.member.id)).role).toBe("co_chair");
    await changeRole(w.asOwner(), "member", w.john.member.id, "assistant");
    expect(await memberRow(w.john.member.id)).toMatchObject({ role: "assistant", capabilities: null });

    // A chair can make an assistant a co-chair, which clears their list of screens.
    await setAssistantAccess(w.asChair(), "member", w.amy.member.id, "front_page.edit", true);
    await changeRole(w.asChair(), "member", w.amy.member.id, "co_chair");
    expect(await memberRow(w.amy.member.id)).toMatchObject({ role: "co_chair", capabilities: null });
    await expect(changeRole(w.asChair(false), "member", w.john.member.id, "co_chair")).rejects.toThrow(TeamError);
    await expect(changeRole(w.asOwner(), "member", w.jane.member.id, "assistant")).rejects.toThrow(TeamError);
  });

  it("takes a co-chair made an assistant off every group they led", async () => {
    const w = await world();
    const group = await makeGroup(w.site.id, { chairIds: [w.jane.member.id, w.john.member.id] });
    await changeRole(w.asOwner(), "member", w.john.member.id, "assistant");
    const leaders = await platformDb().select().from(schema.groupChairs).where(eq(schema.groupChairs.groupId, group.id));
    expect(leaders.map((row) => row.memberId)).toEqual([w.jane.member.id]);
  });

  it("gives Full access from the super admin only, and lists it on Team & access", async () => {
    const w = await world();
    await expect(setFullAccess(w.asChair(), w.amy.member.id, true)).rejects.toThrow("Only the super admin can give an assistant full access.");
    await expect(setFullAccess(w.asOwner(), w.john.member.id, true)).rejects.toThrow(TeamError);
    expect((await memberRow(w.amy.member.id)).fullAccess).toBe(false);

    await setFullAccess(w.asOwner(), w.amy.member.id, true);
    expect((await memberRow(w.amy.member.id)).fullAccess).toBe(true);
    const amy = (await loadTeam(w.site.id)).find((p) => p.email === "amy@platform.test")!;
    expect(amy.fullAccess).toBe(true);
    expect(amy.capabilities).toEqual(capabilitiesFor("chair", null));
    const log = await platformDb().select().from(schema.auditLog);
    expect(log.at(-1)).toMatchObject({ action: "team.full_access_changed", metadata: { email: "amy@platform.test", enabled: true } });

    // A new role starts fresh: made a co-chair and back, Full access does not come back by itself.
    await changeRole(w.asOwner(), "member", w.amy.member.id, "co_chair");
    await changeRole(w.asOwner(), "member", w.amy.member.id, "assistant");
    expect((await memberRow(w.amy.member.id)).fullAccess).toBe(false);
  });

  it("gives an assistant the screens their chair switches on, one at a time", async () => {
    const w = await world();
    await setAssistantAccess(w.asChair(), "member", w.amy.member.id, "front_page.edit", true);
    await setAssistantAccess(w.asChair(), "member", w.amy.member.id, "site.team", true);
    let amy = await memberRow(w.amy.member.id);
    expect(capabilitiesFor(amy.role, amy.capabilities)).toEqual(["front_page.edit", "site.team", "meetings.edit", "leads.work"]);

    // A starting screen can be switched off, and back on.
    await setAssistantAccess(w.asChair(), "member", w.amy.member.id, "meetings.edit", false);
    await setAssistantAccess(w.asChair(), "member", w.amy.member.id, "front_page.edit", false);
    amy = await memberRow(w.amy.member.id);
    expect(capabilitiesFor(amy.role, amy.capabilities)).toEqual(["site.team", "leads.work"]);

    await expect(setAssistantAccess(w.asChair(), "member", w.amy.member.id, "advisor.self", true)).rejects.toThrow(TeamError);
    await expect(setAssistantAccess(w.asChair(), "member", w.john.member.id, "events.edit", true)).rejects.toThrow(TeamError);
    const log = await platformDb().select().from(schema.auditLog);
    expect(log.filter((entry) => entry.action === "team.access_changed")).toHaveLength(4);
  });

  it("refuses an assistant who tries to change anyone's access, their own included", async () => {
    const w = await world();
    const zed = await makeMember(w.site.id, "assistant", "zed@platform.test", ["meetings.edit", "leads.work", "site.team"]);
    await expect(setAssistantAccess(w.asAssistant(zed), "member", zed.member.id, "site.settings", true)).rejects.toThrow(
      "Only a chair can change what an assistant can use.",
    );
    await expect(setAssistantAccess(w.asAssistant(zed), "member", w.amy.member.id, "events.edit", true)).rejects.toThrow(TeamError);
    expect((await memberRow(zed.member.id)).capabilities).toEqual(["meetings.edit", "leads.work", "site.team"]);
    expect((await memberRow(w.amy.member.id)).capabilities).toBeNull();
    // What that assistant may do: remove another assistant, and nothing above that.
    await expect(removePerson(w.asAssistant(zed), "member", w.john.member.id)).rejects.toThrow(TeamError);
    await removePerson(w.asAssistant(zed), "member", w.amy.member.id);
    expect((await memberRow(w.amy.member.id)).status).toBe("removed");
  });

  it("carries screens chosen before the assistant signed in over to their membership", async () => {
    const w = await world();
    await invitePerson(w.asChair(), { email: "zoe@example.com", role: "assistant" });
    const [invitation] = await platformDb().select().from(schema.invitations);
    await setAssistantAccess(w.asChair(), "invitation", invitation.id, "front_page.edit", true);
    expect((await loadTeam(w.site.id)).at(-1)).toMatchObject({
      email: "zoe@example.com",
      capabilities: ["front_page.edit", "meetings.edit", "leads.work"],
    });

    const zoe = await makeUser("zoe@example.com");
    expect(await claimInvitations({ userId: zoe.id, email: "zoe@example.com" })).toBe(1);
    const [membership] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, zoe.id));
    expect(membership).toMatchObject({ role: "assistant", capabilities: ["front_page.edit", "meetings.edit", "leads.work"] });
  });

  it("cannot reach a person on another site", async () => {
    const w = await world();
    const bravo = await makeSite("bravo");
    const bob = await makeMember(bravo.id, "assistant", "bob@platform.test");
    await expect(removePerson(w.asOwner(), "member", bob.member.id)).rejects.toThrow("That person was not found.");
    await expect(setAssistantAccess(w.asChair(), "member", bob.member.id, "events.edit", true)).rejects.toThrow("That person was not found.");
    await expect(changeRole(w.asOwner(), "member", bob.member.id, "co_chair")).rejects.toThrow("That person was not found.");
    await expect(removePerson(w.asOwner(), "member", "not-an-id")).rejects.toThrow("That person was not found.");
    expect((await memberRow(bob.member.id)).status).toBe("active");
    expect((await loadTeam(w.site.id)).some((p) => p.email === "bob@platform.test")).toBe(false);
  });
});
