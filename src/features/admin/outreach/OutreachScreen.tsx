import { SendIcon } from "@/features/add-ons/icons";
import { PageHeader } from "@/ui/DashboardShell";
import { AddOnsAdmin } from "./AddOnsAdmin";
import { STAGE_LABEL, STAGE_NOTE, STAGE_ORDER, type OutreachStage } from "./rules";
import type { AddOnRowView, AnswerView, ChairRowView } from "./types";
import { Workspace } from "./Workspace";
import "./outreach.css";

/** Super admin, Chair outreach. Design file: ChairOutreach.dc.html. */
export function OutreachScreen(props: {
  counts: Record<OutreachStage, number>;
  chairs: ChairRowView[];
  answers: AnswerView[];
  questions: string[];
  addOns: AddOnRowView[];
  ownAddOnsPage: string | null;
  signature: string;
}) {
  return (
    <>
      <PageHeader
        kicker="Super admin"
        title="Chair outreach"
        action={
          <a href="#message" className="btn btn-primary co-invite">
            <SendIcon /> Invite chairs
          </a>
        }
      />
      <p className="co-lead">
        Tell other Vistage chairs about this platform, invite them to try it and ask for their feedback. Only you see this screen. Chairs and co-chairs do not have this link in their dashboard.
      </p>

      <section aria-labelledby="st-h" className="co-stages-section">
        <h2 id="st-h" className="h2">
          Where each chair stands
        </h2>
        <div className="co-stages">
          {STAGE_ORDER.map((stage, index) => (
            <div key={stage} className="co-stage" data-stage={stage}>
              <div className="co-stage-head">
                <span className="co-stage-number" aria-hidden="true">
                  {index + 1}
                </span>
                <h3 className="co-stage-name">{STAGE_LABEL[stage]}</h3>
              </div>
              <div className="co-stage-count">{props.counts[stage]}</div>
              <p className="co-stage-note">{STAGE_NOTE[stage]}</p>
            </div>
          ))}
        </div>
      </section>

      <Workspace
        chairs={props.chairs}
        addOns={props.addOns.map((addOn) => ({ id: addOn.id, seedKey: addOn.seedKey, name: addOn.name, description: addOn.description, link: addOn.link }))}
        questions={props.questions}
        answers={props.answers}
        signature={props.signature}
      />

      <AddOnsAdmin addOns={props.addOns} ownAddOnsPage={props.ownAddOnsPage}>
        <div className="co-proposed">
          <div className="co-proposed-head">
            <h3>How The Authority Desk connects</h3>
            <span className="pill co-pill-blue">Proposed</span>
          </div>
          <p>
            This platform gives a chair the site, the group meeting pages and the local landing pages. The Authority Desk supplies the published articles that back up their expertise.
          </p>
          <ul>
            <li>Show a chair&apos;s Authority Desk articles in the Articles section of their front page.</li>
            <li>Link to those articles from their industry landing pages.</li>
            <li>Let a chair ask for The Authority Desk from inside their dashboard.</li>
          </ul>
        </div>
      </AddOnsAdmin>
    </>
  );
}
