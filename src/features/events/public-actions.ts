"use server";

import { headers } from "next/headers";
import { visitorAddress } from "@/features/leads/protect";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { submitSignup, type SignupFormState } from "./requests";

/** The sign-up form on an event page posts here. The work, and every check, is in requests.ts. */
export async function signUpAction(_previous: SignupFormState, formData: FormData): Promise<SignupFormState> {
  const requestHeaders = await headers();
  return submitSignup(requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", visitorAddress(requestHeaders), formData);
}
