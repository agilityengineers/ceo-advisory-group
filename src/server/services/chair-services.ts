import "server-only";
import { MailService } from "@sendgrid/mail";
import { lastFour } from "@/server/crypto";
import { PLATFORM } from "@/features/platform/identity";
import { env } from "@/server/env";
import { fakeAddDns, fakeHasDns, fakeId, fakeWorld } from "./fake-world";

/**
 * The two services a chair connects with their own key: SendGrid (their
 * email) and Cloudflare (their domain's DNS). Each sits behind a small
 * interface with a real implementation and a stand-in for tests.
 *
 * Nothing here stores, returns or logs a key. Callers hand one in for the
 * length of a call.
 */

export type KeyTest = { ok: true } | { ok: false; message: string };

// ------------------------------------------------------------------ SendGrid

export type SendingRecord = { type: string; host: string; data: string; valid: boolean };
export type SendingDomain = { id: string; domain: string; valid: boolean; records: SendingRecord[] };

export type ChairMail = {
  to: string;
  from: { email: string; name?: string };
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
  /** SendGrid's per-message tracking settings; see trackingSettings in email.ts. */
  trackingSettings?: { clickTracking: { enable: boolean; enableText: boolean }; openTracking: { enable: boolean } };
};

export interface ChairSendgrid {
  /** A cheap signed-in read that proves the key works and may send mail. */
  test(): Promise<KeyTest>;
  findDomain(domain: string): Promise<SendingDomain | null>;
  createDomain(domain: string): Promise<SendingDomain>;
  /** Asks SendGrid to look at the domain's records now. */
  validateDomain(id: string): Promise<SendingDomain>;
  send(mail: ChairMail): Promise<{ messageId?: string }>;
}

export class ChairServiceError extends Error {}

type SgDomain = {
  id: number;
  domain: string;
  valid: boolean;
  dns?: Record<string, { valid: boolean; type: string; host: string; data: string } | undefined>;
};

function fromSendgrid(raw: SgDomain): SendingDomain {
  const records = ["mail_cname", "dkim1", "dkim2"]
    .map((name) => raw.dns?.[name])
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({ type: r.type.toUpperCase(), host: r.host, data: r.data, valid: r.valid }));
  return { id: String(raw.id), domain: raw.domain, valid: raw.valid, records };
}

/**
 * SendGrid's v3 API as documented in December 2026: GET /v3/scopes,
 * GET and POST /v3/whitelabel/domains, POST /v3/whitelabel/domains/{id}/validate.
 */
class LiveSendgrid implements ChairSendgrid {
  constructor(private apiKey: string) {}

