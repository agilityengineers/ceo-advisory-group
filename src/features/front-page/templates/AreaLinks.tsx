import type { FrontPageView } from "../view";
import "./custom-sections.css";

/**
 * On the platform's own front page, above the footer: links to the area
 * pages the super admin has published. Not drawn: the owner's addition,
 * in the custom sections' own frame. Shows nothing with no page to link to.
 */
export function AreaLinks({ areas }: { areas: FrontPageView["areas"] }) {
  if (areas.length === 0) return null;
  return (
    <section className="cs cs-areas" aria-labelledby="areas-h">
      <div className="cs-wrap cs-narrow">
        <h2 id="areas-h" className="cs-areas-h">
          Groups by area
        </h2>
        <ul className="cs-areas-list">
          {areas.map((area) => (
            <li key={area.href}>
              <a href={area.href}>{area.title}</a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
