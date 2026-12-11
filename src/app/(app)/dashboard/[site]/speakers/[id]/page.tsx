import { notFound } from "next/navigation";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadChairs } from "@/features/settings/queries";
import { SpeakerEditor } from "@/features/speakers/SpeakerEditor";
import { SpeakersScreen } from "@/features/speakers/SpeakersScreen";
import { inputFromDoc } from "@/features/speakers/rules";
import { listSpeakers, loadShowPast, loadSpeaker, meetingChoices, takenSpeakerNames } from "@/features/speakers/store";
import { requireSiteAccess } from "@/server/auth/guards";
import { primaryAddress } from "@/server/tenancy/sites";

export const metadata = { title: "Speakers" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Dashboard, Speakers, with one speaker open for editing. Design file: SpeakerSetup.dc.html. */
export default async function EditSpeakerPage(props: { params: Promise<{ site: string; id: string }> }) {
  const { site: slug, id } = await props.params;
  const context = await requireSiteAccess(slug, "speakers.edit");
  if (!UUID.test(id)) notFound();
  const { site } = context;
  const setup = await loadSpeaker(site, id);
  if (!setup) notFound();
  const [speakers, showPast, address, origin, meetings, chairs, taken] = await Promise.all([
    listSpeakers(site),
    loadShowPast(site.id),
    primaryAddress(site),
    publicOrigin(site),
    // Events are offered only while Events is switched on for the site.
    meetingChoices(site.id).then((choices) => choices.filter((choice) => choice.kind === "meeting" || context.features.isOn("events"))),
    loadChairs(site.id),
    takenSpeakerNames(site.id, id),
  ]);
  const resourceTypes = Object.fromEntries(setup.draft.resources.map((resource) => [resource.id, resource.type]));
  // What the speaker sent changes the draft when approved, so the editor starts again from what is stored.
  const version = `${setup.id}:${setup.submission ? setup.submission.parts.join(",") + (setup.submission.sentAt ?? "") : "none"}`;
  return (
    <SpeakersScreen slug={site.slug} address={address} listUrl={`${origin}/speakers`} speakers={speakers} showPast={showPast} editingId={setup.id}>
      <SpeakerEditor
        key={version}
        slug={site.slug}
        address={address}
        siteOrigin={origin}
        setup={setup}
        start={inputFromDoc(setup.draft, setup.videoLink)}
        resourceTypes={resourceTypes}
        meetings={meetings}
        chairs={chairs.flatMap((chair) => (chair.role === "chair" || chair.role === "co_chair" ? [{ memberId: chair.memberId, name: chair.name }] : []))}
        takenSlugs={taken}
        preworkOn={context.features.isOn("speaker_prework")}
        timeZone={site.timeZone}
      />
    </SpeakersScreen>
  );
}
