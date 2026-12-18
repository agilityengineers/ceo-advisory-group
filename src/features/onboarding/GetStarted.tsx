import Link from "next/link";
import { MODE_INFO } from "@/features/chair-page/rules";
import { TEMPLATE_LABEL } from "@/features/front-page/settings";
import { meetingPath } from "@/features/meetings/rules";
import { formatClock, formatDay, timeZoneLabel, timeZoneOptions } from "@/features/time/zones";
import { PageHeader } from "@/ui/DashboardShell";
import { AboutStep } from "./AboutStep";
import { setAsideAction } from "./actions";
import { GroupsStep } from "./GroupsStep";
import { LogisticsStep } from "./LogisticsStep";
import { ReviewStep, type StepSummary } from "./ReviewStep";
import { listOf, nextStep, previousStep, progress, scheduleSentence, STEP_INFO, stepNeeds, venueLine, type StepKey } from "./rules";
import type { OnboardingView, PublishPlan } from "./store";
import { WebsiteStep } from "./WebsiteStep";
import "./get-started.css";

/**
 * Get started: a chair's first set-up, one step at a time. There is no
 * drawing for this screen: it is built from the dashboard's shared parts,
 * with the step list of "Getting set up" on Profile & integrations.
 */

/** The screens a chair goes on to, each shown only when they may use it. */
export type NextScreens = {
  frontPage: boolean;
  chairPage: boolean;
  meetings: boolean;
  team: boolean;
  landingPages: boolean;
  leads: boolean;
};

const stepHref = (slug: string, step: StepKey) => `/dashboard/${slug}/get-started?step=${step}`;

function summariesFor(slug: string, view: OnboardingView): StepSummary[] {
  const fact = (label: string, value: string) => (value ? [{ label, value }] : []);
  const { profile, usual } = view;
  const times = usual.startTime && usual.endTime ? `${formatClock(usual.startTime)} to ${formatClock(usual.endTime)}` : usual.startTime ? `From ${formatClock(usual.startTime)}` : "";
  const facts: Record<Exclude<StepKey, "review">, StepSummary["facts"]> = {
    about: [
      // The name as saved: one offered from the chair's account is not theirs here until they save the step.
      ...fact("Name", [view.facts.firstName, view.facts.lastName].filter(Boolean).join(" ")),
      ...fact("Title", profile.title),
      ...fact("Company or practice name", profile.company),
      ...fact("Phone", profile.phone),
      ...fact("Email people can reach you at", profile.publicEmail),
      ...fact("City and state", profile.cityState),
      ...fact("LinkedIn link", profile.linkedinUrl),
      ...fact("Booking link", profile.bookingUrl),
      ...fact("Photo", profile.photoUrl ? "Added" : ""),
      ...fact("Short bio", profile.shortBio),
    ],
    groups: view.groups.map((group, index) => ({ label: `Group ${index + 1}`, value: [group.name, group.type].filter(Boolean).join(", ") })),
    logistics: [
      { label: "Time zone", value: timeZoneLabel(view.timeZone) },
      ...fact("Usual meeting", [scheduleSentence(usual), times].filter(Boolean).join(", ")),
      ...fact("Usual venue", venueLine(usual)),
      ...view.meetingRows.flatMap((row) => {
        const date = row.date || row.elsewhere?.date || "";
        return date ? [{ label: row.group ? `Next meeting, ${row.group}` : "Next meeting", value: formatDay(date) }] : [];
      }),
    ],
    website: [
      { label: "Front page design", value: TEMPLATE_LABEL[view.website.template] },
      ...fact("Business name line", view.website.businessLine),
      ...fact("Address", view.website.address),
      ...(view.website.chairPage?.saved ? [{ label: "Chair page", value: MODE_INFO[view.website.chairPage.mode].title }] : []),
    ],
  };
  const empty: Record<Exclude<StepKey, "review">, string> = {
    about: "Nothing added yet.",
    groups: "No groups added yet.",
    logistics: "Nothing added yet.",
    website: "Nothing chosen yet.",
  };
  return view.steps.flatMap((step) => {
    if (step === "review") return [];
    const done = view.completedSteps.includes(step);
    // Only what finishing cannot do without is called "needed": the chair's name.
    const needs = step === "about" ? listOf(stepNeeds(step, view.facts)) : "";
    return [{ step, title: STEP_INFO[step].title, href: stepHref(slug, step), done, needs, facts: facts[step], empty: empty[step] }];
  });
}

