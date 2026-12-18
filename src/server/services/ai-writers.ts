import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { env } from "@/server/env";
import { fakeWorld } from "./fake-world";

/**
 * The two AI services a chair connects with their own key, for drafting
 * landing pages: Claude (Anthropic) and ChatGPT (OpenAI). Each sits
 * behind one small interface with a real implementation and a stand-in.
 *
 * The chair's key pays for every call. Nothing here stores, returns or
 * logs a key, or a request that carries one: callers hand the key in for
 * the length of a call, and errors are turned into plain messages before
 * they leave this file.
 */

export type AiProvider = "anthropic" | "openai";

export type AiKeyTest = { ok: true } | { ok: false; message: string };

export type AiWriteRequest = {
  system: string;
  prompt: string;
  /** A short name for the answer's shape, such as "landing_page". */
  schemaName: string;
  /** The answer's shape. Lengths and wording are checked by the caller afterwards. */
  shape: z.ZodObject;
  /** What the stand-in answers with, made by the caller for this request. */
  standIn: () => unknown;
};

export type AiWriteFailure = "key" | "busy" | "timeout" | "refused" | "invalid" | "failed";
export type AiWriteResult = { ok: true; output: unknown } | { ok: false; failure: AiWriteFailure; message: string };

export interface AiWriter {
  /** A cheap signed-in read that proves the key works. Costs nothing. */
  test(): Promise<AiKeyTest>;
  /** One request for structured output. Never throws for a service problem. */
  write(request: AiWriteRequest): Promise<AiWriteResult>;
}

/** The models used unless the owner names others (AI_ANTHROPIC_MODEL, AI_OPENAI_MODEL). Current as of December 2026. */
const DEFAULT_MODELS: Record<AiProvider, string> = {
  anthropic: "claude-opus-5-5",
  openai: "gpt-6.3-astra",
};

function model(provider: AiProvider): string {
  const settings = env();
  const chosen = provider === "anthropic" ? settings.AI_ANTHROPIC_MODEL : settings.AI_OPENAI_MODEL;
  return chosen?.trim() || DEFAULT_MODELS[provider];
}

/** How long a draft may take before the chair is told to try again. */
const WRITE_TIMEOUT_MS = 120_000;
const TEST_TIMEOUT_MS = 15_000;
const MAX_OUTPUT_TOKENS = 16_000;

const NAME: Record<AiProvider, string> = { anthropic: "Anthropic", openai: "OpenAI" };

function failure(provider: AiProvider, kind: AiWriteFailure): AiWriteResult {
  const name = NAME[provider];
  const messages: Record<AiWriteFailure, string> = {
    key: `${name} did not accept your key. Remove it under AI connection and connect a new one.`,
    busy: `${name} is busy, or your ${name} account has reached its limit. Nothing was saved. Try again in a few minutes.`,
    timeout: "The AI took too long to answer. Nothing was saved. Try again.",
    refused: "The AI would not write this page. Change the industry, the area or the angle, then try again.",
    invalid: "The AI's draft did not pass our checks, so nothing was saved. Try again.",
    failed: `${name} could not write the page just now. Nothing was saved. Try again in a moment.`,
  };
  return { ok: false, failure: kind, message: messages[kind] };
}

