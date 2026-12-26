import { NextRequest, type NextFetchEvent } from "next/server";
import { afterEach, describe, expect, it } from "vitest";
import proxy from "@/proxy";
import { platformContactEmail, platformSenders, resetEnvCache } from "@/server/env";
import { earlierAppHostUrl } from "@/server/tenancy/host";

/**
 * The platform moving to chair-dashboard.com: the address sign-in lives
 * at changes, the one it used to live at keeps leading there, and the
 * platform's email comes from the new domain. All of it is settings.
 */

const HOSTS = ["app.chair-dashboard.com", "app.ceo-advisory-group.com"];
const kept = { APP_HOSTS: process.env.APP_HOSTS, NODE_ENV: process.env.NODE_ENV };
const set = (values: Record<string, string | undefined>) => {
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete (process.env as Record<string, string | undefined>)[name];
    else (process.env as Record<string, string | undefined>)[name] = value;
  }
  resetEnvCache();
};
afterEach(() => set({ ...kept, PLATFORM_EMAIL_DOMAIN: undefined, EMAIL_NOREPLY_FROM: undefined, EMAIL_INVITE_FROM: undefined, PLATFORM_CONTACT_EMAIL: undefined }));

describe("an address the app used to live at", () => {
  it("leads to the same page at the address it lives at now", () => {
    const moved = (path: string, search = "") => earlierAppHostUrl("app.ceo-advisory-group.com", path, search, HOSTS, "production");
    expect(moved("/sign-in")).toBe("https://app.chair-dashboard.com/sign-in");
    // An invitation or an unsubscribe link in an email sent before the move, whole.
    expect(moved("/invite/abc_DEF-123")).toBe("https://app.chair-dashboard.com/invite/abc_DEF-123");
    expect(moved("/outreach/unsubscribe/tok", "?from=mail")).toBe("https://app.chair-dashboard.com/outreach/unsubscribe/tok?from=mail");
    expect(moved("/dashboard/zulu/leads", "?person=7")).toBe("https://app.chair-dashboard.com/dashboard/zulu/leads?person=7");
  });

  it("keeps the app's own endpoints, which another service may still be calling there", () => {
    for (const path of ["/api/stripe/webhook", "/api/health", "/api/edge-check", "/files/abc", "/__clerk/v1/client"]) {
      expect(earlierAppHostUrl("app.ceo-advisory-group.com", path, "", HOSTS, "production"), path).toBeNull();
    }
  });

  it("is only an address listed after the first, and only in production", () => {
    expect(earlierAppHostUrl("app.chair-dashboard.com", "/sign-in", "", HOSTS, "production")).toBeNull();
    expect(earlierAppHostUrl("alpharetta.ceo-advisory-group.com", "/", "", HOSTS, "production")).toBeNull();
    expect(earlierAppHostUrl("chair-dashboard.com", "/", "", HOSTS, "production")).toBeNull();
    // A developer's machine lists two addresses and uses both.
    expect(earlierAppHostUrl("localhost:3000", "/sign-in", "", ["app.localhost:3000", "localhost:3000"], "development")).toBeNull();
    expect(earlierAppHostUrl("app.ceo-advisory-group.com", "/sign-in", "", ["app.ceo-advisory-group.com"], "production")).toBeNull();
  });

  it("is sent on by the proxy before anything else looks at the request, and only when a page is being read", async () => {
    set({ APP_HOSTS: HOSTS.join(","), NODE_ENV: "production" });
    const ask = (host: string, path: string, method = "GET") => proxy(new NextRequest(`https://${host}${path}`, { method, headers: { host } }), {} as NextFetchEvent);
    const moved = (await ask("app.ceo-advisory-group.com", "/invite/abc?x=1"))!;
    expect([moved.status, moved.headers.get("location"), moved.headers.get("cache-control")]).toEqual([301, "https://app.chair-dashboard.com/invite/abc?x=1", "no-cache"]);
    // A form sent to the old address is not turned into a page: it is answered where it was sent.
    expect((await ask("app.ceo-advisory-group.com", "/sign-in", "POST"))!.status).not.toBe(301);
    expect((await ask("app.ceo-advisory-group.com", "/api/health"))!.status).not.toBe(301);
    expect((await ask("app.chair-dashboard.com", "/sign-in"))!.status).toBe(200);
  });
});

describe("the platform's own email", () => {
  it("comes from the platform's root domain until another is named", () => {
    expect(platformSenders()).toEqual({ chairInvite: "invitation@platform.test", invite: "invitation@platform.test", noreply: "noreply@platform.test" });
  });

  it("comes from the domain named for it, and one address can still be named outright", () => {
    set({ PLATFORM_EMAIL_DOMAIN: " Chair-Dashboard.com " });
    expect(platformSenders()).toEqual({ chairInvite: "invitation@chair-dashboard.com", invite: "invitation@chair-dashboard.com", noreply: "noreply@chair-dashboard.com" });
    set({ EMAIL_NOREPLY_FROM: "hello@chair-dashboard.com" });
    expect(platformSenders().noreply).toBe("hello@chair-dashboard.com");
    // A secret left blank is no setting: it must never become an empty sender.
    set({ EMAIL_NOREPLY_FROM: "", EMAIL_INVITE_FROM: "  ", PLATFORM_EMAIL_DOMAIN: "" });
    expect(platformSenders()).toEqual({ chairInvite: "invitation@platform.test", invite: "invitation@platform.test", noreply: "noreply@platform.test" });
  });

  it("is answered to the platform's team when a message names nobody to answer", async () => {
    const { sendEmail } = await import("@/server/services/email");
    const { fakeWorld } = await import("@/server/services/fake-world");
    expect(platformContactEmail()).toBeNull();
    await sendEmail({ kind: "test_none", to: "cal@chairs.test", sender: "noreply", subject: "One", text: "x" });
    set({ PLATFORM_CONTACT_EMAIL: "support@chair-dashboard.com" });
    await sendEmail({ kind: "test_team", to: "cal@chairs.test", sender: "noreply", subject: "Two", text: "x" });
    await sendEmail({ kind: "test_named", to: "cal@chairs.test", sender: "noreply", replyTo: "olive@owner.test", subject: "Three", text: "x" });
    expect(fakeWorld().sent.slice(-3).map((mail) => mail.replyTo ?? null)).toEqual([null, "support@chair-dashboard.com", "olive@owner.test"]);
    set({ PLATFORM_CONTACT_EMAIL: "not an address" });
    expect(platformContactEmail()).toBeNull();
  });
});
