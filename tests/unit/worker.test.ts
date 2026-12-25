import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../../worker/src/index";

const env = { ORIGIN_URL: "https://the-app.replit.app", EDGE_SHARED_SECRET: "real-secret" };

describe("the Cloudflare Worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  function capture() {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: URL | string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response("ok");
    });
    return calls;
  }

  it("forwards to the app and says which address the visitor used", async () => {
    const calls = capture();
    await worker.fetch(new Request("https://jane.ceo-advisory-group.com/meetings/next?x=1"), env);
    expect(calls[0].url).toBe("https://the-app.replit.app/meetings/next?x=1");
    const headers = calls[0].init.headers as Headers;
    expect(headers.get("x-site-host")).toBe("jane.ceo-advisory-group.com");
    expect(headers.get("x-edge-secret")).toBe("real-secret");
    expect(headers.get("x-forwarded-host")).toBe("jane.ceo-advisory-group.com");
    expect(headers.get("x-forwarded-proto")).toBe("https");
    expect(calls[0].init.redirect).toBe("manual");
  });

  it("overwrites any address or secret the visitor tried to send", async () => {
    const calls = capture();
    await worker.fetch(
      new Request("https://attacker.example.com/", {
        headers: {
          "x-site-host": "victim.ceo-advisory-group.com",
          "x-edge-secret": "a-guess",
          "x-forwarded-host": "victim.ceo-advisory-group.com",
        },
      }),
      env,
    );
    const headers = calls[0].init.headers as Headers;
    expect(headers.get("x-site-host")).toBe("attacker.example.com");
    expect(headers.get("x-forwarded-host")).toBe("attacker.example.com");
    expect(headers.get("x-edge-secret")).toBe("real-secret");
  });

  it("passes a form post through with its body", async () => {
    const calls = capture();
    await worker.fetch(
      new Request("https://app.ceo-advisory-group.com/api/edge-check", { method: "POST", body: "hello" }),
      env,
    );
    expect(calls[0].init.method).toBe("POST");
    expect(calls[0].init.body).toBeTruthy();
  });

  it("asks for a site's robots file under the name the hosting service does not answer itself", async () => {
    const calls = capture();
    await worker.fetch(new Request("https://jane.ceo-advisory-group.com/robots.txt"), env);
    await worker.fetch(new Request("https://chair-dashboard.com/robots.txt?x=1", { method: "HEAD" }), env);
    expect(calls.map((call) => call.url)).toEqual(["https://the-app.replit.app/robots-file", "https://the-app.replit.app/robots-file?x=1"]);
    expect((calls[0].init.headers as Headers).get("x-site-host")).toBe("jane.ceo-advisory-group.com");
    // The two halves must agree on the name.
    const { ROBOTS_ALIAS } = await import("@/server/tenancy/host");
    const { ROBOTS_ALIAS: workerAlias } = await import("../../worker/src/index");
    expect(workerAlias).toBe(ROBOTS_ALIAS);
    // Only that one address, and only when it is being read.
    await worker.fetch(new Request("https://jane.ceo-advisory-group.com/robots.txt.old"), env);
    await worker.fetch(new Request("https://jane.ceo-advisory-group.com/robots.txt", { method: "POST", body: "x" }), env);
    expect(calls.slice(2).map((call) => call.url)).toEqual(["https://the-app.replit.app/robots.txt.old", "https://the-app.replit.app/robots.txt"]);
  });

  it("sends a page asked for without https to the same page with it, for good", async () => {
    const calls = capture();
    const response = await worker.fetch(new Request("http://chair-dashboard.com/?from=ad#top"), env);
    expect([response.status, response.headers.get("location")]).toEqual([301, "https://chair-dashboard.com/?from=ad"]);
    expect(calls).toEqual([]);
    // A form sent without https is passed on as it is: a redirect would lose what was sent.
    await worker.fetch(new Request("http://app.ceo-advisory-group.com/api/edge-check", { method: "POST", body: "hello" }), env);
    expect(calls).toHaveLength(1);
  });

  it("fails loudly when it has not been set up", async () => {
    const response = await worker.fetch(new Request("https://app.ceo-advisory-group.com/"), {
      ORIGIN_URL: "",
      EDGE_SHARED_SECRET: "",
    });
    expect(response.status).toBe(500);
  });
});

describe("the visitor's address, for the limits on public forms", () => {
  it("believes the first entry only when the Worker sent the request", async () => {
    const { visitorAddressFor } = await import("@/server/tenancy/host");
    // The Worker replaced the header with the address Cloudflare saw; the hosting service added its own after it.
    const viaWorker = new Headers({ "x-forwarded-for": "203.0.113.9, 172.70.1.2" });
    expect(visitorAddressFor(viaWorker, true)).toBe("203.0.113.9");
    // Straight to the hosting service: a visitor can type any first entry, so a new one each time gets them nowhere.
    const typed = new Headers({ "x-forwarded-for": "1.2.3.4, 198.51.100.20" });
    expect(visitorAddressFor(typed, false)).toBe("198.51.100.20");
    expect(visitorAddressFor(new Headers({ "x-forwarded-for": "5.6.7.8, 198.51.100.20" }), false)).toBe("198.51.100.20");
    expect(visitorAddressFor(new Headers({ "x-forwarded-for": "2001:db8::1" }), false)).toBe("2001:db8::1");
    expect(visitorAddressFor(new Headers({ "x-forwarded-for": "<script>" }), false)).toBe("unknown");
    expect(visitorAddressFor(new Headers(), false)).toBe("unknown");
  });
});
