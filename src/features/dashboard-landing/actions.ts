"use server";

import { headers } from "next/headers";
import { visitorAddress } from "@/features/leads/protect";
import { RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { submitInvitationRequest, type RequestFormState } from "./requests";

/** "Request an invitation" posts here. The work, and every check, is in requests.ts. */
export async function requestInvitationAction(_previous: RequestFormState, formData: FormData): Promise<RequestFormState> {
  const requestHeaders = await headers();
  return submitInvitationRequest(requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", visitorAddress(requestHeaders), formData);
}
