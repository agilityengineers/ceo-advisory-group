import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Viewer } from "@/server/auth/viewer";

/**
 * Limits on what one address may send, for the signed-in actions that email
 * someone each time. Called as a browser would call them: whoever is signed
 * in, and the address the request proxy worked out, are all they know.
 */
const request = vi.hoisted(() => ({ viewer: null as Viewer | null, address: "203.0.113.40" }));
vi.mock("@/server/auth/viewer", () => ({ getViewer: async () => request.viewer }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-cag-visitor": request.address }) }));

const { askVerifiedAction } = await import("@/features/advisors/actions");
const { TOO_MANY } = await import("@/features/leads/protect");
const { fakeWorld, resetFakeWorld } = await import("@/server/services/fake-world");
const { makeMember, makeSite, resetDatabase, seedProgram } = await import("./helpers");

beforeEach(async () => {
  await resetDatabase();
  resetFakeWorld();
});

describe("Ask to be verified", () => {
  it("emails the platform admin, and one address may ask only so often", async () => {
    const site = await makeSite("alpha");
    await seedProgram("ta");
    const { user, member } = await makeMember(site.id, "chair", "chair@alpha.test");
    request.viewer = {
      userId: user.id,
      email: user.email,
      name: "Alpha Chair",
      isSuperAdmin: false,
      memberships: [{ memberId: member.id, siteId: site.id, siteSlug: "alpha", siteName: site.name, role: "chair", capabilities: null }],
    };
    request.address = "203.0.113.40";
    for (let i = 0; i < 5; i += 1) expect((await askVerifiedAction("alpha", "TA 01533")).ok).toBe(true);
    const sent = fakeWorld().sent.length;
    expect(await askVerifiedAction("alpha", "TA 01533")).toEqual({ ok: false, message: TOO_MANY });
    expect(fakeWorld().sent.length).toBe(sent);
    // Someone at another address is not held back.
    request.address = "203.0.113.41";
    expect((await askVerifiedAction("alpha", "TA 01533")).ok).toBe(true);
  });
});
