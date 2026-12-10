import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/server/env";

/**
 * Encryption for keys and tokens a chair connects (SendGrid, Cloudflare, AI).
 *
 * AES-256-GCM with a fresh random nonce per value. The stored form is
 * `v1.<nonce>.<ciphertext>.<tag>`, base64url, so a later key change can add
 * a `v2` without guessing. The plain value never leaves the server and is
 * never logged; the browser only ever sees the last four characters.
 */

function key(): Buffer {
  const raw = env().SECRETS_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error("SECRETS_ENCRYPTION_KEY is not set, so keys cannot be stored.");
  }
  const bytes = Buffer.from(raw, "base64");
  if (bytes.length !== 32) {
    throw new Error("SECRETS_ENCRYPTION_KEY must be 32 bytes, base64 encoded.");
  }
  return bytes;
}

export function encryptSecret(plain: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), nonce);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", nonce.toString("base64url"), body.toString("base64url"), tag.toString("base64url")].join(".");
}

export function decryptSecret(stored: string): string {
  const [version, nonce, body, tag] = stored.split(".");
  if (version !== "v1" || !nonce || !body || !tag) {
    throw new Error("Stored secret is not in a known format.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(nonce, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
}

export function lastFour(plain: string): string {
  return plain.slice(-4);
}

/** One-way hash for things we only ever compare, never read back. */
export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Compares two strings without leaking where they differ. */
export function safeEqual(a: string, b: string): boolean {
  const left = createHash("sha256").update(a).digest();
  const right = createHash("sha256").update(b).digest();
  return timingSafeEqual(left, right);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
