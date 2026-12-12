import { findLink } from "@/features/admin/outreach/store";
import { LinkGone, OutreachPage } from "@/features/admin/outreach/PublicPages";
import { UnsubscribeForm } from "@/features/admin/outreach/PublicForms";
import { LINK_GONE } from "@/features/admin/outreach/requests";

export const metadata = { title: "Unsubscribe", referrer: "no-referrer" };

/**
 * The unsubscribe link at the end of every outreach message. Opening it
 * changes nothing: the button does, so a mail scanner that follows links
 * unsubscribes nobody.
 */
export default async function UnsubscribePage(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const found = await findLink("unsubscribe", token);
  if (!found) return <LinkGone message={LINK_GONE} />;
  if (found.chair.unsubscribedAt) {
    return <OutreachPage title="You are unsubscribed" lead="You will get no more emails about this platform." />;
  }
  return (
    <OutreachPage title="Unsubscribe" lead="Stop getting emails about this platform. You can still use any site you have made.">
      <UnsubscribeForm token={token} />
    </OutreachPage>
  );
}
