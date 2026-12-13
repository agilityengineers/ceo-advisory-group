import { telHref } from "../chairs";
import { resolveLegalText } from "../legal-defaults";
import type { FrontPageSettings } from "../settings";
import type { FrontPageView } from "../view";
import { Paragraphs, SitePage, StructuredText } from "./SitePage";
import { BOOK } from "./wording";

export const LEGAL_PAGES = {
  contact: "Contact Us",
  terms: "Terms of Service",
  privacy: "Privacy Policy",
} as const;
export type LegalPageKey = keyof typeof LEGAL_PAGES;

export function isLegalPage(value: string): value is LegalPageKey {
  return value === "contact" || value === "terms" || value === "privacy";
}

/** Contact Us, Terms of Service or Privacy Policy, with the text the chair wrote. */
export function LegalPage(props: { view: FrontPageView; settings: FrontPageSettings; page: LegalPageKey }) {
  const { view, settings, page } = props;
  const text = resolveLegalText(page, settings.legal[page]);
  const address = settings.footer.address.trim();
  const primaryChair = view.chairs[0];
  return (
    <SitePage view={view} title={LEGAL_PAGES[page]}>
      {text ? (
        page === "contact" ? (
          <Paragraphs text={text} />
        ) : (
          <StructuredText text={text} />
        )
      ) : page === "contact" ? null : (
        <p className="sp-text">This page has not been written yet.</p>
      )}
      {page === "privacy" || page === "terms" ? (
        <aside className="sp-contact-box" aria-label="Contact information">
          <h2>Questions or requests</h2>
          <p className="sp-text">
            For questions about {page === "privacy" ? "this Privacy Policy or to request access to or deletion of your personal data" : "these Terms of Service"}, please visit our{" "}
            <a href={view.links.contact}>Contact Us</a> page
            {primaryChair?.email ? (
              <>
                {" "}
                or email <a href={`mailto:${primaryChair.email}`}>{primaryChair.email}</a>
              </>
            ) : null}
            .
          </p>
        </aside>
      ) : null}
      {page === "contact" ? (
        <>
          {view.chairs.map((chair) => {
            const tel = telHref(chair.phone);
            return (
              <section key={chair.name}>
                <h2>
                  {chair.name}
                  {chair.title ? `, ${chair.title}` : ""}
                </h2>
                <ul className="sp-list">
                  {chair.phone ? <li>Phone: {tel ? <a href={tel}>{chair.phone}</a> : chair.phone}</li> : null}
                  {chair.email ? (
                    <li>
                      Email: <a href={`mailto:${chair.email}`}>{chair.email}</a>
                    </li>
                  ) : null}
                </ul>
              </section>
            );
          })}
          {address ? (
            <section>
              <h2>Address</h2>
              <p className="sp-text">{address}</p>
            </section>
          ) : null}
        </>
      ) : null}
    </SitePage>
  );
}

/**
 * Where "Book a CEO Interview" leads on a site with Guests & leads
 * switched off, where the interview form has no board to put anyone on.
 * A visitor with a booking link to go to never sees this page; they are
 * sent straight there. Without one, the page gives the number to call.
 */
export function InterviewPage(props: { view: FrontPageView; previewOf?: string | null }) {
  const { view } = props;
  const callable = view.chairs.filter((chair) => chair.phone);
  return (
    <SitePage view={view} title={BOOK}>
      {props.previewOf ? (
        <p className="sp-text">
          On your site, this button sends visitors straight to your booking link: <a href={props.previewOf}>{props.previewOf}</a>
        </p>
      ) : callable.length > 0 ? (
        <>
          <p className="sp-text">To book a CEO interview, call:</p>
          <ul className="sp-list">
            {callable.map((chair) => {
              const tel = telHref(chair.phone);
              return (
                <li key={chair.name}>
                  {chair.name}
                  {chair.title ? `, ${chair.title}` : ""}
                  <br />
                  {tel ? (
                    <a className="sp-call" href={tel}>
                      {chair.phone}
                    </a>
                  ) : (
                    <span className="sp-call">{chair.phone}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="sp-text">Booking is not open yet. Please check back soon.</p>
      )}
    </SitePage>
  );
}

export { bookingLink } from "../view";
