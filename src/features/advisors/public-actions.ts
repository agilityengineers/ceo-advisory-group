"use server";

import { headers } from "next/headers";
import { visitorAddress } from "@/features/leads/protect";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { submitIntroduction, type IntroFormState } from "./requests";

/**
 * "Request an introduction" on the Trusted Advisors page and on each
 * profile. The work, and every check, is in requests.ts; this only reads
 * the request. Its answer says only whether the request was taken: it
 * never carries anything about the advisor.
 */
export async function introAction(_previous: IntroFormState, formData: FormData): Promise<IntroFormState> {
  const requestHeaders = await headers();
  const { state } = await submitIntroduction(requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", visitorAddress(requestHeaders), formData);
  return state;
}
