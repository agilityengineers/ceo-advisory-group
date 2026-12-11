import { afterEach, describe, expect, it, vi } from "vitest";
import { standInCopy } from "@/features/landing-pages/prompt";
import { aiCopyShape } from "@/features/landing-pages/rules";
import { liveAiWriter, type AiWriteRequest } from "@/server/services/ai-writers";

/**
 * The real AI services' requests and answers, with the test answering in
 * the service's place: nothing leaves the machine. They check where the
 * chair's key goes (only to the service, only in its header), the shape
 * of what is asked for, and that every kind of answer becomes a plain
 * message rather than an error with the key in it.
 */

const KEY = "sk-live-looking-key-for-request-tests-Z8y7";
const copy = standInCopy({ industry: "Manufacturing", area: "North Atlanta", siteName: "Alpha CEO Group", chairFirstNames: "Ann" });

const request: AiWriteRequest = {
  system: "System words.",
  prompt: "Prompt words.",
  schemaName: "landing_page",
  shape: aiCopyShape,
  standIn: () => {
    throw new Error("The stand-in is never used by a real service.");
  },
};

type Seen = { url: string; method: string; headers: Headers; body: unknown };

/** Answers every request with the next of `answers`, and keeps what was asked. */
function answerWith(...answers: { status: number; body: unknown }[]): Seen[] {
  const seen: Seen[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      const raw = init?.body;
      seen.push({ url, method: init?.method ?? "GET", headers, body: typeof raw === "string" ? JSON.parse(raw) : undefined });
      const next = answers.shift() ?? { status: 500, body: {} };
      return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
    }),
  );
  return seen;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Claude (Anthropic), answered in its place", () => {
  it("tests a key with a free read, sending the key only to Anthropic in its own header", async () => {
    const seen = answerWith({ status: 200, body: { data: [], has_more: false, first_id: null, last_id: null } });
    expect(await liveAiWriter("anthropic", KEY).test()).toEqual({ ok: true });
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/models\?limit=1/);
    // The SDK sends the key as a bearer token.
    expect(seen[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(seen[0].url).not.toContain(KEY);
  });

  it("says plainly when Anthropic refuses the key", async () => {
    answerWith({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } });
    expect(await liveAiWriter("anthropic", KEY).test()).toEqual({ ok: false, message: "Anthropic did not accept that key. Check it and try again." });
  });

  it("asks for the fixed JSON shape, with fallbacks on a decline, and reads the answer", async () => {
    const message = (content: unknown[], stopReason = "end_turn") => ({
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "test-model",
      content,
      stop_reason: stopReason,
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 10 },
    });
    const seen = answerWith({ status: 200, body: message([{ type: "text", text: JSON.stringify(copy) }]) });
    const answer = await liveAiWriter("anthropic", KEY).write(request);
    expect(answer).toEqual({ ok: true, output: copy });

    const asked = seen[0];
    expect(asked.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(asked.headers.get("authorization")).toBe(`Bearer ${KEY}`);
    expect(asked.headers.get("anthropic-beta")).toContain("server-side-fallback-2026-07-01");
    const body = asked.body as Record<string, unknown> & { output_config: { format: { type: string; schema: { required: string[] } } } };
    expect(body).toMatchObject({ system: "System words.", messages: [{ role: "user", content: "Prompt words." }], fallbacks: "default" });
    expect(body.output_config.format.type).toBe("json_schema");
    expect(body.output_config.format.schema.required).toHaveLength(10);
    expect(JSON.stringify(body)).not.toContain(KEY);

    answerWith({ status: 200, body: message([], "refusal") });
    expect(await liveAiWriter("anthropic", KEY).write(request)).toMatchObject({ ok: false, failure: "refused" });
    answerWith({ status: 200, body: message([{ type: "text", text: "{ not json" }]) });
    expect(await liveAiWriter("anthropic", KEY).write(request)).toMatchObject({ ok: false, failure: "invalid" });
    answerWith({ status: 401, body: { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } } });
    expect(await liveAiWriter("anthropic", KEY).write(request)).toMatchObject({ ok: false, failure: "key" });
  });
});

describe("ChatGPT (OpenAI), answered in its place", () => {
  it("tests a key with a free read, sending the key only to OpenAI in its own header", async () => {
    const seen = answerWith({ status: 200, body: { object: "list", data: [] } });
    expect(await liveAiWriter("openai", KEY).test()).toEqual({ ok: true });
    expect(seen[0].url).toBe("https://api.openai.com/v1/models");
    expect(seen[0].headers.get("authorization")).toBe(`Bearer ${KEY}`);
    answerWith({ status: 401, body: { error: { message: "Incorrect API key provided" } } });
    expect(await liveAiWriter("openai", KEY).test()).toEqual({ ok: false, message: "OpenAI did not accept that key. Check it and try again." });
  });

  it("asks for strict structured output, keeps nothing at OpenAI, and reads the answer", async () => {
    const seen = answerWith({
      status: 200,
      body: { status: "completed", output: [{ type: "reasoning", content: [] }, { type: "message", content: [{ type: "output_text", text: JSON.stringify(copy) }] }] },
    });
    expect(await liveAiWriter("openai", KEY).write(request)).toEqual({ ok: true, output: copy });
    const body = seen[0].body as Record<string, unknown> & { text: { format: { type: string; strict: boolean; name: string; schema: { additionalProperties: boolean } } } };
    expect(seen[0].url).toBe("https://api.openai.com/v1/responses");
    expect(seen[0].method).toBe("POST");
    expect(body).toMatchObject({ instructions: "System words.", input: "Prompt words.", store: false });
    expect(body.text.format).toMatchObject({ type: "json_schema", name: "landing_page", strict: true, schema: { additionalProperties: false } });

    answerWith({ status: 200, body: { status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "I can't help with that." }] }] } });
    expect(await liveAiWriter("openai", KEY).write(request)).toMatchObject({ ok: false, failure: "refused" });
    answerWith({ status: 200, body: { status: "incomplete", output: [] } });
    expect(await liveAiWriter("openai", KEY).write(request)).toMatchObject({ ok: false, failure: "invalid" });
    answerWith({ status: 429, body: { error: { message: "Rate limit" } } });
    expect(await liveAiWriter("openai", KEY).write(request)).toMatchObject({
      ok: false,
      failure: "busy",
      message: "OpenAI is busy, or your OpenAI account has reached its limit. Nothing was saved. Try again in a few minutes.",
    });
  });
});
