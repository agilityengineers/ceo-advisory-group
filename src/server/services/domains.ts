import "server-only";
import { env } from "@/server/env";
import { fakeHasDns, fakeId, fakeWorld } from "./fake-world";
import { logError } from "@/server/log";

/**
 * Chairs' own domains on the platform, through Cloudflare for SaaS.
 *
 * Each address a chair connects becomes a "custom hostname" on the
 * platform's own Cloudflare zone. The chair points the address at the
 * platform's CNAME target; Cloudflare then confirms the address and issues
 * its certificate. An address is connected when both are done.
 *
 * Written against Cloudflare's API as documented in December 2026:
 *   POST   /zones/{zone}/custom_hostnames            create
 *   GET    /zones/{zone}/custom_hostnames/{id}       read
 *   PATCH  /zones/{zone}/custom_hostnames/{id}       check again (resets Cloudflare's retry clock)
 *   DELETE /zones/{zone}/custom_hostnames/{id}       remove
 * The token needs "SSL and Certificates: Edit" on the zone.
 */

export type DomainStage = "pending_dns" | "verifying" | "ssl_issuing" | "live" | "failed";

export type ProviderHostname = {
  id: string;
  hostname: string;
  /** The address is confirmed and its certificate is live. */
  connected: boolean;
  /** Where this hostname is in Cloudflare's verification and SSL flow. */
  stage: DomainStage;
  /** In plain words, when Cloudflare has refused or given up. */
  problem: string | null;
  /** A TXT record that proves ownership ahead of time. Optional for the chair. */
  ownership: { name: string; value: string } | null;
};

export interface DomainProvider {
  /** False for the stand-in used on a developer machine and in tests. */
  readonly live: boolean;
  /** The name a chair points their address at. */
  cnameTarget(): string;
  create(hostname: string): Promise<ProviderHostname>;
  get(id: string): Promise<ProviderHostname | null>;
  /** Asks for the address to be checked again now. Null when it no longer exists. */
  recheck(id: string): Promise<ProviderHostname | null>;
  remove(id: string): Promise<void>;
}

export class DomainProviderError extends Error {}

// ---------------------------------------------------------------- Cloudflare

type CfCustomHostname = {
  id: string;
  hostname: string;
  status: string;
  verification_errors?: string[];
  ownership_verification?: { type?: string; name?: string; value?: string };
  ssl?: { status?: string; validation_errors?: { message?: string }[] };
};

type CfEnvelope<T> = { success: boolean; errors?: { code: number; message: string }[]; result: T | null };

/** Hostname states Cloudflare will not recover from without someone stepping in. */
const REFUSED = new Set(["blocked", "pending_blocked", "test_blocked", "test_failed"]);
/** The record was not found before Cloudflare stopped looking. Checking again restarts it. */
const GAVE_UP = new Set(["moved", "deleted", "pending_deletion"]);

export function describeCloudflareHostname(raw: CfCustomHostname): ProviderHostname {
  const sslStatus = raw.ssl?.status ?? "";
  const connected = raw.status === "active" && sslStatus === "active";
  let problem: string | null = null;
  if (REFUSED.has(raw.status)) {
    problem = "Cloudflare will not accept this address. Ask your super admin to look into it.";
  } else if (GAVE_UP.has(raw.status)) {
    problem = "The record was not found in time. Add it, then check again.";
  } else if (sslStatus.endsWith("_timed_out") || sslStatus === "expired") {
    problem = "The security certificate was not issued in time. Check again to retry.";
  } else if (raw.verification_errors?.length && raw.status !== "active") {
    problem = raw.verification_errors[0];
  } else if (raw.ssl?.validation_errors?.length && sslStatus !== "active") {
    const first = raw.ssl.validation_errors[0]?.message;
    if (first) problem = first;
  }

  let stage: DomainStage;
  if (connected) {
    stage = "live";
  } else if (problem) {
    stage = "failed";
  } else if (raw.status === "active") {
    stage = "ssl_issuing";
  } else if (
    raw.status === "pending_validation" ||
    sslStatus === "pending_validation" ||
    sslStatus === "pending_issuance" ||
    sslStatus === "pending_deployment"
  ) {
    stage = "verifying";
  } else {
    stage = "pending_dns";
  }

  const ownership =
    raw.ownership_verification?.name && raw.ownership_verification.value
      ? { name: raw.ownership_verification.name, value: raw.ownership_verification.value }
      : null;
  return { id: raw.id, hostname: raw.hostname, connected, stage, problem, ownership };
}

export class CloudflareDomainProvider implements DomainProvider {
  readonly live = true;
  constructor(
    private settings: { token: string; zoneId: string; cnameTarget: string },
    private fetcher: typeof fetch = fetch,
  ) {}

