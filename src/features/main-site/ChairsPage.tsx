import { ChairNameLink } from "@/features/chair-page/ChairNameLink";
import { SitePage } from "@/features/front-page/templates/SitePage";
import { BOOK } from "@/features/front-page/templates/wording";
import type { FrontPageView } from "@/features/front-page/view";
import type { ListedSite } from "@/server/main-site";
import "./chairs.css";

/* eslint-disable @next/next/no-img-element */

export const CHAIRS_PAGE = {
  title: "Meet the chairs",
  intro:
    "Each CEO Advisory Group is led by a Vistage Chair. Choose a chair to see their groups and their own site, or book a CEO interview and we will introduce you to the chair who fits.",
  none: "No chairs are listed here yet. Book a CEO interview and we will introduce you to a chair.",
} as const;

/** "Ann Lee" or "Ann Lee and Ben Ray", for the words on a link. */
const together = (site: ListedSite) => site.chairs.map((chair) => chair.name).join(" and ");

/** The letters shown in place of a photo: "AL" for Ann Lee. */
function initials(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  return [words[0], words.length > 1 ? words[words.length - 1] : ""].map((word) => word.charAt(0).toUpperCase()).join("");
}

/**
 * "Meet the chairs", on the platform's own site: one step down from a
 * front page that names nobody. Each card is one chair site, with the
 * chair or the two chairs it shows, and a link to the site itself. It is
 * not drawn in the design; it wears the site's own frame and colours.
 */
export function ChairsPage(props: { view: FrontPageView; sites: ListedSite[] }) {
  const { view, sites } = props;
  return (
    <SitePage view={view} title={CHAIRS_PAGE.title}>
      <p className="sp-text">{sites.length > 0 ? CHAIRS_PAGE.intro : CHAIRS_PAGE.none}</p>
      {sites.length > 0 ? (
        <ul className="mc-list">
          {sites.map((site) => (
            <li key={site.siteId} className="mc-card">
              <div className="mc-people">
                {site.chairs.map((chair) => (
                  <div key={chair.name} className="mc-person">
                    {chair.photoUrl ? (
                      <img className="mc-photo" src={chair.photoUrl} alt="" />
                    ) : (
                      <span className="mc-photo mc-initials" aria-hidden="true">
                        {initials(chair.name)}
                      </span>
                    )}
                    <div className="mc-who">
                      <h2 className="mc-name">
                        <ChairNameLink name={chair.name} about={chair.about} />
                      </h2>
                      <p className="mc-line">{[chair.title, chair.city].filter(Boolean).join(" · ")}</p>
                    </div>
                  </div>
                ))}
              </div>
              <a className="mc-visit" href={`${site.origin}/`}>
                Visit the site<span className="sr-only"> of {together(site)}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="mc-book">
        <a className="mc-button" href={view.links.interview}>
          {BOOK}
        </a>
      </p>
    </SitePage>
  );
}
