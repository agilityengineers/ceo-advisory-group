import { publicOrigin } from "@/features/front-page/metadata";
import { SpeakersScreen } from "@/features/speakers/SpeakersScreen";
import { listSpeakers, loadShowPast } from "@/features/speakers/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Speakers" };

/** Dashboard, Speakers: the site's speakers. Design file: SpeakerSetup.dc.html. */
export default async function SpeakersPage(props: { params: Promise<{ site: string }> }) {
  const { site: slug } = await props.params;
  const { site } = await requireSiteAccess(slug, "speakers.edit");
  const [speakers, showPast, address, origin] = await Promise.all([listSpeakers(site), loadShowPast(site.id), primaryAddress(site), publicOrigin(site)]);
  return <SpeakersScreen slug={site.slug} address={address} listUrl={`${origin}/speakers`} speakers={speakers} showPast={showPast} editingId={null} />;
}
