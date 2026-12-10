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

  it("fails loudly when it has not been set up", async () => {
    const response = await worker.fetch(new Request("https://app.ceo-advisory-group.com/"), {
      ORIGIN_URL: "",
      EDGE_SHARED_SECRET: "",
    });
    expect(response.status).toBe(500);
  });
});
