import { SitePage } from "@/features/front-page/templates/SitePage";
import type { FrontPageView } from "@/features/front-page/view";
import { InterviewForm } from "./InterviewForm";
import { INTERVIEW, INTERVIEW_MAIN } from "./rules";
import "./interview.css";

/**
 * The CEO interview page: an information exchange that ends in a
 * 15-minute call. It is not drawn in the design; it wears the site's own
 * frame and colours, with the form on a plain card.
 */
export function InterviewFormPage(props: {
  view: FrontPageView;
  /** Where the visitor came from, as the link that brought them said. */
  from: string;
  /** The private preview: the form shows but does not send. */
  preview?: boolean;
  /** In the preview: where visitors go once the form is sent, if the chair has a booking link. */
  previewBooking?: string | null;
  /** Who else is given the request, said beside the consent box: on a free chair's page, the platform's own team. */
  alsoGoesTo?: string;
}) {
  const { view } = props;
  const names = view.chairs.map((chair) => chair.name);
  // On the platform's own site nobody is the visitor's chair, so nobody's calendar comes next.
  const steps = view.main ? INTERVIEW_MAIN.steps : INTERVIEW.steps;
  return (
    <SitePage view={view} title={INTERVIEW.heading}>
      <p className="sp-text">{INTERVIEW.intro}</p>
      <ol className="iv-steps">
        {steps.map((step, index) => (
          <li key={step}>
            <span className="iv-step-number" aria-hidden="true">
              {index + 1}
            </span>
            <span>{step}</span>
          </li>
        ))}
      </ol>
      {props.preview && view.main ? (
        <p className="sp-text iv-preview">
          On the main site, a visitor who sends this form is told {view.siteName} will be in touch. Their request, with their city and state, lands on the main site&apos;s
          Guests &amp; leads board for you to follow up.
        </p>
      ) : props.preview ? (
        <p className="sp-text iv-preview">
          {props.previewBooking ? (
            <>
              On your site, a visitor who sends this form goes on to your booking link: <a href={props.previewBooking}>{props.previewBooking}</a>
            </>
          ) : (
            "You have no booking link yet, so a visitor who sends this form is told you will be in touch. Add one under Profile & integrations."
          )}
        </p>
      ) : null}
      <InterviewForm
        from={props.from}
        inTouch={names.join(" or ") || view.siteName}
        button={view.main ? INTERVIEW_MAIN.button : INTERVIEW.button}
        sent={view.main ? `${view.siteName} ${INTERVIEW_MAIN.sent}` : undefined}
        askPlace={view.main}
        alsoGoesTo={props.alsoGoesTo}
        preview={props.preview}
      />
    </SitePage>
  );
}
