import { afterEach, describe, expect, it, vi } from "vitest";
import { logError, logInfo, logWarning, scrub } from "@/server/log";

/**
 * The server log never holds a key, a token, a password, a code, or a
 * visitor's email or phone. Every line the app writes goes through
 * src/server/log.ts; the lint rule "no-console" keeps it that way.
 */
describe("the server log", () => {
  afterEach(() => vi.restoreAllMocks());

  it("leaves out what a failed database query was sent", () => {
    const error = new Error(
      'Failed query: insert into "leads" ("name", "email", "phone") values ($1, $2, $3)\nparams: Greta Guest,greta@example.com,(404) 555-0100',
    );
    const logged = scrub(error.message);
    expect(logged).toContain('insert into "leads"');
    expect(logged).not.toContain("greta");
    expect(logged).not.toContain("555");
    expect(logged).not.toContain("Greta Guest");
  });

  it("leaves out email addresses, phone numbers, keys and tokens", () => {
    const text = [
      "to lena+ceo@example.com",
      "call +1 (404) 555-0199",
      "key sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      "SendGrid SG.abcdefghijklmnop.qrstuvwxyz0123456789",
      "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.signature",
      "password=hunter2-is-long",
      "code: pocket-1",
      "token abcdefghijklmnopqrstuvwxyz0123456789ABCD",
    ].join("; ");
    const logged = scrub(text);
    for (const secret of ["lena", "555-0199", "sk-ant", "SG.abc", "eyJhbGci", "hunter2", "pocket-1", "abcdefghijklmnopqrstuvwxyz0123456789ABCD"]) {
      expect(logged, secret).not.toContain(secret);
    }
  });

  it("keeps what helps find the fault", () => {
    expect(scrub("Cloudflare custom hostname call failed: 1406 Invalid custom hostname")).toBe(
      "Cloudflare custom hostname call failed: 1406 Invalid custom hostname",
    );
  });

  it("writes one plain line, never an error object with its stack", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const failure = new TypeError("Cannot read properties of undefined, for ann@example.com");
    logError("A guest request failed", failure);
    logWarning("A feed could not be refreshed", "timed out after 8000 ms");
    logInfo("[email not sent: no SendGrid key] meeting.guest_request");
    expect(error).toHaveBeenCalledWith("A guest request failed: TypeError: Cannot read properties of undefined, for (an email address)");
    expect(warn).toHaveBeenCalledWith("A feed could not be refreshed: timed out after 8000 ms");
    expect(info).toHaveBeenCalledWith("[email not sent: no SendGrid key] meeting.guest_request");
    for (const call of [...error.mock.calls, ...warn.mock.calls]) expect(call.every((part) => typeof part === "string")).toBe(true);
  });
});
