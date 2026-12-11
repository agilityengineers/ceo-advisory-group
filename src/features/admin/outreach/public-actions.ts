"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { visitorAddress } from "@/features/leads/protect";
import { submitFeedback, submitJoin, unsubscribeByLink, LINK_GONE, type FeedbackState, type JoinState } from "./requests";

/**
 * The forms behind the links in an outreach message. The work, and
 * every check, is in requests.ts; these only read the request's headers.
 */

export async function joinAction(token: string, _previous: JoinState, formData: FormData): Promise<JoinState> {
  const { state, handOff } = await submitJoin(token, visitorAddress(await headers()), formData);
  // On to set their password.
  if (handOff) redirect(handOff);
  return state;
}

export async function feedbackAction(token: string, _previous: FeedbackState, formData: FormData): Promise<FeedbackState> {
  return submitFeedback(token, visitorAddress(await headers()), formData);
}

export type UnsubscribeState = { status: "idle" | "done" | "error"; message?: string };

export async function unsubscribeAction(_previous: UnsubscribeState, formData: FormData): Promise<UnsubscribeState> {
  const token = formData.get("token");
  try {
    return typeof token === "string" && (await unsubscribeByLink(token)) ? { status: "done" } : { status: "error", message: LINK_GONE };
  } catch (error) {
    console.error("An unsubscribe failed:", error instanceof Error ? error.message : "unknown error");
    return { status: "error", message: "Something went wrong. Please try again." };
  }
}
