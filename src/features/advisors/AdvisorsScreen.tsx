"use client";

import { useRef, useState, type ReactNode } from "react";
import { CopyIcon, Cross, Eye, Pencil } from "@/features/speakers/parts";
import { Switch, type SwitchResult } from "@/ui/Switch";
import {
  askVerifiedAction,
  choosePageGroupAction,
  saveGroupNameAction,
  changePageAction,
  inviteAdvisorAction,
  newMembersKeyAction,
  publishPageAction,
  removeAdvisorAction,
  setAdvisorMembersOnlyAction,
  setContactShownAction,
  setRuleAction,
  type AdvisorsState,
} from "./actions";
import { INTRO_ROUTE_LABEL, INTRO_ROUTES, type IntroRoute, type PageChange, type PageDoc } from "./rules";
import type { AdvisorListItem, AdvisorsSetup } from "./store";
import "@/features/speakers/speaker-setup.css";
import "./advisors-setup.css";

type Notice = { ok: boolean; text: string } | null;

const ADD_PROFESSION = "__add__";

const STATUS_CLASS: Record<AdvisorListItem["status"], string> = {
  signed_in: "pill pill-ok",
  invited: "pill pill-warn",
  review: "pill as-pill-review",
};
const STATUS_TEXT: Record<AdvisorListItem["status"], string> = {
  signed_in: "Signed in",
  invited: "Invited",
  review: "Changes to review",
};

/** A short message beside the control it is about. Spoken when it changes. */
function Note({ notice, className }: { notice: Notice; className?: string }) {
  return (
    <p role={notice && !notice.ok ? "alert" : "status"} className={notice ? `${notice.ok ? "help" : "form-error"} ${className ?? ""}` : "sr-only"}>
      {notice?.text ?? ""}
    </p>
  );
}

const Shield = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);
const Padlock = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="5" y="11" width="14" height="10" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);

/** A switch with its name and a line under it, as drawn throughout this screen. */
function Row(props: { label: string; note: ReactNode; checked: boolean; onChange: (next: boolean) => Promise<SwitchResult>; last?: boolean }) {
  return (
    <div className={props.last ? "ss-row" : "ss-row ss-row-line"}>
      <Switch label={props.label} checked={props.checked} onChange={props.onChange} />
      <div className="ss-min">
        <div className="ss-row-title">{props.label}</div>
        <div className="ss-row-note">{props.note}</div>
      </div>
    </div>
  );
}

/**
 * Dashboard, Trusted Advisors. Design file: AdvisorsSetup.dc.html.
 *
 * Until the super admin has verified the chair's Trusted Advisor group,
 * the screen shows the request to be verified, with the rest of the
 * screen shown but closed. Once verified: the advisors and their two
 * controls act at once, as do the two rules for advisors; every other
 * control saves into the page's draft, which Publish makes what visitors see.
 */
