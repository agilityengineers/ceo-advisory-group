import type { ReactNode } from "react";
import { industriesText } from "@/features/industries/rules";
import { VideoCard } from "@/features/front-page/templates/VideoCard";
import type { PublicGroup } from "@/features/groups/public";
import type { FrontPageView } from "@/features/front-page/view";
import { IntroForm } from "./IntroForm";
import { AdvisorsFooter, AdvisorsHeader, advisorVars, Arrow, Disclaimer, FileIcon, groupKind, Icon, LinkIcon, Names, namesText, Padlock, VistageLogo, type Host } from "./PublicParts";
import { advisorPath, introNote, linkText, pagePath, paragraphs, type ContactField, type PageDoc } from "./rules";
import type { PublicAdvisor } from "./store";
import "@/features/front-page/templates/video.css";

/* eslint-disable @next/next/no-img-element */

const CONTACT_ICON: Record<ContactField, ReactNode> = {
  email: (
    <Icon>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </Icon>
  ),
  phone: (
    <Icon>
      <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
    </Icon>
  ),
  booking: (
    <Icon>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </Icon>
  ),
  website: <LinkIcon />,
  linkedin: <LinkIcon />,
};

const Tick = () => (
  <span className="ta-tick">
    <Icon>
      <path d="M5 12l5 5 9-10" />
    </Icon>
  </span>
);

function ContactRow(props: { field: ContactField; label: string; value: string; href: string; external?: boolean }) {
  return (
    <a className="ta-contact-row" href={props.href} {...(props.external ? { target: "_blank", rel: "noopener nofollow" } : {})}>
      <span className="ta-res-icon">{CONTACT_ICON[props.field]}</span>
      <span className="ta-min">
        <span className="ta-contact-label">{props.label}</span>
        <span className="ta-contact-value">
          {props.value}
          {props.external ? <span className="sr-only"> (opens in a new tab)</span> : null}
        </span>
      </span>
    </a>
  );
}

const telOf = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

/**
 * One advisor's profile. Design file: AdvisorProfile.dc.html.
 *
 * "Work with" shows the advisor's own contact details when they show,
 * or the fixed placeholder rows when they are private: the real details
 * never reach the page. The introduction form is always there while the
 * page has its "Request an introduction" section on.
 */