function publishLinesFor(view: OnboardingView, plan: PublishPlan): string[] {
  const lines: string[] = [];
  lines.push(
    plan.frontPage
      ? `Your front page changes go live at ${view.address}, in the ${TEMPLATE_LABEL[view.website.template]} design.`
      : `Your front page is already live at ${view.address}. Nothing there changes.`,
  );
  for (const meeting of plan.meetings) {
    lines.push(
      meeting.problem
        ? `Your ${meeting.type} meeting page for ${meeting.day || "a date not chosen yet"} stays a draft. ${meeting.problem}`
        : `Your ${meeting.type} meeting page for ${meeting.day} goes live, with the form guests use to ask for a seat.`,
    );
  }
  if (plan.meetings.length === 0) lines.push("No meeting page is waiting to be published.");
  return lines;
}

function StepList(props: { slug: string; view: OnboardingView; current: StepKey | null }) {
  const { view } = props;
  const { done, total, percent } = progress(view.steps, view.completedSteps);
  return (
    <section className="card" aria-labelledby="gs-steps-h">
      <h2 className="h2" id="gs-steps-h">
        Your steps
      </h2>
      <p className="help">
        {done} of {total} done
      </p>
      <div className="gs-bar" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>
      <nav aria-label="Set-up steps">
        <ol className="gs-steps">
          {view.steps.map((step, index) => {
            const ticked = view.completedSteps.includes(step);
            const current = step === props.current;
            return (
              <li key={step} data-done={ticked ? "true" : "false"} data-current={current ? "true" : "false"}>
                <span className="gs-step-number" aria-hidden="true">
                  {index + 1}
                </span>
                <Link href={stepHref(props.slug, step)} className="gs-step-link" aria-current={current ? "step" : undefined}>
                  {STEP_INFO[step].title}
                </Link>
                <span className="gs-step-state">{ticked ? "Done" : current ? "This step" : "To do"}</span>
              </li>
            );
          })}
        </ol>
      </nav>
    </section>
  );
}

function Done(props: { slug: string; view: OnboardingView; next: NextScreens; draftMeetings: number }) {
  const base = `/dashboard/${props.slug}`;
  const links: { href: string; label: string; note: string; show: boolean }[] = [
    { href: `${base}/front-page`, label: "Front page", note: "Add your logo, your videos and your articles, and reword the top of the page.", show: props.next.frontPage },
    { href: `${base}/chair-page`, label: "Chair page", note: "Tell your story and add a member's words about working with you.", show: props.next.chairPage },
    {
      href: `${base}/meetings`,
      label: "Group meeting pages",
      note:
        props.draftMeetings > 0
          ? `${props.draftMeetings === 1 ? "One meeting page is" : `${props.draftMeetings} meeting pages are`} still a draft. Review and publish when you are ready.`
          : "Review each meeting page, and make one for every date you invite guests to.",
      show: props.next.meetings,
    },
    { href: `${base}/leads`, label: "Guests & leads", note: "Everyone who asks for a seat or a CEO interview lands on this board.", show: props.next.leads },
    { href: `${base}/landing-pages`, label: "Landing pages", note: "Make a page for one industry in your area and send it to prospects.", show: props.next.landingPages },
    { href: `${base}/team`, label: "Team & access", note: "Invite your assistant or a co-chair.", show: props.next.team },
    { href: `${base}/profile`, label: "Profile & integrations", note: "Connect your own domain and choose how your email is sent.", show: true },
  ];
  const { view } = props;
  const chairPage = view.website.chairPage;
  // What visitors can open today, each at its own address.
  const live: { href: string; label: string }[] = [
    { href: view.origin, label: "Your front page" },
    ...(chairPage?.saved && chairPage.mode === "own" ? [{ href: `${view.origin}/chair/${chairPage.slug}`, label: "Your chair page" }] : []),
    ...view.meetingRows.flatMap((row) =>
      row.page?.status === "published" ? [{ href: `${view.origin}${meetingPath(row.page.slug)}`, label: `Your meeting page for ${formatDay(row.date)}` }] : [],
    ),
  ];
  return (
    <section className="card" aria-labelledby="gs-done-h">
      <h2 className="h2" id="gs-done-h">
        You are set up
      </h2>
      <p className="prose">Your site is live at {view.address}. Everything you entered here can be changed from the menu.</p>
      <h3 className="gs-h3" style={{ marginTop: 22 }}>
        Live now
      </h3>
      <p className="help">Each opens in a new tab, as a visitor sees it.</p>
      <ul className="gs-next">
        {live.map((page) => (
          <li key={page.href}>
            <a href={page.href} target="_blank" rel="noreferrer">
              {page.label}
            </a>
          </li>
        ))}
      </ul>
      <h3 className="gs-h3" style={{ marginTop: 22 }}>
        What to do next
      </h3>
      <ul className="gs-next">
        {links
          .filter((link) => link.show)
          .map((link) => (
            <li key={link.href}>
              <Link href={link.href}>{link.label}</Link>
              <span className="gs-next-note">{link.note}</span>
            </li>
          ))}
      </ul>
    </section>
  );
}