export function AdvisorsScreen(props: {
  slug: string;
  /** The site's address, shown above the title. */
  address: string;
  /** The site's own address with its scheme, for links to the public page. */
  origin: string;
  setup: AdvisorsSetup;
  /** "December 1, 2026", in the site's time zone. */
  verifiedOn: string;
  requestedOn: string;
}) {
  const { slug, setup } = props;
  const verified = setup.verification.status === "verified";
  const [draft, setDraft] = useState<PageDoc>(setup.draft);
  const [hasChanges, setHasChanges] = useState(setup.hasChanges);
  const [isPublished, setIsPublished] = useState(setup.isPublished);
  const [membersKey, setMembersKey] = useState(setup.membersKey);
  const [notes, setNotes] = useState<Record<string, Notice>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [invite, setInvite] = useState({ name: "", email: "", profession: setup.draft.professions[0] ?? ADD_PROFESSION, newProfession: "" });
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [askName, setAskName] = useState(setup.verification.internalName);
  const [publicName, setPublicName] = useState(setup.verification.publicName);
  const [asked, setAsked] = useState(setup.verification.status === "requested" ? props.requestedOn : "");
  const [professionsText, setProfessionsText] = useState(setup.draft.professions.join(", "));
  const sent = useRef(0);

  const note = (key: string, notice: Notice) => setNotes((all) => ({ ...all, [key]: notice }));
  const settle = (key: string, result: AdvisorsState, quiet = false): boolean => {
    note(key, result.ok ? (result.message && !quiet ? { ok: true, text: result.message } : null) : { ok: false, text: result.message ?? "Something went wrong. Try again." });
    return result.ok;
  };

  /** One change to the draft. The screen shows it at once and falls back if the server refuses. */
  async function change(next: PageChange, key: string, optimistic: (doc: PageDoc) => PageDoc): Promise<SwitchResult> {
    const before = draft;
    const turn = ++sent.current;
    setDraft(optimistic(draft));
    try {
      const result = await changePageAction(slug, next);
      if (turn === sent.current) {
        if (result.ok && result.draft) setDraft(result.draft);
        if (!result.ok) setDraft(before);
      }
      if (result.ok) setHasChanges(true);
      settle(key, result, true);
      return result.ok ? { ok: true } : { ok: false, message: result.message ?? "Not saved." };
    } catch {
      if (turn === sent.current) setDraft(before);
      note(key, { ok: false, text: "That could not be saved. Check your connection and try again." });
      return { ok: false, message: "That could not be saved." };
    }
  }

  /** A text field: saved into the draft when the person leaves it. */
  const saveText = (field: "headline" | "intro" | "disclaimer", value: string) => {
    if (value === draft[field]) return;
    void change({ field, value } as PageChange, field, (doc) => ({ ...doc, [field]: value }));
  };

  const pageUrl = `${props.origin}/trusted-advisors`;
  const membersLink = `${pageUrl}?key=${encodeURIComponent(membersKey)}`;
  const professionChoices = draft.professions;

  const header = (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Trusted Advisors</h1>
        </div>
        {verified ? (
          <div className="as-head-actions">
            <a className="btn" href={`/preview/${slug}/trusted-advisors`} target="_blank" rel="noopener">
              <Eye /> Preview page
            </a>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy === "publish"}
              onClick={async () => {
                setBusy("publish");
                const result = await publishPageAction(slug);
                if (result.ok) {
                  setHasChanges(false);
                  setIsPublished(true);
                }
                settle("publish", result);
                setBusy(null);
              }}
            >
              Publish
            </button>
          </div>
        ) : null}
      </header>
      <p className="page-lead as-lead">
        One page that promotes every member of your Trusted Advisor group to your other groups and beyond. It is there to help your advisors win new business, get
        referrals and work together.
      </p>
      {verified ? (
        <>
          <div role="status" className="as-ok">
            <span className="as-ok-icon">
              <Shield />
            </span>
            <span>Your Trusted Advisor group is verified. Confirmed with Vistage by the platform admin on {props.verifiedOn}.</span>
          </div>
          {/* Not drawn: whether the page is live, and what Publish will change. */}
          <p className="help as-publish-state">
            {!isPublished
              ? "The page is not published yet. Visitors see it once you publish."
              : hasChanges
                ? "You have changes visitors do not see yet. Publish to show them."
                : `Published. Visitors see the page at ${props.address}/trusted-advisors.`}
          </p>
          <Note notice={notes.publish ?? null} />
        </>
      ) : null}
    </>
  );

  const locked = verified ? null : (
    <section className="card as-lock" aria-labelledby="lk-h">
      <div className="as-lock-top">
        <span className="as-lock-icon">
          <Padlock />
        </span>
        <div className="ss-min">
          <h2 className="h2" id="lk-h">
            This page is for chairs with a Trusted Advisor group
          </h2>
          <p className="help as-lock-help">It opens once the platform admin has confirmed with Vistage that a Trusted Advisor group is assigned to you.</p>
        </div>
      </div>
      <form
        className="as-lock-row"
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy("ask");
          const result = await askVerifiedAction(slug, askName);
          if (result.ok) setAsked("today");
          settle("ask", result);
          setBusy(null);
        }}
      >
        <div className="as-lock-field">
          <label className="lbl" htmlFor="lk-group">
            Vistage name or number of your Trusted Advisor group
          </label>
          <input
            id="lk-group"
            className="field"
            type="text"
            maxLength={120}
            placeholder="For example: TA 01533"
            value={askName}
            aria-invalid={notes.ask && !notes.ask.ok ? true : undefined}
            aria-describedby="lk-group-help"
            onChange={(event) => setAskName(event.target.value)}
          />
          <p className="help" id="lk-group-help">
            Private. The platform admin uses it to confirm the group with Vistage. Visitors never see it.
          </p>
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy === "ask"}>
          Ask to be verified
        </button>
      </form>
      <Note notice={notes.ask ?? null} />
      {asked && !notes.ask ? <p className="help">{asked === "today" ? "You asked today." : `You asked on ${asked}.`} The platform admin confirms the group with Vistage, then the page opens here.</p> : null}
    </section>
  );

  const advisorsCard = (
    <section className="card" aria-labelledby="ad-h">
      <h2 className="h2" id="ad-h">
        Your advisors
      </h2>
      <p className="help">Every advisor&apos;s contact details show by default. Switch one to Private and visitors see them blurred and ask for an introduction instead.</p>
      {setup.advisors.length === 0 ? (
        <div className="note">No advisors yet. Invite your first one below.</div>
      ) : (
        <div className="t-scroll">
          <table className="t as-table">
            <thead>
              <tr>
                <th scope="col" className="as-col-name">
                  Advisor
                </th>
                <th scope="col" className="as-col-contact">
                  Contact details
                </th>
                <th scope="col" className="as-col-who">
                  Who can see
                </th>
                <th scope="col" className="as-col-status">
                  Status
                </th>
                <th scope="col" className="as-col-edit">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody>
              {setup.advisors.map((advisor) => (
                <AdvisorRow key={advisor.id} slug={slug} advisor={advisor} onNote={(notice) => note("table", notice)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {/* Kept outside the table: a removed advisor's row is gone, its message is not. */}
      <Note notice={notes.table ?? null} />
    </section>
  );

  const inviteCard = (
    <section className="card" aria-labelledby="iv-h">
      <h2 className="h2" id="iv-h">
        Invite a Trusted Advisor
      </h2>
      <p className="help">They get an email to create their own sign-in. Once signed in, an advisor can edit their own profile and nothing else on your site.</p>
      <form
        className="as-invite"
        noValidate
        onSubmit={async (event) => {
          event.preventDefault();
          setBusy("invite");
          const profession = invite.profession === ADD_PROFESSION ? invite.newProfession : invite.profession;
          const result = await inviteAdvisorAction(slug, { name: invite.name, email: invite.email, profession });
          setInviteErrors(result.errors ?? {});
          if (result.ok) {
            if (invite.profession === ADD_PROFESSION && profession.trim()) {
              const added = [...draft.professions, profession.trim()];
              setDraft((doc) => ({ ...doc, professions: added }));
              setProfessionsText(added.join(", "));
            }
            setInvite({ name: "", email: "", profession: invite.profession === ADD_PROFESSION ? profession.trim() || ADD_PROFESSION : invite.profession, newProfession: "" });
          }
          settle("invite", result);
          setBusy(null);
        }}
      >
        <div className="as-invite-name">
          <label className="lbl" htmlFor="iv-name">
            Name
          </label>
          <input
            id="iv-name"
            className="field"
            type="text"
            autoComplete="off"
            maxLength={160}
            value={invite.name}
            aria-invalid={inviteErrors.name ? true : undefined}
            aria-describedby={inviteErrors.name ? "iv-name-error" : undefined}
            onChange={(event) => setInvite({ ...invite, name: event.target.value })}
          />
          {inviteErrors.name ? (
            <p className="form-error" id="iv-name-error">
              {inviteErrors.name}
            </p>
          ) : null}
        </div>
        <div className="as-invite-email">
          <label className="lbl" htmlFor="iv-email">
            Email address
          </label>
          <input
            id="iv-email"
            className="field"
            type="email"
            autoComplete="off"
            maxLength={254}
            value={invite.email}
            aria-invalid={inviteErrors.email ? true : undefined}
            aria-describedby={inviteErrors.email ? "iv-email-error" : undefined}
            onChange={(event) => setInvite({ ...invite, email: event.target.value })}
          />
          {inviteErrors.email ? (
            <p className="form-error" id="iv-email-error">
              {inviteErrors.email}
            </p>
          ) : null}
        </div>
        <div className="as-invite-field">
          <label className="lbl" htmlFor="iv-field">
            Profession
          </label>
          <select id="iv-field" className="field" value={invite.profession} onChange={(event) => setInvite({ ...invite, profession: event.target.value })}>
            {professionChoices.map((profession) => (
              <option key={profession} value={profession}>
                {profession}
              </option>
            ))}
            <option value={ADD_PROFESSION}>Add a profession</option>
          </select>
        </div>
        {invite.profession === ADD_PROFESSION ? (
          <div className="as-invite-field">
            <label className="lbl" htmlFor="iv-new">
              New profession
            </label>
            <input
              id="iv-new"
              className="field"
              type="text"
              maxLength={60}
              value={invite.newProfession}
              onChange={(event) => setInvite({ ...invite, newProfession: event.target.value })}
            />
          </div>
        ) : null}
        <button type="submit" className="btn btn-primary" disabled={busy === "invite"}>
          Send invitation
        </button>
      </form>
      <Note notice={notes.invite ?? null} />
    </section>
  );

  const contentCard = (
    <section className="card" aria-labelledby="pc-h">
      <h2 className="h2" id="pc-h">
        Page content
      </h2>
      <div className="as-fields">
        <div className="as-f-group">
          {setup.groups.length > 1 ? (
            <>
              <label className="lbl" htmlFor="pc-which">
                Which group this page is for
              </label>
              <select
                id="pc-which"
                className="field"
                defaultValue={setup.verification.groupId ?? ""}
                onChange={async (event) => {
                  const result = await choosePageGroupAction(slug, event.target.value);
                  if (settle("which", result, true)) window.location.reload();
                }}
              >
                {setup.groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.verified ? group.name : `${group.name} (not verified)`}
                  </option>
                ))}
              </select>
              <Note notice={notes.which ?? null} />
            </>
          ) : null}
          <label className="lbl" htmlFor="pc-group">
            Group name visitors see
          </label>
          <input
            id="pc-group"
            className="field"
            type="text"
            maxLength={120}
            placeholder="For example: Alpharetta Trusted Advisors"
            value={publicName}
            aria-describedby="pc-group-help"
            aria-invalid={notes.groupName && !notes.groupName.ok ? true : undefined}
            onChange={(event) => setPublicName(event.target.value)}
            onBlur={async (event) => {
              const value = event.target.value.trim();
              if (value === setup.verification.publicName) return;
              settle("groupName", await saveGroupNameAction(slug, value), true);
            }}
          />
          <p className="help" id="pc-group-help">
            {`Left empty, the page says "our ${draft.brands.vistage ? "Vistage " : ""}Trusted Advisor group". `}
            {setup.verification.internalName ? `Your group's Vistage name or number, ${setup.verification.internalName}, stays private. ` : ""}
            This is the group&apos;s own name, so it changes at once wherever the group shows.
          </p>
          <Note notice={notes.groupName ?? null} />
        </div>
        <div className="as-f-head">
          <label className="lbl" htmlFor="pc-head">
            Headline
          </label>
          <input
            id="pc-head"
            className="field"
            type="text"
            maxLength={200}
            placeholder="Professional service leaders our members can turn to."
            defaultValue={draft.headline}
            onBlur={(event) => saveText("headline", event.target.value.trim())}
          />
          <Note notice={notes.headline ?? null} />
        </div>
        <div className="as-f-wide">
          <label className="lbl" htmlFor="pc-intro">
            Introduction
          </label>
          <textarea
            id="pc-intro"
            className="field as-area"
            rows={3}
            maxLength={1500}
            placeholder="Two or three sentences on who your advisors are and who they help"
            defaultValue={draft.intro}
            onBlur={(event) => saveText("intro", event.target.value.trim())}
          />
          <Note notice={notes.intro ?? null} />
        </div>
        <div className="as-f-wide">
          <label className="lbl" htmlFor="pc-prof">
            Professions shown as filters
          </label>
          <input
            id="pc-prof"
            className="field"
            type="text"
            maxLength={2000}
            value={professionsText}
            aria-describedby="pc-prof-help"
            onChange={(event) => setProfessionsText(event.target.value)}
            onBlur={() => {
              if (professionsText === draft.professions.join(", ")) return;
              void change({ field: "professions", value: professionsText }, "professions", (doc) => doc).then(() => undefined);
            }}
          />
          <p className="help" id="pc-prof-help">
            Separate each one with a comma.
          </p>
          <Note notice={notes.professions ?? null} />
        </div>
        {/* Not drawn here: the disclaimer under the page, which is the chair's own text. */}
        <div className="as-f-wide">
          <label className="lbl" htmlFor="pc-disc">
            Disclaimer
          </label>
          <textarea
            id="pc-disc"
            className="field as-area"
            rows={2}
            maxLength={1000}
            defaultValue={draft.disclaimer}
            aria-describedby="pc-disc-help"
            onBlur={(event) => saveText("disclaimer", event.target.value.trim())}
          />
          <p className="help" id="pc-disc-help">
            Shown in small print at the foot of the page and of each profile.
          </p>
          <Note notice={notes.disclaimer ?? null} />
        </div>
      </div>
      <div className="as-rows">
        <Row
          label="What is a Vistage Trusted Advisor"
          note="Says that advisors are vetted, local and Vistage members, and what membership involves."
          checked={draft.sections.why}
          onChange={(next) => change({ field: "section", key: "why", value: next }, "sections", (doc) => ({ ...doc, sections: { ...doc.sections, why: next } }))}
        />
        <Row
          label="Filter by profession"
          note="Buttons that narrow the list to one field."
          checked={draft.sections.filter}
          onChange={(next) => change({ field: "section", key: "filter", value: next }, "sections", (doc) => ({ ...doc, sections: { ...doc.sections, filter: next } }))}
        />
        <Row
          last
          label="Request an introduction"
          note="A form that sends the request to you."
          checked={draft.sections.intro}
          onChange={(next) => change({ field: "section", key: "intro", value: next }, "sections", (doc) => ({ ...doc, sections: { ...doc.sections, intro: next } }))}
        />
      </div>
      <Note notice={notes.sections ?? null} />
    </section>
  );

  const whoCard = (
    <section className="card" aria-labelledby="ws-h">
      <h2 className="h2" id="ws-h">
        Who can see the page
      </h2>
      <div className="as-rows">
        <Row
          last
          label="Members only"
          note="Hide the whole page from the public."
          checked={draft.membersOnly}
          onChange={(next) => change({ field: "membersOnly", value: next }, "members", (doc) => ({ ...doc, membersOnly: next }))}
        />
      </div>
      {draft.membersOnly ? (
        <>
          <CopyRow id="ws-link" label="Private link for members" value={membersLink} />
          <div className="ss-key-row">
            <button
              type="button"
              className="ss-text-button"
              disabled={busy === "key"}
              onClick={async () => {
                if (!window.confirm("Make a new private link? The link you sent before stops opening the page.")) return;
                setBusy("key");
                const result = await newMembersKeyAction(slug);
                if (result.ok && result.key) setMembersKey(result.key);
                settle("key", result);
                setBusy(null);
              }}
            >
              Make a new private link
            </button>
            <Note notice={notes.key ?? null} />
          </div>
        </>
      ) : null}
      <p className="help as-members-note">
        {draft.membersOnly ? "Only people with the private link see the page." : "Anyone can open the page."} You can also set a single advisor to members only in
        the table.
      </p>
      <Note notice={notes.members ?? null} />
    </section>
  );

  const canDoCard = (
    <section className="card" aria-labelledby="wa-h">
      <h2 className="h2" id="wa-h">
        What an advisor can do
      </h2>
      <ul className="as-can">
        <li>Sign in with their own email and password.</li>
        <li>Edit their photo, bio, services and what makes a good referral.</li>
        <li>Add a video, articles and resources.</li>
        <li>Add their contact details and booking link.</li>
      </ul>
      <p className="help as-can-help">You can edit any advisor&apos;s page yourself at any time.</p>
      <div className="as-rows">
        <Row
          label="Advisors choose whether their contact details show"
          note="On: each advisor can switch their own details on or off from their dashboard, and you can still change it here. Off: only you decide."
          checked={setup.advisorsChoose}
          onChange={(next) => setRuleAction(slug, "advisorsChoose", next)}
        />
        <Row
          last
          label="Review changes before they go live"
          note="An advisor's edits wait for your approval."
          checked={setup.reviewChanges}
          onChange={(next) => setRuleAction(slug, "reviewChanges", next)}
        />
      </div>
    </section>
  );

  const introCard = (
    <section className="card" aria-labelledby="ir-h">
      <h2 className="h2" id="ir-h">
        Introduction requests
      </h2>
      <p className="help">By default a request goes to the advisor and to you. It is the only way to reach an advisor whose contact details are private.</p>
      <div className="as-route">
        <label className="lbl" htmlFor="ir-to">
          Requests go to
        </label>
        <select
          id="ir-to"
          className="field"
          value={draft.introTo}
          onChange={(event) => {
            const value = event.target.value as IntroRoute;
            void change({ field: "introTo", value }, "route", (doc) => ({ ...doc, introTo: value }));
          }}
        >
          {INTRO_ROUTES.map((route) => (
            <option key={route} value={route}>
              {INTRO_ROUTE_LABEL[route]}
            </option>
          ))}
        </select>
        <Note notice={notes.route ?? null} />
      </div>
    </section>
  );

  const brandsCard = (
    <section className="card" aria-labelledby="bd-h">
      <h2 className="h2" id="bd-h">
        Brands on the page
      </h2>
      <div className="as-rows">
        <Row
          label="Vistage"
          note="Shows the Vistage logo and names the group as a Vistage Trusted Advisor group."
          checked={draft.brands.vistage}
          onChange={(next) => change({ field: "brand", key: "vistage", value: next }, "brands", (doc) => ({ ...doc, brands: { ...doc.brands, vistage: next } }))}
        />
        <Row
          last
          label="Your brand"
          note="Shows your logo and group name in the header and on each profile."
          checked={draft.brands.own}
          onChange={(next) => change({ field: "brand", key: "own", value: next }, "brands", (doc) => ({ ...doc, brands: { ...doc.brands, own: next } }))}
        />
      </div>
      <Note notice={notes.brands ?? null} />
    </section>
  );

  const addressCard = (
    <section className="card" aria-labelledby="pa-h">
      <h2 className="h2" id="pa-h">
        Page address
      </h2>
      <div className="as-address">{props.address}/trusted-advisors</div>
      <p className="help">Always at /trusted-advisors on your own domain. Each advisor&apos;s profile is at /trusted-advisors/[advisor-name].</p>
    </section>
  );

  const columns = (
    <div className="cols as-cols">
      <div className="col col-main">
        {advisorsCard}
        {inviteCard}
        {contentCard}
      </div>
      <div className="col col-side">
        {whoCard}
        {canDoCard}
        {introCard}
        {brandsCard}
        {addressCard}
      </div>
    </div>
  );

  return (
    <>
      {header}
      {locked}
      {verified ? (
        columns
      ) : (
        // Shown as drawn, but closed until the group is verified: nothing in it can be reached or used.
        <div className="as-closed" aria-disabled="true" inert>
          {columns}
        </div>
      )}
    </>
  );
}

/** One advisor in "Your advisors": the two controls act at once. */
function AdvisorRow(props: { slug: string; advisor: AdvisorListItem; onNote: (notice: Notice) => void }) {
  const { slug, advisor } = props;
  const [shown, setShown] = useState(advisor.contactShown);
  const [who, setWho] = useState(advisor.membersOnly ? "members" : "everyone");
  const [removing, setRemoving] = useState(false);
  return (
    <tr>
      <th scope="row">
        <div className="row-title">{advisor.name}</div>
        {advisor.line ? <div className="as-row-line">{advisor.line}</div> : null}
      </th>
      <td>
        <div className="as-contact">
          <Switch
            label={`Show contact details for ${advisor.name}`}
            checked={shown}
            onChange={async (next) => {
              const result = await setContactShownAction(slug, advisor.id, next);
              if (result.ok) setShown(next);
              return result;
            }}
          />
          <span className="as-contact-label">{shown ? "Shown" : "Private"}</span>
        </div>
      </td>
      <td>
        <select
          aria-label={`Who can see ${advisor.name}`}
          className="field field-small as-who"
          value={who}
          onChange={async (event) => {
            const next = event.target.value;
            const before = who;
            setWho(next);
            const result = await setAdvisorMembersOnlyAction(slug, advisor.id, next === "members");
            if (!result.ok) {
              setWho(before);
              props.onNote({ ok: false, text: result.message ?? "Not changed." });
            }
          }}
        >
          <option value="everyone">Everyone</option>
          <option value="members">Members only</option>
        </select>
      </td>
      <td>
        <span className={STATUS_CLASS[advisor.status]}>{STATUS_TEXT[advisor.status]}</span>
      </td>
      <td>
        <div className="as-edit">
          <a className="iconbtn" href={`/dashboard/${slug}/trusted-advisors/${advisor.id}`} aria-label={`Edit ${advisor.name}`}>
            <Pencil />
          </a>
          <button
            type="button"
            className="iconbtn"
            aria-label={`Remove ${advisor.name}`}
            disabled={removing}
            onClick={async () => {
              if (!window.confirm(`Remove ${advisor.name}? Their page comes down and they can no longer sign in.`)) return;
              setRemoving(true);
              const result = await removeAdvisorAction(slug, advisor.id);
              props.onNote({ ok: result.ok, text: result.message ?? (result.ok ? "Removed." : "Not removed.") });
              setRemoving(false);
            }}
          >
            <Cross />
          </button>
        </div>
      </td>
    </tr>
  );
}

/** A read-only address with a Copy button, as drawn under "Members only". */
export function CopyRow(props: { id: string; label: string; value: string; button?: string }) {
  const [copied, setCopied] = useState("");
  return (
    <div className="as-copy">
      <div className="as-copy-field">
        <label className="lbl" htmlFor={props.id}>
          {props.label}
        </label>
        <input id={props.id} className="field" type="text" readOnly value={props.value} onFocus={(event) => event.currentTarget.select()} />
      </div>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(props.value);
            setCopied("Copied.");
          } catch {
            setCopied("Select the address and copy it.");
          }
        }}
      >
        <CopyIcon /> {props.button ?? "Copy"}
      </button>
      <span role="status" className={copied ? "help as-copied" : "sr-only"}>
        {copied}
      </span>
    </div>
  );
}
