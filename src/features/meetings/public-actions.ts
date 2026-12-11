"use server";

import { headers } from "next/headers";
import { visitorAddress } from "@/features/leads/protect";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { submitGuestRequest, type GuestFormState } from "./requests";

/** The guest request form on a group meeting page posts here. The work, and every check, is in requests.ts. */
export async function requestSeatAction(_previous: GuestFormState, formData: FormData): Promise<GuestFormState> {
  const requestHeaders = await headers();
  return submitGuestRequest(requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", visitorAddress(requestHeaders), formData);
}