export function GetStarted(props: {
  slug: string;
  view: OnboardingView;
  /** The step on screen. Null once set-up is finished. */
  step: StepKey | null;
  /** Worked out for the last step only. */
  plan: PublishPlan | null;
  next: NextScreens;
}) {
  const { slug, view, step } = props;
  const back = step ? previousStep(view.steps, step) : null;
  const after = step ? nextStep(view.steps, step) : null;
  const backHref = back ? stepHref(slug, back) : null;
  const skipHref = after ? stepHref(slug, after) : null;
  const draftMeetings = view.madeDrafts.length;

  return (
    <>
      <PageHeader
        kicker={view.address}
        title="Get started"
        action={
          view.status === "in_progress" ? (
            <form action={setAsideAction.bind(null, slug)}>
              <button type="submit" className="btn">
                Finish later
              </button>
            </form>
          ) : undefined
        }
        lead={
          step
            ? "A few short steps to set up your site for your first group. It takes about fifteen minutes. Each step saves on its own, so you can stop at any time and come back from the menu."
            : "Your first set-up is finished."
        }
      />

      <div className="cols">
        <div className="col col-main">
          {step ? (
            <section className="card" aria-labelledby="gs-step-h">
              <p className="gs-count">
                Step {view.steps.indexOf(step) + 1} of {view.steps.length}
              </p>
              <h2 className="h2" id="gs-step-h">
                {STEP_INFO[step].title}
              </h2>
              <p className="help">{STEP_INFO[step].lead}</p>
              {step === "about" ? <AboutStep slug={slug} profile={view.profile} back={backHref} skip={skipHref} /> : null}
              {step === "groups" ? <GroupsStep slug={slug} groups={view.groups} groupTypes={view.groupTypes} back={backHref} skip={skipHref} /> : null}
              {step === "logistics" ? (
                <LogisticsStep
                  slug={slug}
                  timeZone={view.timeZone}
                  timeZones={timeZoneOptions()}
                  usual={view.usual}
                  rows={view.meetingRows}
                  meetingTypes={view.meetingTypes}
                  back={backHref}
                  skip={skipHref}
                />
              ) : null}
              {step === "website" ? <WebsiteStep slug={slug} website={view.website} previewHref={`/preview/${slug}`} back={backHref} skip={skipHref} /> : null}
              {step === "review" && props.plan ? (
                <ReviewStep
                  slug={slug}
                  summaries={summariesFor(slug, view)}
                  publishLines={publishLinesFor(view, props.plan)}
                  nothingToPublish={!props.plan.frontPage && props.plan.meetings.every((meeting) => meeting.problem)}
                  back={backHref}
                />
              ) : null}
            </section>
          ) : (
            <Done slug={slug} view={view} next={props.next} draftMeetings={draftMeetings} />
          )}
        </div>

        <div className="col col-side">
          {step ? <StepList slug={slug} view={view} current={step} /> : null}
          {step ? (
            <section className="card" aria-labelledby="gs-know-h">
              <h2 className="h2" id="gs-know-h">
                Good to know
              </h2>
              <p className="prose">
                What you enter here is saved to the same places as the rest of your dashboard: your profile, your groups, your meeting pages and your front page. Nothing is kept
                twice, so a change made on any screen shows here too.
              </p>
              <p className="prose">Each chair and co-chair has a set-up of their own. Your time zone and your front page are shared by the site.</p>
            </section>
          ) : null}
        </div>
      </div>
    </>
  );
}
