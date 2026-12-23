"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { visitorAddress } from "@/features/leads/protect";
import { PATH_HEADER, RESOLVED_HOST_HEADER } from "@/server/tenancy/host";
import { submitInterviewRequest, type InterviewFormState } from "./requests";

/** The CEO interview form posts here. The work, and every check, is in requests.ts. */
export async function requestInterviewAction(_previous: InterviewFormState, formData: FormData): Promise<InterviewFormState> {
  const requestHeaders = await headers();
  const { state, handOff } = await submitInterviewRequest(requestHeaders.get(RESOLVED_HOST_HEADER) ?? "", visitorAddress(requestHeaders), formData, requestHeaders.get(PATH_HEADER) ?? "");
  // A visitor with somewhere to book goes straight on to it.
  if (handOff) redirect(handOff);
  return state;
}
