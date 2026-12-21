import type { FrontPageView } from "@/features/front-page/view";
import { IntroForm } from "./IntroForm";
import { AdvisorsFooter, AdvisorsHeader, advisorVars, Arrow, Disclaimer, groupKind, Names, namesText, Padlock, VistageLogo, type Host } from "./PublicParts";
import { groupWords, introNote, pagePath, STARTING_HEADLINE } from "./rules";
import type { PublicPage } from "./store";

/* eslint-disable @next/next/no-img-element */

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/**
 * The Trusted Advisors page. Design file: TrustedAdvisors.dc.html.
 *
 * The profession filter is a set of links (`?profession=`), so it works
 * with scripts switched off. A members-only page shows its notice in place
 * of the list to anyone without the private link; a members-only advisor
 * is left out for them.
 */
export function TrustedAdvisorsPage(props: {
  view: FrontPageView;
  page: PublicPage;
  /** The chairs, with where their names link. */
  hosts: Host[];
  /** The advisor sign-in on the app's own address. */
  signInHref: string;
  /** Where the advisors live and work: the chair's city, if they gave one. */
  area: string;
  /** The chair's preview: links and the form do nothing. */
  preview?: boolean;
}) {
  const { view, page, hosts } = props;
  const { doc } = page;
  const key = page.key;
  const kind = groupKind(doc);
  // Only the group's public name reaches this page, never its Vistage name or number.
  const words = groupWords(page.group, kind);
  const introOn = doc.sections.intro;
  const here = (profession?: string | null) => (props.preview ? "#advisors" : `${pagePath({ key, profession })}#advisors`);
  const midnight = view.template === "midnight";

  return (
    <div className={midnight ? "ta" : "ta ta-light"} style={advisorVars(view)}>
      <section className="ta-band">
        <div className="ta-tint" />
        <div className="ta-wrap ta-rel">
          <AdvisorsHeader view={view} page={doc} pageHref={props.preview ? "#main" : pagePath({ key })} introHref={introOn ? "#intro" : null} />
          <div className="ta-g2 ta-hero-grid">
            <div className="ta-min">
              <div className="ta-pill">{words.pill}</div>
              <h1 className="ta-h1" id="main">
                Trusted Advisors
              </h1>
              <p className="ta-headline">{doc.headline || STARTING_HEADLINE}</p>
              {doc.intro ? (
                <p className="ta-lead">{doc.intro}</p>
              ) : (
                <p className="ta-lead">
                  Every advisor here is a member of {words.memberOf} chaired by <Names hosts={hosts} word="and" />. They work with CEOs and business owners every
                  day, and they are a resource for members of our Chief Executive, Small Business and Key Executive groups.
                </p>
              )}
              <div className="ta-hero-buttons">
                <a className="ta-btn ta-btn-accent" href="#advisors">
                  Find an advisor <Arrow />
                </a>
                {introOn ? (
                  <a className="ta-btn ta-btn-outline" href="#intro">
                    Request an introduction
                  </a>
                ) : null}
              </div>
            </div>
            <div className="ta-min ta-group-card">
              {doc.brands.vistage ? <VistageLogo /> : null}
              <div className="ta-group-title">A {kind}</div>
              <div className="ta-group-by">
                Chaired by <Names hosts={hosts} word="and" />
                {doc.brands.own ? `, ${view.siteName}` : ""}.
              </div>
              <div className="ta-group-count">
                <strong>{plural(page.counts.advisors, "advisor", "advisors")}</strong> across <strong>{plural(page.counts.professions, "profession", "professions")}</strong>
              </div>
            </div>
          </div>
        </div>
      </section>

      {doc.sections.why ? (
        <section className="ta-sec ta-alt" aria-labelledby="ta-why-h">
          <div className="ta-wrap">
            <div className="ta-bar" />
            <h2 className="ta-h2" id="ta-why-h">
              What is a Vistage Trusted Advisor?
            </h2>
            <p className="ta-sub">
              A Trusted Advisor is a senior leader of a professional services firm who is a Vistage member in their own right, in a peer group built for people who
              advise CEOs and business owners.
            </p>
            <div className="ta-g3 ta-why-grid">
              <div className="ta-why">
                <div className="ta-why-bar" />
                <h3>Vetted</h3>
                <p>Every advisor on this page is a vetted member of a Vistage Trusted Advisor group.</p>
              </div>
              <div className="ta-why">
                <div className="ta-why-bar" />
                <h3>Local</h3>
                <p>{props.area ? `They live and work in ${props.area}.` : "They live and work in the area our groups serve."}</p>
              </div>
              <div className="ta-why">
                <div className="ta-why-bar" />
                <h3>Vistage members themselves</h3>
                <p>Each advisor belongs to a Vistage peer advisory group for leaders in professional services.</p>
              </div>
            </div>
            <h3 className="ta-h3-center">What Vistage membership involves</h3>
            <ol className="ta-g3 ta-steps-grid">
              <li>
                <span className="ta-step-number">1</span>
                <div className="ta-min">
                  <div className="ta-step-title">A peer advisory board</div>
                  <div className="ta-step-text">Each advisor works on their own leadership and firm with a confidential group of 12 to 18 peers.</div>
                </div>
              </li>
              <li>
                <span className="ta-step-number">2</span>
                <div className="ta-min">
                  <div className="ta-step-title">Twelve meetings a year</div>
                  <div className="ta-step-text">The group meets for 12 half-day sessions a year, led by a Vistage Chair.</div>
                </div>
              </li>
              <li>
                <span className="ta-step-number">3</span>
                <div className="ta-min">
                  <div className="ta-step-title">Expertise for business leaders</div>
                  <div className="ta-step-text">Trusted Advisors bring subject-matter expertise to CEOs, business owners and key executives.</div>
                </div>
              </li>
            </ol>
          </div>
        </section>
      ) : null}

      <section className="ta-sec" id="advisors" aria-labelledby="ta-meet-h">
        <div className="ta-wrap">
          <div className="ta-bar" />
          <h2 className="ta-h2" id="ta-meet-h">
            Meet the advisors
          </h2>
          {page.locked ? (
            <div className="ta-locked">
              <div>
                <span className="ta-locked-icon">
                  <Padlock size={22} />
                </span>
                <div className="ta-min">
                  <h3>For members</h3>
                  <p>This list is for members of our Vistage groups. If you are a member, use the private link your chair sent you.</p>
                </div>
              </div>
            </div>
          ) : (
            <>
              {doc.sections.filter && doc.professions.length > 0 ? (
                <nav className="ta-filters" aria-label="Filter by profession">
                  {[null, ...doc.professions].map((profession) => (
                    <a key={profession ?? "all"} className="ta-chip" href={here(profession)} aria-current={(page.profession ?? null) === profession ? "true" : undefined}>
                      {profession ?? "All professions"}
                    </a>
                  ))}
                </nav>
              ) : null}
              {page.cards.length === 0 ? (
                <p className="ta-empty">{page.profession ? `No advisors in ${page.profession} yet.` : "The advisors are being added. Please check back soon."}</p>
              ) : (
                <div className="ta-g3 ta-cards">
                  {page.cards.map((card) => (
                    <article className="ta-card" key={card.slug} aria-labelledby={`ta-card-${card.slug}`}>
                      <div className="ta-card-top">
                        <div className="ta-card-photo">{card.photoUrl ? <img src={card.photoUrl} alt={`Photo of ${card.name}`} /> : <div className="ta-photo-empty">Photo</div>}</div>
                        <div className="ta-card-tags">
                          {card.profession ? <span className="ta-tag">{card.profession}</span> : null}
                          {card.membersOnly ? <span className="ta-tag ta-tag-members">Members only</span> : null}
                        </div>
                      </div>
                      <h3 id={`ta-card-${card.slug}`}>{card.name}</h3>
                      {card.titleFirm ? <div className="ta-card-role">{card.titleFirm}</div> : null}
                      {card.line ? (
                        <p className="ta-helps">
                          <strong>Helps with:</strong> {card.line}
                        </p>
                      ) : null}
                      {card.referral ? (
                        <p>
                          <strong>A good referral:</strong> {card.referral}
                        </p>
                      ) : null}
                      {!card.contactShown ? (
                        <p className="ta-private">
                          <Padlock size={14} /> Contact details shared by introduction
                        </p>
                      ) : null}
                      <div className="ta-card-actions">
                        <a className="ta-btn ta-btn-plain" href={card.href || "#advisors"}>
                          View profile<span className="sr-only"> of {card.name}</span>
                        </a>
                        {card.contactShown ? (
                          <a className="ta-btn ta-btn-accent" href={card.href ? `${card.href}#contact` : "#advisors"}>
                            Contact<span className="sr-only"> {card.name}</span>
                          </a>
                        ) : null}
                        {introOn ? (
                          <a className={card.contactShown ? "ta-btn ta-btn-plain" : "ta-btn ta-btn-accent"} href="#intro">
                            Request an introduction<span className="sr-only"> to {card.name}</span>
                          </a>
                        ) : null}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {introOn ? (
        <section className="ta-band" id="intro" aria-labelledby="ta-intro-h">
          <div className="ta-tint" />
          <div className="ta-wrap ta-rel ta-intro-wrap">
            <div className="ta-g2 ta-intro-grid">
              <div className="ta-min">
                <h2 className="ta-intro-title" id="ta-intro-h">
                  Not sure who to call?
                </h2>
                <p className="ta-intro-lead">
                  Tell <Names hosts={hosts} word="or" /> what you are working on and get a personal introduction to the right advisor.
                </p>
                <ol className="ta-intro-steps">
                  <li>
                    <span className="ta-intro-number">1</span>
                    <div className="ta-min">
                      <div className="ta-intro-step-title">Say what you need</div>
                      <div className="ta-intro-step-text">A sentence or two on the decision or problem in front of you.</div>
                    </div>
                  </li>
                  <li>
                    <span className="ta-intro-number">2</span>
                    <div className="ta-min">
                      <div className="ta-intro-step-title">Get introduced</div>
                      <div className="ta-intro-step-text">Your chair connects you with the advisor who fits, by email.</div>
                    </div>
                  </li>
                  <li>
                    <span className="ta-intro-number">3</span>
                    <div className="ta-min">
                      <div className="ta-intro-step-title">Take it from there</div>
                      <div className="ta-intro-step-text">You and the advisor decide together whether to work with each other.</div>
                    </div>
                  </li>
                </ol>
              </div>
              <div className="ta-min ta-form-card">
                <IntroForm
                  note={introNote(doc.introTo, namesText(hosts, "or"), "page")}
                  choices={page.locked ? undefined : page.choices}
                  memberKey={key}
                  again={pagePath({ key })}
                  preview={props.preview}
                />
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <Disclaimer page={doc} signInHref={props.signInHref} />
      <AdvisorsFooter view={view} />
    </div>
  );
}
