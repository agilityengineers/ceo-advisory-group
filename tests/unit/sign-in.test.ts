import { afterEach, describe, expect, it, vi } from "vitest";
import { speakerCookieOptions } from "@/features/speakers/rules";
import { env, resetEnvCache } from "@/server/env";

/**
 * The test sign-in and the stand-in services exist for automated tests on a
 * developer's machine. A published app refuses to start with either.
 */
describe("signing in", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  it("refuses the test sign-in in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_PROVIDER", "test");
    vi.stubEnv("SERVICES_MODE", "live");
    resetEnvCache();
    expect(() => env()).toThrow("AUTH_PROVIDER=test is not allowed in production.");
  });

  it("refuses the stand-in services in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_PROVIDER", "clerk");
    vi.stubEnv("SERVICES_MODE", "fake");
    resetEnvCache();
    expect(() => env()).toThrow("SERVICES_MODE=fake is not allowed in production.");
  });

  it("has no test sign-in, and no stand-in services, while the real sign-in is in use", async () => {
    vi.stubEnv("AUTH_PROVIDER", "clerk");
    vi.stubEnv("SERVICES_MODE", "live");
    resetEnvCache();
    const form = new FormData();
    form.set("email", "owner@platform.test");
    const signIn = await import("@/app/api/test-auth/sign-in/route");
    const response = await signIn.POST(new Request("http://app.platform.test/api/test-auth/sign-in", { method: "POST", body: form }));
    expect(response.status).toBe(404);
    expect(response.headers.get("set-cookie")).toBeNull();
    const services = await import("@/app/api/test-services/route");
    expect((await services.GET()).status).toBe(404);
  });

  it("gives a speaker's cookie to that one page, out of reach of scripts, and over https once live", () => {
    expect(speakerCookieOptions("pat-phone", 14_400, true)).toEqual({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/speakers/pat-phone/edit",
      maxAge: 14_400,
    });
    expect(speakerCookieOptions("pat-phone", 14_400, false).secure).toBe(false);
  });
});
