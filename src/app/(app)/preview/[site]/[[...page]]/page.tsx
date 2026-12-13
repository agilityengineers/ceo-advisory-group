import Link from "next/link";
import { notFound } from "next/navigation";
import { FrontPage } from "@/features/front-page/templates/FrontPage";
import { bookingLink, InterviewPage, isLegalPage, LegalPage } from "@/features/front-page/templates/pages";
import { originMaker, publicOrigin } from "@/features/front-page/metadata";
import { loadFrontPageView, previewLinks } from "@/features/front-page/view";
import { InterviewFormPage } from "@/features/interview/InterviewFormPage";
import { ChairsPage } from "@/features/main-site/ChairsPage";
import "@/features/front-page/preview.css";
import { requireSiteAccess } from "@/server/auth/guards";
import { loadChairDirectory } from "@/server/main-site";
import { isMainSite } from "@/server/tenancy/sites";

export const metadata = { title: "Preview of your front page" };

/**
 * The draft front page, for the people who may edit it. It lives on the
 * app's own address behind sign-in: a visitor on the site's address only
 * ever gets the published copy.
 */
export default async function PreviewPage(props: { params: Promise<{ site: string; page?: string[] }> }) {
  const { site: slug, page = [] } = await props.params;
  const context = await requireSiteAccess(slug, "front_page.edit");
  if (page.length > 1) notFound();
  const name = page[0] ?? "";
  // "Meet the chairs" belongs to the platform's own site only.
  const chairsPage = name === "chairs" && isMainSite(context.site);
  if (name && name !== "interview" && !isLegalPage(name) && !chairsPage) notFound();

  // A chair page is live as soon as it is saved, so the preview links to the real one.
  const links = previewLinks(context.site.slug, await publicOrigin(context.site));
  const { view, settings } = await loadFrontPageView(context.site, "draft", links, { articles: name === "" });
  // The chairs listed are live: they change when a chair or a switch does, not on Publish.
  const listed = chairsPage ? await loadChairDirectory(await originMaker()) : [];

  return (
    <>
      <div className="preview-bar" role="region" aria-label="Preview">
        <span>
          <strong>Preview of your draft.</strong> Visitors see this only after you publish.
        </span>
        <Link href={`/dashboard/${context.site.slug}/front-page`}>Back to Front page settings</Link>
      </div>
      {name === "" ? (
        <FrontPage view={view} />
      ) : name === "interview" ? (
        // With Guests & leads on, visitors get the form; without it, the booking link or the number to call.
        context.features.isOn("leads") ? (
          <InterviewFormPage view={view} from="front" preview previewBooking={bookingLink(view)} />
        ) : (
          <InterviewPage view={view} previewOf={bookingLink(view)} />
        )
      ) : isLegalPage(name) ? (
        <LegalPage view={view} settings={settings} page={name} />
      ) : chairsPage ? (
        <ChairsPage view={view} sites={listed} />
      ) : null}
    </>
  );
}
