"use server";

import { headers } from "next/headers";
import { visitorAddress } from "@/features/leads/protect";
import type { TicketResult } from "@/server/invite-links";
import { noteSignUpFailure, requestNewLink, requestSignUpTicket, type NewLinkState } from "./requests";

/**
 * The forms on an invitation page. The work, and every check, is in
 * requests.ts; these only read the request's headers.
 */

export async function signUpTicketAction(token: string): Promise<TicketResult> {
  return requestSignUpTicket(token, visitorAddress(await headers()));
}

export async function newLinkAction(token: string, _previous: NewLinkState, formData: FormData): Promise<NewLinkState> {
  return requestNewLink(token, visitorAddress(await headers()), formData);
}

/** Clerk said no to "Set your password": its error code goes to the server log. */
export async function signUpFailedAction(token: string, code: string): Promise<void> {
  await noteSignUpFailure(token, code, visitorAddress(await headers()));
}
