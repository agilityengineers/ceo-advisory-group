import "server-only";
import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { SPEAKER_VISIT_HOURS } from "./rules";

/**
 * The speaker's code and the cookie a right code earns.
 *
 * The code is the chair's choice, so it may be short and guessable: it is
 * stored only as a salted scrypt hash, which is slow to try on purpose,
 * and five wrong tries lock the link (store.ts). A right code gives the
 * browser a signed, httpOnly cookie for that one speaker's page. It is
 * signed with a secret kept on the speaker's row, so changing the code or
 * turning access off (which replace the secret) ends every open visit.
 */

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;
const KEY_LENGTH = 32;

function derive(code: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(code.normalize("NFKC"), salt, KEY_LENGTH, SCRYPT, (error, key) => (error ? reject(error) : resolve(key)));
  });
}

/** `s1$<salt>$<hash>`, both base64url. */
export async function hashCode(code: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(code, salt);
  return ["s1", salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function codeMatches(code: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  const [version, salt, hash] = stored.split("$");
  if (version !== "s1" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await derive(code, Buffer.from(salt, "base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** A long random value: the members' key and the cookie secret. */
export function randomKey(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

/** The visitor's address, kept only as a hash tied to the site. */
export function hashAddress(siteId: string, address: string): string {
  return createHash("sha256").update(`speaker-code:${siteId}:${address}`).digest("hex");
}

export const SPEAKER_COOKIE = "cag_speaker";

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** The cookie's value for one speaker: their id, when it ends, and the signature. */
export function visitToken(speakerId: string, secret: string, now: Date = new Date()): { value: string; maxAge: number } {
  const maxAge = SPEAKER_VISIT_HOURS * 60 * 60;
  const ends = now.getTime() + maxAge * 1000;
  const payload = `${speakerId}.${ends}`;
  return { value: `${payload}.${sign(secret, payload)}`, maxAge };
}

/** True when the cookie was made for this speaker, with their current secret, and has not run out. */
export function visitTokenValid(value: string | null | undefined, speakerId: string, secret: string, now: Date = new Date()): boolean {
  if (!value || value.length > 300) return false;
  const parts = value.split(".");
  if (parts.length !== 3) return false;
  const [id, ends, signature] = parts;
  if (id !== speakerId || !/^\d{1,15}$/.test(ends) || Number(ends) <= now.getTime()) return false;
  const expected = Buffer.from(sign(secret, `${id}.${ends}`));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
