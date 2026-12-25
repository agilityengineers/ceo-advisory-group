import Link from "next/link";
import type { ReactNode } from "react";
import { AuthFrame, type AuthPanel } from "@/features/auth/AuthFrame";
import { PLATFORM } from "@/features/platform/identity";
import "./public.css";

/**
 * The frame of the pages a chair reaches from an outreach message: the
 * platform's name and what it offers, and the form. Nothing on them is
 * about any other chair.
 */
export const OUTREACH_PANEL: AuthPanel = {
  brandName: PLATFORM.name,
  heading: "A website platform built for chairs",
  lead: "Be seen as the market leader and industry expert where you work.",
  points: [
    "Your own site on your own domain.",
    "A page for each upcoming meeting, where a guest can ask for a seat.",
    "Pages for your events, and landing pages for the industries you want to reach.",
  ],
};

export function OutreachPage(props: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <AuthFrame panel={OUTREACH_PANEL}>
      <h2>{props.title}</h2>
      {props.lead ? <p className="auth-sub">{props.lead}</p> : null}
      {props.children}
    </AuthFrame>
  );
}

/** A link that no longer works, or was never one. */
export function LinkGone({ message }: { message: string }) {
  return (
    <OutreachPage title="This link does not work">
      <p className="auth-sub">{message}</p>
      <div className="auth-foot">
        Already have a site? <Link href="/sign-in">Sign in</Link>
      </div>
    </OutreachPage>
  );
}