const notAccepted = (provider: AiProvider): AiKeyTest => ({
  ok: false,
  message: `${NAME[provider]} did not accept that key. Check it and try again.`,
});
const couldNotCheck = (provider: AiProvider): AiKeyTest => ({
  ok: false,
  message: `${NAME[provider]} could not check that key just now. Try again in a moment.`,
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// ------------------------------------------------------------------ Anthropic

/**
 * Claude through Anthropic's own SDK, on the chair's key. The key and the
 * address are set here, so no setting on the server can send the key
 * anywhere else or swap in another account. A policy decline is retried
 * by Anthropic on its default fallback model; a decline that stands is
 * reported as such.
 */
class LiveAnthropicWriter implements AiWriter {
  constructor(private apiKey: string) {}

  private client(timeout: number) {
    return new Anthropic({
      apiKey: this.apiKey,
      authToken: null,
      baseURL: "https://api.anthropic.com",
      timeout,
      maxRetries: 1,
      logLevel: "off",
    });
  }

  async test(): Promise<AiKeyTest> {
    try {
      await this.client(TEST_TIMEOUT_MS).models.list({ limit: 1 });
      return { ok: true };
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return notAccepted("anthropic");
      return couldNotCheck("anthropic");
    }
  }

  async write(request: AiWriteRequest): Promise<AiWriteResult> {
    let response;
    try {
      response = await this.client(WRITE_TIMEOUT_MS).beta.messages.create(
        {
          model: model("anthropic"),
          max_tokens: MAX_OUTPUT_TOKENS,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium", format: betaZodOutputFormat(request.shape) },
          system: request.system,
          messages: [{ role: "user", content: request.prompt }],
        },
        { signal: AbortSignal.timeout(WRITE_TIMEOUT_MS + 30_000) },
      );
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return failure("anthropic", "key");
      if (error instanceof Anthropic.RateLimitError) return failure("anthropic", "busy");
      if (error instanceof Anthropic.APIConnectionTimeoutError || error instanceof Anthropic.APIUserAbortError) return failure("anthropic", "timeout");
      if (error instanceof Anthropic.APIError && error.status === 529) return failure("anthropic", "busy");
      return failure("anthropic", "failed");
    }
    if (response.stop_reason === "refusal") return failure("anthropic", "refused");
    if (response.stop_reason === "max_tokens") return failure("anthropic", "invalid");
    const text = response.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
    const output = parseJson(text);
    return output === undefined ? failure("anthropic", "invalid") : { ok: true, output };
  }
}

// ------------------------------------------------------------------ OpenAI

type OpenAiResponse = {
  status?: string;
  output?: { type?: string; content?: { type?: string; text?: string; refusal?: string }[] }[];
};

/** The answer's shape as OpenAI's strict structured outputs take it: every field required, nothing extra. */
export function openAiSchema(shape: z.ZodObject): Record<string, unknown> {
  const schema = { ...(z.toJSONSchema(shape) as Record<string, unknown>) };
  delete schema.$schema;
  return schema;
}

/**
 * ChatGPT through OpenAI's Responses API (POST /v1/responses) with
 * structured output, as documented in December 2026. Plain fetch: one
 * request, no SDK needed. The request is not stored on OpenAI's side.
 */
class LiveOpenAiWriter implements AiWriter {
  constructor(private apiKey: string) {}

  private async call(method: "GET" | "POST", path: string, timeout: number, body?: unknown) {
    return fetch(`https://api.openai.com/v1${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  }

  async test(): Promise<AiKeyTest> {
    let response: Response;
    try {
      response = await this.call("GET", "/models", TEST_TIMEOUT_MS);
    } catch {
      return couldNotCheck("openai");
    }
    if (response.status === 401 || response.status === 403) return notAccepted("openai");
    return response.ok ? { ok: true } : couldNotCheck("openai");
  }

  async write(request: AiWriteRequest): Promise<AiWriteResult> {
    let response: Response;
    try {
      response = await this.call("POST", "/responses", WRITE_TIMEOUT_MS, {
        model: model("openai"),
        instructions: request.system,
        input: request.prompt,
        reasoning: { effort: "low" },
        max_output_tokens: MAX_OUTPUT_TOKENS,
        store: false,
        text: { format: { type: "json_schema", name: request.schemaName, schema: openAiSchema(request.shape), strict: true } },
      });
    } catch (error) {
      if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return failure("openai", "timeout");
      return failure("openai", "failed");
    }
    if (response.status === 401 || response.status === 403) return failure("openai", "key");
    if (response.status === 429) return failure("openai", "busy");
    if (!response.ok) return failure("openai", "failed");
    const data = (await response.json().catch(() => null)) as OpenAiResponse | null;
    if (!data) return failure("openai", "failed");
    if (data.status === "incomplete") return failure("openai", "invalid");
    const parts = (data.output ?? []).filter((item) => item.type === "message").flatMap((item) => item.content ?? []);
    if (parts.some((part) => part.type === "refusal")) return failure("openai", "refused");
    const text = parts.flatMap((part) => (part.type === "output_text" && part.text ? [part.text] : [])).join("");
    const output = parseJson(text);
    return output === undefined ? failure("openai", "invalid") : { ok: true, output };
  }
}

// ------------------------------------------------------------------ the stand-in

/** Answers from the fake world's queue, or with the request's own stand-in draft. See fake-world.ts. */
class FakeAiWriter implements AiWriter {
  constructor(
    private provider: AiProvider,
    private apiKey: string,
  ) {}

  async test(): Promise<AiKeyTest> {
    fakeWorld().calls.push(`ai.${this.provider}.test`);
    return this.apiKey.includes("invalid") ? notAccepted(this.provider) : { ok: true };
  }

  async write(request: AiWriteRequest): Promise<AiWriteResult> {
    const world = fakeWorld();
    world.calls.push(`ai.${this.provider}.write`);
    world.aiAsked.push({ provider: this.provider, schemaName: request.schemaName, system: request.system, prompt: request.prompt });
    const next = world.aiQueue.shift();
    if (this.apiKey.includes("invalid")) return failure(this.provider, "key");
    if (next === "fail") return failure(this.provider, "failed");
    if (next === "timeout") return failure(this.provider, "timeout");
    if (next === "refuse") return failure(this.provider, "refused");
    if (next === "invalid") return { ok: true, output: { headline: 42, towns: "everywhere" } };
    if (next && typeof next === "object") return { ok: true, output: next.output };
    return { ok: true, output: request.standIn() };
  }
}

// ------------------------------------------------------------------ factory

export function aiWriter(provider: AiProvider, apiKey: string): AiWriter {
  if (env().SERVICES_MODE === "fake") return new FakeAiWriter(provider, apiKey);
  return liveAiWriter(provider, apiKey);
}

/** The real service, whatever SERVICES_MODE says. Only for tests that answer in the service's place. */
export function liveAiWriter(provider: AiProvider, apiKey: string): AiWriter {
  return provider === "anthropic" ? new LiveAnthropicWriter(apiKey) : new LiveOpenAiWriter(apiKey);
}