  private async call(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
    let response: Response;
    try {
      response = await fetch(`https://api.sendgrid.com/v3${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ChairServiceError("SendGrid did not answer. Try again in a moment.");
    }
    return { status: response.status, data: await response.json().catch(() => null) };
  }

  async test(): Promise<KeyTest> {
    const { status, data } = await this.call("GET", "/scopes");
    if (status === 401 || status === 403) {
      return { ok: false, message: "SendGrid did not accept that key. Check it and try again." };
    }
    if (status !== 200) return { ok: false, message: "SendGrid could not check that key. Try again in a moment." };
    const scopes = (data as { scopes?: string[] } | null)?.scopes ?? [];
    if (!scopes.includes("mail.send")) {
      return { ok: false, message: "That key works but is not allowed to send email. Create a key with Mail Send access." };
    }
    return { ok: true };
  }

  async findDomain(domain: string) {
    const { status, data } = await this.call("GET", `/whitelabel/domains?domain=${encodeURIComponent(domain)}&limit=50`);
    if (status !== 200 || !Array.isArray(data)) return null;
    const match = (data as SgDomain[]).find((d) => d.domain === domain);
    return match ? fromSendgrid(match) : null;
  }

  async createDomain(domain: string) {
    const { status, data } = await this.call("POST", "/whitelabel/domains", { domain, automatic_security: true });
    if (status === 401 || status === 403) {
      throw new ChairServiceError(
        "Your SendGrid key is not allowed to set up a sending domain. Create a key with Domain Authentication access, then replace the key.",
      );
    }
    if (status !== 201 && status !== 200) {
      throw new ChairServiceError("SendGrid could not set up that sending domain. Check the address and try again.");
    }
    return fromSendgrid(data as SgDomain);
  }

  async validateDomain(id: string) {
    const validated = await this.call("POST", `/whitelabel/domains/${encodeURIComponent(id)}/validate`);
    if (validated.status === 404) throw new ChairServiceError("SendGrid no longer has that sending domain. Save again to set it up.");
    if (validated.status !== 200) throw new ChairServiceError("SendGrid could not check the sending domain. Try again in a moment.");
    const read = await this.call("GET", `/whitelabel/domains/${encodeURIComponent(id)}`);
    if (read.status !== 200) throw new ChairServiceError("SendGrid could not check the sending domain. Try again in a moment.");
    const domain = fromSendgrid(read.data as SgDomain);
    return { ...domain, valid: (validated.data as { valid?: boolean } | null)?.valid === true };
  }

  async send(mail: ChairMail) {
    // Its own client per send: the shared one holds the platform's key.
    const client = new MailService();
    client.setApiKey(this.apiKey);
    const [response] = await client.send({
      to: mail.to,
      from: mail.from,
      replyTo: mail.replyTo,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers,
      trackingSettings: mail.trackingSettings,
    });
    return { messageId: String(response.headers["x-message-id"] ?? "") || undefined };
  }
}

class FakeSendgrid implements ChairSendgrid {
  constructor(private apiKey: string) {}

  private note(call: string) {
    fakeWorld().calls.push(`sendgrid.${call} key:${lastFour(this.apiKey)}`);
  }

  private describe(entry: { id: string; domain: string }): SendingDomain {
    const records: SendingRecord[] = [
      { host: `em${entry.id.replace(/\D/g, "")}.${entry.domain}`, data: "u1.wl.sendgrid.test" },
      { host: `s1._domainkey.${entry.domain}`, data: "s1.domainkey.u1.wl.sendgrid.test" },
      { host: `s2._domainkey.${entry.domain}`, data: "s2.domainkey.u1.wl.sendgrid.test" },
    ].map((r) => ({ type: "CNAME", ...r, valid: fakeHasDns({ type: "CNAME", name: r.host, content: r.data }) }));
    return { ...entry, valid: records.every((r) => r.valid), records };
  }

  async test(): Promise<KeyTest> {
    this.note("test");
    if (!this.apiKey.startsWith("SG.") || this.apiKey.includes("invalid")) {
      return { ok: false, message: "SendGrid did not accept that key. Check it and try again." };
    }
    if (this.apiKey.includes("nosend")) {
      return { ok: false, message: "That key works but is not allowed to send email. Create a key with Mail Send access." };
    }
    return { ok: true };
  }

  async findDomain(domain: string) {
    this.note(`findDomain ${domain}`);
    const entry = fakeWorld().sendgridDomains.find((d) => d.domain === domain);
    return entry ? this.describe(entry) : null;
  }

  async createDomain(domain: string) {
    this.note(`createDomain ${domain}`);
    const entry = { id: fakeId("sg"), domain };
    fakeWorld().sendgridDomains.push(entry);
    return this.describe(entry);
  }

  async validateDomain(id: string) {
    this.note(`validateDomain ${id}`);
    const entry = fakeWorld().sendgridDomains.find((d) => d.id === id);
    if (!entry) throw new ChairServiceError("SendGrid no longer has that sending domain. Save again to set it up.");
    return this.describe(entry);
  }

  async send(mail: ChairMail) {
    this.note("send");
    fakeWorld().sent.push({
      via: "chair",
      keyLast4: lastFour(this.apiKey),
      from: mail.from.email,
      fromName: mail.from.name ?? null,
      replyTo: mail.replyTo ?? null,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      headers: mail.headers ?? {},
      tracking: mail.trackingSettings,
    });
    return { messageId: fakeId("msg") };
  }
}

// ---------------------------------------------------------------- Cloudflare

export type ChairZone = { id: string; name: string };
export type ChairDnsRecord = { id: string; type: string; name: string; content: string };

export interface ChairDns {
  /** Checks the token itself, then that it can read DNS records. */
  test(): Promise<KeyTest>;
  /** The zone that holds a domain: the domain itself or a parent of it. */
  findZone(domain: string): Promise<ChairZone | null>;
  listRecords(zoneId: string, name: string): Promise<ChairDnsRecord[]>;
  createRecord(zoneId: string, record: { type: "CNAME" | "TXT"; name: string; content: string }): Promise<void>;
  deleteRecord(zoneId: string, recordId: string): Promise<void>;
}

/** "a.b.example.co.uk" gives itself, then each parent down to two labels. */
export function zoneCandidates(domain: string): string[] {
  const labels = domain.toLowerCase().split(".").filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i + 2 <= labels.length; i++) out.push(labels.slice(i).join("."));
  return out;
}

type CfEnvelope<T> = { success: boolean; result: T | null };

/**
 * Cloudflare's v4 API with the chair's own token, as documented in
 * December 2026. The narrowest token that works is "Zone, DNS, Edit" on
 * the chair's zone; finding the zone by name is documented as needing
 * "Zone, Zone, Read" as well.
 */
class LiveChairDns implements ChairDns {
  constructor(private token: string) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; data: CfEnvelope<T> }> {
    let response: Response;
    try {
      response = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
        method,
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      throw new ChairServiceError("Cloudflare did not answer. Try again in a moment.");
    }
    const data = (await response.json().catch(() => null)) as CfEnvelope<T> | null;
    return { status: response.status, data: data ?? { success: false, result: null } };
  }

  async test(): Promise<KeyTest> {
    const verified = await this.call<{ status?: string }>("GET", "/user/tokens/verify");
    if (!verified.data.success || verified.data.result?.status !== "active") {
      return { ok: false, message: "Cloudflare did not accept that token. Check it and try again." };
    }
    const zones = await this.call<ChairZone[]>("GET", "/zones?per_page=5");
    const first = zones.data.success ? zones.data.result?.[0] : undefined;
    if (!first) {
      return {
        ok: false,
        message:
          "That token works but cannot see any of your domains. Create it with Zone, Zone, Read and Zone, DNS, Edit for your domain.",
      };
    }
    const records = await this.call<unknown[]>("GET", `/zones/${first.id}/dns_records?per_page=1`);
    if (!records.data.success) {
      return {
        ok: false,
        message: "That token works but cannot read your domain's records. Create it with Zone, DNS, Edit for your domain.",
      };
    }
    return { ok: true };
  }

  async findZone(domain: string) {
    for (const name of zoneCandidates(domain)) {
      const found = await this.call<ChairZone[]>("GET", `/zones?name=${encodeURIComponent(name)}`);
      const zone = found.data.success ? found.data.result?.find((z) => z.name === name) : undefined;
      if (zone) return { id: zone.id, name: zone.name };
    }
    return null;
  }

  async listRecords(zoneId: string, name: string) {
    const found = await this.call<ChairDnsRecord[]>(
      "GET",
      `/zones/${zoneId}/dns_records?name=${encodeURIComponent(name)}&per_page=100`,
    );
    if (!found.data.success) throw new ChairServiceError("Cloudflare would not show that domain's records.");
    return (found.data.result ?? []).map((r) => ({ id: r.id, type: r.type, name: r.name, content: r.content }));
  }

  async createRecord(zoneId: string, record: { type: "CNAME" | "TXT"; name: string; content: string }) {
    const content = record.type === "TXT" && !record.content.startsWith('"') ? `"${record.content}"` : record.content;
    const created = await this.call<unknown>("POST", `/zones/${zoneId}/dns_records`, {
      type: record.type,
      name: record.name,
      content,
      ttl: 1,
      // Unproxied: the record must be visible for the other service to confirm it.
      proxied: false,
      comment: `Added by ${PLATFORM.name}`,
    });
    if (!created.data.success) {
      throw new ChairServiceError(
        `Cloudflare would not add the record for ${record.name}. Check that the token has Zone, DNS, Edit for this domain.`,
      );
    }
  }

  async deleteRecord(zoneId: string, recordId: string) {
    const removed = await this.call<unknown>("DELETE", `/zones/${zoneId}/dns_records/${recordId}`);
    if (!removed.data.success && removed.status !== 404) {
      throw new ChairServiceError("Cloudflare would not remove the old record.");
    }
  }
}

/** The stand-in: every domain is a zone of its own, and records land in the pretend public DNS. */
class FakeChairDns implements ChairDns {
  constructor(private token: string) {}

  private note(call: string) {
    fakeWorld().calls.push(`cloudflare.${call} key:${lastFour(this.token)}`);
  }

  async test(): Promise<KeyTest> {
    this.note("test");
    if (this.token.includes("invalid")) {
      return { ok: false, message: "Cloudflare did not accept that token. Check it and try again." };
    }
    if (this.token.includes("nozone")) {
      return {
        ok: false,
        message:
          "That token works but cannot see any of your domains. Create it with Zone, Zone, Read and Zone, DNS, Edit for your domain.",
      };
    }
    if (this.token.includes("nodns")) {
      return {
        ok: false,
        message: "That token works but cannot read your domain's records. Create it with Zone, DNS, Edit for your domain.",
      };
    }
    return { ok: true };
  }

  async findZone(domain: string) {
    this.note(`findZone ${domain}`);
    const candidates = zoneCandidates(domain);
    const name = candidates[candidates.length - 1];
    // A domain under "elsewhere.test" stands for one held at another DNS host.
    if (!name || name === "elsewhere.test") return null;
    return { id: `zone-${name}`, name };
  }

  async listRecords(_zoneId: string, name: string) {
    return fakeWorld().dns.filter((r) => r.name === name.toLowerCase());
  }

  async createRecord(_zoneId: string, record: { type: "CNAME" | "TXT"; name: string; content: string }) {
    this.note(`createRecord ${record.type} ${record.name}`);
    fakeAddDns(record);
  }

  async deleteRecord(_zoneId: string, recordId: string) {
    this.note(`deleteRecord ${recordId}`);
    const world = fakeWorld();
    world.dns = world.dns.filter((r) => r.id !== recordId);
  }
}

// ------------------------------------------------------------------- factory

export function chairSendgrid(apiKey: string): ChairSendgrid {
  return env().SERVICES_MODE === "fake" ? new FakeSendgrid(apiKey) : new LiveSendgrid(apiKey);
}

export function chairDns(token: string): ChairDns {
  return env().SERVICES_MODE === "fake" ? new FakeChairDns(token) : new LiveChairDns(token);
}

/** The test each service's key must pass before it is saved. */
export const KEY_TESTS: Record<string, (secret: string) => Promise<KeyTest>> = {
  sendgrid: (secret) => chairSendgrid(secret).test(),
  cloudflare: (secret) => chairDns(secret).test(),
};
