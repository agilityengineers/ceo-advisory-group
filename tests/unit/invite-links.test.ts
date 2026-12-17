import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { noteSignUpFailure, requestNewLink, requestSignUpTicket, NEW_LINK_SENT } from "@/features/invite/requests";
import { invitePerson, type TeamContext } from "@/features/team/team";
import { claimInvitations } from "@/server/auth/viewer";
import { platformDb, schema } from "@/server/db/client";
import { createInvitation } from "@/server/invitations";
import { hashInviteToken, HAS_ACCOUNT, INVITE_DAYS, readInvite } from "@/server/invite-links";
import { sendEmail } from "@/server/services/email";
import { fakeWorld, resetFakeWorld } from "@/server/services/fake-world";
import { makeMember, makeSite, makeUser, resetDatabase } from "./helpers";

const DAY = 24 * 60 * 60 * 1000;
const LINK = /^https:\/\/app\.platform\.test\/invite\/([A-Za-z0-9_-]{43})$/;

function tokenIn(text: string | undefined): string {
  const found = text?.split("\n").map((line) => line.trim().match(LINK)).find(Boolean);
  if (!found) throw new Error("no invitation link in the message");
  return found[1];
}

const form = (fields: Record<string, string> = {}) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(async () => {
  await resetDatabase();
  resetFakeWorld();
});

async function coChairInvite() {
  const site = await makeSite("alpha");
  const jane = await makeMember(site.id, "chair", "jane@chairs.test");
  const context: TeamContext = {
    site: { id: site.id, name: site.name },
    actor: { userId: jane.user.id, name: "Jane Doe", isSuperAdmin: false, isChair: true, memberId: jane.member.id },
    coChairsOn: true,
  };
  await invitePerson(context, { email: "cole@chairs.test", role: "co_chair" });
  const mail = fakeWorld().sent.find((m) => m.to === "cole@chairs.test");
  return { site, mail, token: tokenIn(mail?.text) };
}

describe("the link in an invitation", () => {
  it("points straight at the app host, and keeps only a hash of its token", async () => {
    const { mail, token } = await coChairInvite();
    expect(mail?.text).toMatch(/https:\/\/app\.platform\.test\/invite\//);
    const [row] = await platformDb().select().from(schema.invitations);
    expect(row.tokenHash).toBe(hashInviteToken(token));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(row.expiresAt!.getTime() - Date.now()).toBeGreaterThan((INVITE_DAYS - 1) * DAY);
    expect(INVITE_DAYS).toBeGreaterThanOrEqual(7);
  });

  it("can be opened any number of times, as a mail filter does, and still works", async () => {
    const { token } = await coChairInvite();
    for (let i = 0; i < 5; i += 1) expect((await readInvite(token)).state).toBe("open");
    const [row] = await platformDb().select().from(schema.invitations);
    expect(row).toMatchObject({ status: "pending", acceptedAt: null, clerkInvitationId: null });
  });

  it("is used only when the account is made, and then says so", async () => {
    const { site, token } = await coChairInvite();
    await readInvite(token);
    const cole = await makeUser("cole@chairs.test");
    expect(await claimInvitations({ userId: cole.id, email: cole.email })).toBe(1);
    const state = await readInvite(token);
    expect(state).toMatchObject({ state: "accepted", signInPath: "/sign-in" });
    const [member] = await platformDb().select().from(schema.siteMembers).where(eq(schema.siteMembers.userId, cole.id));
    expect(member).toMatchObject({ siteId: site.id, role: "co_chair", status: "active" });
  });

  it("sends someone who already has an account to sign in, rather than making a second one", async () => {
    const { token } = await coChairInvite();
    await makeUser("cole@chairs.test");
    expect(await readInvite(token)).toMatchObject({ state: "open", hasAccount: true });
    expect(await requestSignUpTicket(token, "203.0.113.5")).toEqual({ ok: false, message: HAS_ACCOUNT, signInPath: "/sign-in" });
  });

  it("does not work with a made-up token", async () => {
    expect((await readInvite("not-a-real-token-at-all-000000000")).state).toBe("gone");
    expect((await readInvite("../../etc")).state).toBe("gone");
  });

  it("sends a Trusted Advisor to their own sign-in", async () => {
    const site = await makeSite("zulu");
    const made = await createInvitation({ siteId: site.id, email: "ada@advisors.test", role: "advisor", invitedByUserId: null });
    const token = made.acceptUrl.match(LINK)![1];
    expect(await readInvite(token)).toMatchObject({ state: "open", destination: "/advisor", signInPath: "/advisor/sign-in?site=zulu" });
  });
});

describe("an expired link", () => {
  it("offers a new link, sent only to the invited address, and the old one stops working", async () => {
    const { token } = await coChairInvite();
    const later = new Date(Date.now() + (INVITE_DAYS + 1) * DAY);
    expect((await readInvite(token, later)).state).toBe("expired");

    fakeWorld().sent.length = 0;
    // Whatever the form says, the new link goes to the invited address.
    const answer = await requestNewLink(token, "203.0.113.5", form({ email: "someone@else.test" }), later);
    expect(answer).toEqual({ status: "done", message: NEW_LINK_SENT });
    expect(fakeWorld().sent).toHaveLength(1);
    const mail = fakeWorld().sent[0];
    expect(mail.to).toBe("cole@chairs.test");
    const fresh = tokenIn(mail.text);
    expect(fresh).not.toBe(token);

    expect((await readInvite(token, later)).state).toBe("gone");
    expect((await readInvite(fresh, later)).state).toBe("open");
  });

  it("is not renewed while it still works", async () => {
    const { token } = await coChairInvite();
    fakeWorld().sent.length = 0;
    const answer = await requestNewLink(token, "203.0.113.5", form());
    expect(answer.status).toBe("error");
    expect(fakeWorld().sent).toHaveLength(0);
  });
});

describe("tracking in SendGrid", () => {
  it("is off for every invitation, so no link is rewritten", async () => {
    await coChairInvite();
    const mail = fakeWorld().sent.find((m) => m.to === "cole@chairs.test");
    expect(mail?.tracking).toEqual({ clickTracking: { enable: false, enableText: false }, openTracking: { enable: false } });
  });

  it("counts opens only when asked, and never clicks", async () => {
    await sendEmail({ kind: "chair_outreach", to: "pat@prospect.test", sender: "chairInvite", subject: "Hello", text: "Hi", trackOpens: true });
    expect(fakeWorld().sent[0].tracking).toEqual({ clickTracking: { enable: false, enableText: false }, openTracking: { enable: true } });
  });
});

describe("a sign-up Clerk refuses", () => {
  it("is noted in the log with Clerk's code and the invitation's reference, and nothing else", async () => {
    const { token } = await coChairInvite();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await noteSignUpFailure(token, "form_param_missing", "203.0.113.5");
    await noteSignUpFailure(token, "<script>alert(1)</script>", "203.0.113.5");
    const lines = warn.mock.calls.map((call) => String(call[0]));
    warn.mockRestore();
    expect(lines[0]).toMatch(/^invite failed ref [0-9a-f]{8} \(Clerk refused the sign-up, form_param_missing\)$/);
    expect(lines[1]).toContain("Clerk refused the sign-up, other");
    expect(lines.join("\n")).not.toContain(token);
    // The invitation is still waiting.
    expect((await readInvite(token)).state).toBe("open");
  });
});
