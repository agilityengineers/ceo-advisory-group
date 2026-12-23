import { ChairAboutLink, ChairNameLink } from "@/features/chair-page/ChairNameLink";
import type { ChairLink } from "@/features/chair-page/links";
import { SitePage } from "@/features/front-page/templates/SitePage";
import type { FrontPageView } from "@/features/front-page/view";
import "./area-page.css";

/* eslint-disable @next/next/no-img-element */

export type AreaPageChair = { memberId: string; name: string; title: string; city: string; bio: string; photoUrl: string | null; about: ChairLink };

/**
 * An area page: the chairs the super admin put on it, in their order,
 * each leading to their own page. It is not drawn in the design; it wears
 * the main site's own frame and colours.
 */
export function AreaPage(props: { view: FrontPageView; title: string; intro: string; chairs: AreaPageChair[] }) {
  return (
    <SitePage view={props.view} title={props.title}>
      {props.intro ? <p className="sp-text">{props.intro}</p> : null}
      <ul className="ap-list">
        {props.chairs.map((chair) => {
          const first = chair.name.split(/\s+/)[0];
          return (
            <li key={chair.memberId} className="ap-card">
              {chair.photoUrl ? (
                <ChairAboutLink about={chair.about} className="ap-photo" quiet>
                  <img src={chair.photoUrl} alt="" width={96} height={96} />
                </ChairAboutLink>
              ) : null}
              <div className="ap-body">
                <h2 className="ap-name">
                  <ChairNameLink name={chair.name} about={chair.about} />
                </h2>
                <p className="ap-line">{[chair.title, chair.city].filter(Boolean).join(" · ")}</p>
                {chair.bio ? <p className="ap-bio">{chair.bio}</p> : null}
                <p className="ap-more">
                  <ChairAboutLink about={chair.about}>
                    About {first}
                    <span className="sr-only">: {chair.name}&apos;s page</span>
                  </ChairAboutLink>
                </p>
              </div>
            </li>
          );
        })}
      </ul>
    </SitePage>
  );
}