  cnameTarget() {
    return this.settings.cnameTarget;
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: CfEnvelope<T> }> {
    let response: Response;
    try {
      response = await this.fetcher(
        `https://api.cloudflare.com/client/v4/zones/${this.settings.zoneId}/custom_hostnames${path}`,
        {
          method,
          headers: {
            Authorization: `Bearer ${this.settings.token}`,
            "Content-Type": "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(10_000),
        },
      );
    } catch {
      throw new DomainProviderError("Cloudflare did not answer. Try again in a moment.");
    }
    const data = (await response.json().catch(() => null)) as CfEnvelope<T> | null;
    return { status: response.status, data: data ?? { success: false, result: null } };
  }

  private fail(data: CfEnvelope<unknown>): never {
    // Cloudflare's own words go to the server log; the chair gets plain ones.
    const reason = data.errors?.map((e) => `${e.code} ${e.message}`).join("; ") || "no reason given";
    logError("Cloudflare custom hostname call failed", reason);
    throw new DomainProviderError("Cloudflare could not set up that address. Try again in a moment.");
  }

  async create(hostname: string) {
    // "http" needs nothing from the chair beyond the CNAME itself.
    const created = await this.call<CfCustomHostname>("POST", "", {
      hostname,
      ssl: { method: "http", type: "dv" },
    });
    if (created.data.success && created.data.result) return describeCloudflareHostname(created.data.result);

    // It may already be there from an earlier try.
    const found = await this.call<CfCustomHostname[]>("GET", `?hostname=${encodeURIComponent(hostname)}`);
    const match = found.data.result?.find((h) => h.hostname === hostname);
    if (match) return describeCloudflareHostname(match);
    this.fail(created.data);
  }

  async get(id: string) {
    const got = await this.call<CfCustomHostname>("GET", `/${encodeURIComponent(id)}`);
    if (got.status === 404) return null;
    if (!got.data.success || !got.data.result) this.fail(got.data);
    return describeCloudflareHostname(got.data.result);
  }

  async recheck(id: string) {
    // Sending the same certificate settings again tells Cloudflare to look now.
    const patched = await this.call<CfCustomHostname>("PATCH", `/${encodeURIComponent(id)}`, {
      ssl: { method: "http", type: "dv" },
    });
    if (patched.status === 404) return null;
    if (!patched.data.success || !patched.data.result) this.fail(patched.data);
    return describeCloudflareHostname(patched.data.result);
  }

  async remove(id: string) {
    const removed = await this.call<unknown>("DELETE", `/${encodeURIComponent(id)}`);
    if (removed.status === 404 || removed.data.success) return;
    this.fail(removed.data);
  }
}

// ---------------------------------------------------------------------- fake

export const FAKE_CNAME_TARGET = "customers.platform.test";

/**
 * The stand-in. An address is connected once the pretend public DNS holds
 * a CNAME from it to the target (see fake-world.ts).
 */
export class FakeDomainProvider implements DomainProvider {
  readonly live = false;

  cnameTarget() {
    return env().CLOUDFLARE_CNAME_TARGET || FAKE_CNAME_TARGET;
  }

  private describe(entry: { id: string; hostname: string }): ProviderHostname {
    const connected = fakeHasDns({ type: "CNAME", name: entry.hostname, content: this.cnameTarget() });
    return {
      id: entry.id,
      hostname: entry.hostname,
      connected,
      stage: connected ? "live" : "pending_dns",
      problem: null,
      ownership: { name: `_cf-custom-hostname.${entry.hostname}`, value: `fake-ownership-${entry.id}` },
    };
  }

  async create(hostname: string) {
    const world = fakeWorld();
    world.calls.push(`domains.create ${hostname}`);
    let entry = world.customHostnames.find((h) => h.hostname === hostname);
    if (!entry) {
      entry = { id: fakeId("ch"), hostname };
      world.customHostnames.push(entry);
    }
    return this.describe(entry);
  }

  async get(id: string) {
    const entry = fakeWorld().customHostnames.find((h) => h.id === id);
    return entry ? this.describe(entry) : null;
  }

  async recheck(id: string) {
    fakeWorld().calls.push(`domains.recheck ${id}`);
    return this.get(id);
  }

  async remove(id: string) {
    const world = fakeWorld();
    world.calls.push(`domains.remove ${id}`);
    world.customHostnames = world.customHostnames.filter((h) => h.id !== id);
  }
}

/**
 * The provider in use. Cloudflare when its three settings are present;
 * otherwise the stand-in, which a developer machine and the tests use.
 */
export function domainProvider(): DomainProvider {
  const settings = env();
  if (
    settings.SERVICES_MODE !== "fake" &&
    settings.CLOUDFLARE_API_TOKEN &&
    settings.CLOUDFLARE_ZONE_ID &&
    settings.CLOUDFLARE_CNAME_TARGET
  ) {
    return new CloudflareDomainProvider({
      token: settings.CLOUDFLARE_API_TOKEN,
      zoneId: settings.CLOUDFLARE_ZONE_ID,
      cnameTarget: settings.CLOUDFLARE_CNAME_TARGET,
    });
  }
  return new FakeDomainProvider();
}
