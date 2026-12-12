import Link from "next/link";
import { LinkGone, OutreachPage } from "@/features/admin/outreach/PublicPages";
import { JoinForm } from "@/features/admin/outreach/PublicForms";
import { joinLinkState, JOIN_USED, LINK_GONE } from "@/features/admin/outreach/requests";
import { env } from "@/server/env";

export const metadata = { title: "Make your site", referrer: "no-referrer" };

/** The [Join link] in an invitation: a chair makes their own site. */
export default async function JoinPage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const state = await joinLinkState(token);
  if (state === "gone") return <LinkGone message={LINK_GONE} />;
  if (state === "used") {
    return (
      <OutreachPage title="Your site is already made" lead={JOIN_USED}>
        <div className="auth-foot">
          <Link href="/sign-in">Sign in</Link>
        </div>
      </OutreachPage>
    );
  }
  return (
    <OutreachPage
      title="Thank you for trying it"
      lead="Tell us your name, and choose a name and an address for your site. Then you set your password and sign in."
    >
      <JoinForm token={token} rootDomain={env().PLATFORM_ROOT_DOMAIN} />
    </OutreachPage>
  );
}
