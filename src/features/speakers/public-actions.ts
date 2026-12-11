"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { visitorAddress } from "@/features/leads/protect";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { SPEAKER_COOKIE } from "./access";
import { speakerEditPath } from "./rules";
import { submitSpeakerRequest, type SpeakerFormState } from "./requests";
import { enterSpeakerCode, saveSelf, uploadSelfFile, type CodeState, type SelfResource, type SelfState } from "./self";

/**
 * What a speaker page and a speaker's own page post. The work, and every
 * check, is in requests.ts and self.ts; these only read the request.
 */

const SLUG = /^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$/;

async function where() {
  const requestHeaders = await headers();
  return { host: requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", address: visitorAddress(requestHeaders) };
}

/** The guest seat or CEO interview form at the bottom of a speaker page. */
export async function speakerRequestAction(_previous: SpeakerFormState, formData: FormData): Promise<SpeakerFormState> {
  const { host, address } = await where();
  const { state, handOff } = await submitSpeakerRequest(host, address, formData);
  // After the meeting a visitor with somewhere to book goes straight on to it.
  if (handOff) redirect(handOff);
  return state;
}

/** The code entry. A right code earns a cookie for this one speaker's page, then the page opens. */
export async function enterCodeAction(_previous: CodeState, formData: FormData): Promise<CodeState> {
  const slug = String(formData.get("speaker") ?? "");
  const code = String(formData.get("code") ?? "");
  if (!SLUG.test(slug)) return { status: "error", message: "This link is not open right now. Ask your chair to send it again." };
  const { host, address } = await where();
  const { state, cookie } = await enterSpeakerCode(host, address, slug, code);
  if (!cookie) return state;
  (await cookies()).set(SPEAKER_COOKIE, cookie.value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: speakerEditPath(slug),
    maxAge: cookie.maxAge,
  });
  redirect(speakerEditPath(slug));
}

async function visitCookie(): Promise<string | undefined> {
  return (await cookies()).get(SPEAKER_COOKIE)?.value;
}

/** "Save for later" (send false) and "Send to <chair>" (send true). */
export async function saveSelfAction(slug: string, values: unknown, send: boolean): Promise<SelfState> {
  if (!SLUG.test(slug)) return { ok: false, message: "This link is not open right now." };
  const { host } = await where();
  return saveSelf(host, slug, await visitCookie(), values, send === true);
}

export async function uploadSelfFileAction(slug: string, formData: FormData): Promise<{ ok: true; resource: SelfResource } | { ok: false; message: string }> {
  if (!SLUG.test(slug)) return { ok: false, message: "This link is not open right now." };
  const { host } = await where();
  const file = formData.get("file");
  return uploadSelfFile(host, slug, await visitCookie(), file instanceof File ? file : null);
}