export function AdvisorProfilePage(props: {
  view: FrontPageView;
  page: PageDoc;
  advisor: PublicAdvisor;
  /** The page's group as visitors may see it. */
  group: PublicGroup | null;
  hosts: Host[];
  /** The visitor's private link key, carried on to the page's other links. */
  memberKey: string | null;
  signInHref: string;
  preview?: boolean;
}) {
  const { view, page, advisor, hosts } = props;
  const first = advisor.firstName || advisor.name;
  // Only the group's public name reaches this page, never its Vistage name or number.
  const group = props.group?.named ? props.group.name : null;
  const introOn = page.sections.intro;
  const direct = advisor.contact.kind === "shown" ? advisor.contact : null;
  const masked = advisor.contact.kind === "private" ? advisor.contact.rows : null;
  const listHref = props.preview ? "#main" : pagePath({ key: props.memberKey });
  const midnight = view.template === "midnight";
  const hasReferral = Boolean(advisor.referral.kind || advisor.referral.size || advisor.referral.situation || advisor.industries.length > 0);

  return (
    <div className={midnight ? "ta" : "ta ta-light"} style={advisorVars(view)}>
      <section className="ta-band">
        <div className="ta-tint" />
        <div className="ta-wrap ta-rel">
          <AdvisorsHeader view={view} page={page} pageHref={listHref} introHref={introOn ? "#contact" : null} />
          <div className="ta-g2 ta-profile-grid">
            <div className="ta-min">
              <a className="ta-all" href={listHref}>
                All Trusted Advisors
              </a>
              {advisor.profession ? (
                <div className="ta-profile-pill">
                  <span className="ta-pill">{advisor.profession}</span>
                </div>
              ) : null}
              <h1 className="ta-profile-h1" id="main">
                {advisor.name}
              </h1>
              {advisor.titleFirm ? <div className="ta-profile-role">{advisor.titleFirm}</div> : null}
              {advisor.line ? <p className="ta-profile-line">{advisor.line}</p> : null}
              <div className="ta-member-of">
                {page.brands.vistage ? <VistageLogo small /> : null}
                <div className="ta-member-text">
                  {group ? (
                    <>
                      Member of <strong>{group}</strong>, a {groupKind(page)} chaired by <Names hosts={hosts} word="and" />
                    </>
                  ) : (
                    <>
                      Member of our {groupKind(page)}, chaired by <Names hosts={hosts} word="and" />
                    </>
                  )}
                  {page.brands.own ? `, ${view.siteName}` : ""}.
                </div>
              </div>
              <div className="ta-profile-buttons">
                {direct ? (
                  <a className="ta-btn ta-btn-accent" href="#contact">
                    Contact {first} <Arrow />
                  </a>
                ) : null}
                {introOn ? (
                  <a className={direct ? "ta-btn ta-btn-outline" : "ta-btn ta-btn-accent"} href="#contact">
                    Request an introduction
                  </a>
                ) : null}
              </div>
            </div>
            <div className="ta-min ta-photo-col">
              <div className="ta-photo">{advisor.photoUrl ? <img src={advisor.photoUrl} alt={`Photo of ${advisor.name}`} /> : <div className="ta-photo-empty">Advisor photo</div>}</div>
            </div>
          </div>
        </div>
      </section>

      {advisor.about || advisor.services.length > 0 || hasReferral ? (
        <section className="ta-sec" aria-labelledby="ta-helps-h">
          <div className="ta-wrap ta-wrap-1040">
            <div className="ta-bar" />
            <h2 className="ta-h2" id="ta-helps-h">
              How {first} helps
            </h2>
            <div className="ta-g2 ta-help-grid">
              <div className="ta-min">
                {paragraphs(advisor.about).map((paragraph, index) => (
                  <p className="ta-para" key={index}>
                    {paragraph}
                  </p>
                ))}
                {advisor.services.length > 0 ? (
                  <>
                    <h3 className="ta-h3">Services</h3>
                    <ul className="ta-services">
                      {advisor.services.map((service, index) => (
                        <li key={index}>
                          <Tick />
                          <span>{service}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : null}
              </div>
              {hasReferral ? (
                <div className="ta-min ta-referral">
                  <h3>A good referral for {first}</h3>
                  <p>Send {first} someone who fits this description.</p>
                  <dl>
                    {advisor.industries.length > 0 ? (
                      <div>
                        <dt>Industries served</dt>
                        <dd>{industriesText(advisor.industries)}</dd>
                      </div>
                    ) : null}
                    {advisor.referral.kind ? (
                      <div>
                        <dt>Kind of company</dt>
                        <dd>{advisor.referral.kind}</dd>
                      </div>
                    ) : null}
                    {advisor.referral.size ? (
                      <div>
                        <dt>Size</dt>
                        <dd>{advisor.referral.size}</dd>
                      </div>
                    ) : null}
                    {advisor.referral.situation ? (
                      <div>
                        <dt>Situation</dt>
                        <dd>{advisor.referral.situation}</dd>
                      </div>
                    ) : null}
                  </dl>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      {advisor.video ? (
        <section className="ta-sec ta-alt" aria-labelledby="ta-video-h">
          <div className="ta-wrap ta-wrap-940">
            <div className="ta-bar" />
            <h2 className="ta-h2" id="ta-video-h">
              Hear from {first}
            </h2>
            <div className="ta-video">
              <VideoCard video={advisor.video} accentPlay />
            </div>
          </div>
        </section>
      ) : null}

      {advisor.resources.length > 0 ? (
        <section className="ta-sec" aria-labelledby="ta-res-h">
          <div className="ta-wrap ta-wrap-940">
            <div className="ta-bar" />
            <h2 className="ta-h2" id="ta-res-h">
              Articles and resources
            </h2>
            <ul className="ta-resources">
              {advisor.resources.map((resource) => (
                <li key={resource.id}>
                  <a className="ta-res" href={resource.href || "#main"} {...(resource.href ? { target: "_blank", rel: "noopener" } : {})}>
                    <span className="ta-res-icon">{resource.isLink ? <LinkIcon /> : <FileIcon />}</span>
                    <span className="ta-res-text">
                      <span className="ta-res-title">{resource.title}</span>
                      <span className="ta-res-type">
                        {resource.typeLabel}
                        {resource.href ? <span className="sr-only"> (opens in a new tab)</span> : null}
                      </span>
                    </span>
                    <span className="ta-res-go">
                      <Arrow />
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {advisor.quote.text ? (
        <section className="ta-quote ta-alt" aria-label="A word from a member">
          <div className="ta-wrap ta-wrap-860">
            <p>{advisor.quote.text}</p>
            {advisor.quote.by ? <div>{advisor.quote.by}</div> : null}
          </div>
        </section>
      ) : null}

      <section className="ta-band" id="contact" aria-labelledby="ta-work-h">
        <div className="ta-tint" />
        <div className="ta-wrap ta-rel ta-intro-wrap">
          <h2 className="ta-work-title" id="ta-work-h">
            Work with {first}
          </h2>
          <div className="ta-work">
            {direct ? (
              <div className="ta-form-card">
                <h3 className="ta-form-title">Contact {first} directly</h3>
                <p className="ta-work-note">Mention that you found them through {page.brands.own ? view.siteName : "this page"}.</p>
                {direct.email ? <ContactRow field="email" label="Email" value={direct.email} href={`mailto:${direct.email}`} /> : null}
                {direct.phone ? <ContactRow field="phone" label="Phone" value={direct.phone} href={telOf(direct.phone)} /> : null}
                {direct.website ? <ContactRow field="website" label="Website" value={linkText(direct.website)} href={direct.website} external /> : null}
                {direct.linkedin ? <ContactRow field="linkedin" label="LinkedIn" value={linkText(direct.linkedin)} href={direct.linkedin} external /> : null}
                {direct.booking ? (
                  <a className="ta-btn ta-btn-accent ta-book" href={direct.booking} target="_blank" rel="noopener nofollow">
                    Book a call with {first} <Arrow />
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
              </div>
            ) : null}
            {masked ? (
              <div className="ta-form-card">
                <h3 className="ta-form-title">{first}&apos;s contact details</h3>
                <p className="ta-work-note">This advisor&apos;s contact details are private. Ask for an introduction.</p>
                {masked.map((row) => (
                  <div className="ta-contact-row" key={row.field}>
                    <span className="ta-res-icon">{CONTACT_ICON[row.field]}</span>
                    <span className="ta-min">
                      <span className="ta-contact-label">{row.label}</span>
                      <span className="ta-contact-value ta-masked" aria-label="Hidden">
                        {row.masked}
                      </span>
                    </span>
                    <span className="ta-lock">
                      <Padlock />
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            {introOn ? (
              <div className="ta-form-card" id="intro">
                <IntroForm
                  note={introNote(page.introTo, namesText(hosts, "or"), "profile")}
                  advisor={advisor.slug}
                  memberKey={props.memberKey}
                  again={props.preview ? "#contact" : advisorPath(advisor.slug, props.memberKey)}
                  preview={props.preview}
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <Disclaimer page={page} signInHref={props.signInHref} />
      <AdvisorsFooter view={view} />
    </div>
  );
}
