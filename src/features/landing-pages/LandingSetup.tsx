"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Plus } from "@/features/speakers/parts";
import { askLandingQuestionsAction, connectAiKeyAction, generateLandingAction, removeAiKeyAction, saveSearchTextAction, type LandingState } from "./actions";
import { LandingList } from "./LandingList";
import {
  ANSWER_LIMITS,
  EMPLOYEE_SIZES,
  isAdvisorGroup,
  MEETING_MODE_LABEL,
  MEETING_MODES,
  PROVIDER_INFO,
  PROVIDERS,
  REVENUE_SIZES,
  type EmployeeSize,
  type MeetingMode,
  type Provider,
  type RevenueSize,
} from "./rules";
import type { LandingListItem, MeetingChoice } from "./store";
import "./landing-setup.css";

export const Sparkle = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
    <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
  </svg>
);

type Props = {
  slug: string;
  /** The site's address, shown before each page name. */
  address: string;
  /** The site's address with its scheme, for a link to a published page. */
  siteOrigin: string;
  /** Which AI services have a key. Never the key itself. */
  connections: Record<Provider, boolean>;
  /** A chair, a co-chair or the super admin: only they connect or remove keys. */
  mayManageKeys: boolean;
  groupTypes: { id: string; short: string }[];
  /** The professions on the site's Trusted Advisors page, offered for a Trusted Advisor page. */
  professions: string[];
  /** The platform's industry list. */
  industries: string[];
  meetingChoices: MeetingChoice[];
  /** Group meeting pages is switched on for the site. */
  meetingsOn: boolean;
  pages: LandingListItem[];
  /** The pages whose meeting wording was written for a meeting that has passed or changed. */
  oldWording: string[];
};

type GenerateValues = {
  industry: string;
  programId: string;
  area: string;
  revenue: RevenueSize;
  employees: EmployeeSize;
  /** A Trusted Advisor page's readers: their profession (empty for any) and the industries they serve. */
  profession: string;
  industriesServed: string[];
  angle: string;
  meetingMode: MeetingMode;
  meetingId: string;
  provider: Provider;
};

const KEY_FIELD: Record<Provider, string> = { anthropic: "key-ka", openai: "key-ko" };

/** One AI service on the AI connection card. */
function Connection(props: { slug: string; provider: Provider; connected: boolean; mayManageKeys: boolean }) {
  const router = useRouter();
  const info = PROVIDER_INFO[props.provider];
  const [secret, setSecret] = useState("");
  const [result, setResult] = useState<LandingState | null>(null);
  const [pending, start] = useTransition();
  const fieldId = KEY_FIELD[props.provider];

  function connect() {
    setResult(null);
    start(async () => {
      const outcome = await connectAiKeyAction(props.slug, props.provider, secret);
      setResult(outcome);
      if (outcome.ok) {
        setSecret("");
        router.refresh();
      }
    });
  }

  function remove() {
    if (!window.confirm(`Remove your ${info.keyLabel}? Published pages stay up, but new drafts need a key again.`)) return;
    setResult(null);
    start(async () => {
      const outcome = await removeAiKeyAction(props.slug, props.provider);
      setResult(outcome);
      if (outcome.ok) router.refresh();
    });
  }

  return (
    <div className="lp-provider" data-provider={props.provider} data-connected={props.connected ? "true" : "false"}>
      <div className="lp-provider-head">
        <div className="lp-min">
          <div className="lp-provider-name">{info.name}</div>
          <div className="lp-provider-company">{info.company}</div>
        </div>
        <span className={props.connected ? "lp-pill lp-pill-on" : "lp-pill"}>{props.connected ? "Connected" : "Not connected"}</span>
      </div>
      {props.mayManageKeys && !props.connected ? (
        <div className="lp-key">
          <label className="lbl" htmlFor={fieldId}>
            {info.keyLabel}
          </label>
          <div className="lp-key-row">
            <input
              id={fieldId}
              className="field"
              type="password"
              autoComplete="off"
              placeholder={info.placeholder}
              value={secret}
              onChange={(event) => setSecret(event.target.value)}
              aria-invalid={result && !result.ok ? true : undefined}
              aria-describedby={`${fieldId}-status`}
            />
            <button type="button" className="btn" disabled={pending || !secret.trim()} onClick={connect}>
              {pending ? "Testing the key" : "Connect"}
            </button>
          </div>
        </div>
      ) : null}
      {props.mayManageKeys && props.connected ? (
        <div className="lp-key-remove">
          <button type="button" className="btn" disabled={pending} onClick={remove} aria-label={`Remove key: ${info.keyLabel}`}>
            {pending ? "Removing" : "Remove key"}
          </button>
        </div>
      ) : null}
      <p role={result && !result.ok ? "alert" : "status"} id={`${fieldId}-status`} className={result?.message ? (result.ok ? "help" : "form-error") : "sr-only"}>
        {result?.message ?? ""}
      </p>
    </div>
  );
}

/** "Search and share text": the newest page's title and description, saved into its draft. */
function SearchText(props: { slug: string; page: LandingListItem | null }) {
  const router = useRouter();
  const { page } = props;
  const [title, setTitle] = useState(page?.seoTitle ?? "");
  const [description, setDescription] = useState(page?.seoDescription ?? "");
  const [state, setState] = useState<LandingState | null>(null);
  const [pending, start] = useTransition();
  const errors = state?.errors ?? {};
  const changed = page !== null && (title !== page.seoTitle || description !== page.seoDescription);

  return (
    <section className="card" aria-labelledby="se-h">
      <h2 className="h2" id="se-h">
        Search and share text
      </h2>
      <p className="help">
        Drafted with each page so it can be found locally.{page ? ` Shown here for ${page.title}.` : ""}
      </p>
      {page ? (
        <>
          <label className="lbl lp-se-label" htmlFor="se-title">
            Page title
          </label>
          <input
            id="se-title"
            className="field"
            type="text"
            maxLength={90}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            aria-invalid={errors.seoTitle ? true : undefined}
            aria-describedby={errors.seoTitle ? "se-title-error" : undefined}
          />
          {errors.seoTitle ? (
            <p className="form-error" id="se-title-error">
              {errors.seoTitle}
            </p>
          ) : null}
          <label className="lbl lp-se-label-2" htmlFor="se-desc">
            Description
          </label>
          <textarea
            id="se-desc"
            className="field lp-textarea"
            rows={3}
            maxLength={300}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            aria-invalid={errors.seoDescription ? true : undefined}
            aria-describedby={errors.seoDescription ? "se-desc-error" : undefined}
          />
          {errors.seoDescription ? (
            <p className="form-error" id="se-desc-error">
              {errors.seoDescription}
            </p>
          ) : null}
          <div className="lp-se-actions">
            <button
              type="button"
              className="btn"
              disabled={pending || !changed}
              onClick={() =>
                start(async () => {
                  const outcome = await saveSearchTextAction(props.slug, page.id, { seoTitle: title, seoDescription: description });
                  setState(outcome);
                  if (outcome.ok) router.refresh();
                })
              }
            >
              {pending ? "Saving" : "Save search text"}
            </button>
          </div>
        </>
      ) : (
        <div className="note">Your first page&apos;s title and description show here once you generate it.</div>
      )}
      <p role={state && !state.ok ? "alert" : "status"} className={state?.message ? (state.ok ? "help" : "form-error") : "sr-only"}>
        {state?.message ?? ""}
      </p>
    </section>
  );
}

/**
 * Dashboard, Landing pages. Design file: LandingSetup.dc.html.
 *
 * Generating is greyed out until a key is connected. A generated page is
 * a draft: the chair reviews and edits it, then publishes it.
 *
 * "Ask me a few questions first" is the owner's addition and is not in
 * the drawing: it has its own line above the drawn button. The AI asks
 * what only the chair knows, and the answers go in with "Generate draft".
 *
 * "Your landing pages" is drawn under the form, in the main column. The
 * owner asked for the list to have a place of its own, so it sits above
 * the two columns at the screen's full width (LandingList.tsx), and "New
 * landing page" leads down to the form once there is a page to list.
 */
export function LandingSetup(props: Props) {
  const router = useRouter();
  const anyConnected = props.connections.anthropic || props.connections.openai;
  const firstConnected = PROVIDERS.find((provider) => props.connections[provider]) ?? "anthropic";
  const [values, setValues] = useState<GenerateValues>({
    industry: "",
    programId: props.groupTypes[0]?.id ?? "ce",
    area: "",
    revenue: "Any size",
    employees: "Any size",
    profession: "",
    industriesServed: [],
    angle: "",
    meetingMode: "next",
    meetingId: "",
    provider: firstConnected,
  });
  const [state, setState] = useState<LandingState>({ ok: true });
  const [pending, start] = useTransition();
  const [working, setWorking] = useState<"ask" | "generate" | null>(null);
  // What the AI asked, each with what the chair has typed in answer.
  const [asked, setAsked] = useState<{ question: string; answer: string }[]>([]);
  const errors = state.errors ?? {};
  const set = <K extends keyof GenerateValues>(name: K, value: GenerateValues[K]) => setValues((current) => ({ ...current, [name]: value }));
  // The chosen model follows the keys: one that is not connected cannot be used.
  const provider = props.connections[values.provider] ? values.provider : firstConnected;
  const advisor = isAdvisorGroup(values.programId);
  // "Other" opens a box for a profession that is not on the site's list.
  const [otherProfession, setOtherProfession] = useState(false);
  const listedProfession = props.professions.includes(values.profession);

  function ask() {
    setState({ ok: true });
    setWorking("ask");
    start(async () => {
      const result = await askLandingQuestionsAction(props.slug, { ...values, provider });
      setWorking(null);
      setState(result);
      if (result.ok && result.questions) setAsked(result.questions.map((question) => ({ question, answer: "" })));
    });
  }

  function generate() {
    setState({ ok: true });
    setWorking("generate");
    start(async () => {
      const result = await generateLandingAction(props.slug, { ...values, provider, answers: asked });
      setWorking(null);
      setState(result);
      if (result.ok && result.id) router.push(`/dashboard/${props.slug}/landing-pages/${result.id}`);
    });
  }

  const errorLine = (key: string) =>
    errors[key] ? (
      <p className="form-error" id={`g-${key}-error`}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? `g-${key}-error` : undefined,
  });

  return (
    <div className="lp">
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Landing pages</h1>
        </div>
        {/* The owner's addition: with the list first, the way down to the form. */}
        {props.pages.length > 0 ? (
          <a href="#generate" className="btn">
            <Plus /> New landing page
          </a>
        ) : null}
      </header>
      <p className="page-lead lp-lead">
        Create a page for one industry in your local area, then send it to prospects you meet on LinkedIn or through an outreach campaign. Every
        page points to your next meeting and asks the visitor to book a CEO interview.
      </p>

      {/* SECTION: your landing pages */}
      <LandingList slug={props.slug} address={props.address} siteOrigin={props.siteOrigin} pages={props.pages} oldWording={props.oldWording} />

      <div className="cols lp-cols">
        <div className="col col-main">
          {/* SECTION: generate a landing page with AI */}
          <section className="card" id="generate" aria-labelledby="gen-h">
            <div className="lp-gen-head">
              <span className="lp-spark">
                <Sparkle />
              </span>
              <h2 className="h2" id="gen-h">
                Generate a landing page with AI
              </h2>
            </div>
            {anyConnected ? null : (
              <div role="status" className="lp-lock">
                This feature is off until you connect your own OpenAI or Anthropic key under AI connection.
              </div>
            )}
            <div className="lp-gen" aria-disabled={anyConnected ? "false" : "true"} inert={!anyConnected}>
              <p className="help">Describe who the page is for. The AI drafts the page and you review it before anything goes live.</p>
              <div className="lp-fields">
                <div className="lp-f-industry">
                  <label className="lbl" htmlFor="g-ind">
                    Industry
                  </label>
                  <input
                    id="g-ind"
                    className="field"
                    type="text"
                    maxLength={80}
                    placeholder="For example: Manufacturing"
                    value={values.industry}
                    onChange={(event) => set("industry", event.target.value)}
                    list={props.industries.length > 0 ? "g-ind-list" : undefined}
                    {...invalid("industry")}
                  />
                  {props.industries.length > 0 ? (
                    <datalist id="g-ind-list">
                      {props.industries.map((name) => (
                        <option key={name} value={name} />
                      ))}
                    </datalist>
                  ) : null}
                  {errorLine("industry")}
                </div>
                <div className="lp-f-type">
                  <label className="lbl" htmlFor="g-type">
                    Group type
                  </label>
                  <select id="g-type" className="field" value={values.programId} onChange={(event) => set("programId", event.target.value)} {...invalid("programId")}>
                    {props.groupTypes.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.short}
                      </option>
                    ))}
                  </select>
                  {errorLine("programId")}
                </div>
                <div className="lp-f-wide">
                  <label className="lbl" htmlFor="g-area">
                    Local area
                  </label>
                  <input
                    id="g-area"
                    className="field"
                    type="text"
                    maxLength={200}
                    placeholder="For example: North Atlanta, or a list of cities"
                    value={values.area}
                    onChange={(event) => set("area", event.target.value)}
                    {...invalid("area")}
                  />
                  {errorLine("area")}
                </div>
                {advisor ? (
                  <>
                    <div className="lp-f-size">
                      <label className="lbl" htmlFor="g-prof">
                        Profession
                      </label>
                      <select
                        id="g-prof"
                        className="field"
                        value={otherProfession || (values.profession && !listedProfession) ? "__other" : values.profession}
                        onChange={(event) => {
                          const other = event.target.value === "__other";
                          setOtherProfession(other);
                          set("profession", other ? "" : event.target.value);
                        }}
                        {...invalid("profession")}
                      >
                        <option value="">Any profession</option>
                        {props.professions.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                        <option value="__other">Other</option>
                      </select>
                      {errorLine("profession")}
                    </div>
                    {otherProfession || (values.profession && !listedProfession) ? (
                      <div className="lp-f-size">
                        <label className="lbl" htmlFor="g-prof-other">
                          Other profession
                        </label>
                        <input id="g-prof-other" className="field" type="text" maxLength={60} value={values.profession} onChange={(event) => set("profession", event.target.value)} />
                      </div>
                    ) : null}
                    <fieldset className="lp-f-wide lp-fieldset lp-served">
                      <legend className="lbl">
                        Industries served <span className="lp-optional">(optional)</span>
                      </legend>
                      <div className="lp-served-boxes">
                        {props.industries.map((name) => (
                          <label key={name} className="lp-served-box">
                            <input
                              type="checkbox"
                              checked={values.industriesServed.includes(name)}
                              onChange={(event) =>
                                set(
                                  "industriesServed",
                                  event.target.checked ? [...values.industriesServed, name] : values.industriesServed.filter((chosen) => chosen !== name),
                                )
                              }
                            />{" "}
                            {name}
                          </label>
                        ))}
                      </div>
                      {errorLine("industriesServed")}
                    </fieldset>
                  </>
                ) : (
                  <>
                <div className="lp-f-size">
                  <label className="lbl" htmlFor="g-rev">
                    Company revenue
                  </label>
                  <select id="g-rev" className="field" value={values.revenue} onChange={(event) => set("revenue", event.target.value as RevenueSize)}>
                    {REVENUE_SIZES.map((size) => (
                      <option key={size}>{size}</option>
                    ))}
                  </select>
                </div>
                <div className="lp-f-size">
                  <label className="lbl" htmlFor="g-emp">
                    Number of employees
                  </label>
                  <select id="g-emp" className="field" value={values.employees} onChange={(event) => set("employees", event.target.value as EmployeeSize)}>
                    {EMPLOYEE_SIZES.map((size) => (
                      <option key={size}>{size}</option>
                    ))}
                  </select>
                </div>
                  </>
                )}
                <div className="lp-f-wide">
                  <label className="lbl" htmlFor="g-notes">
                    Angle or pain points <span className="lp-optional">(optional)</span>
                  </label>
                  <textarea
                    id="g-notes"
                    className="field lp-textarea"
                    rows={3}
                    maxLength={1000}
                    placeholder="What is on this audience's mind right now? Anything the page should stress?"
                    value={values.angle}
                    onChange={(event) => set("angle", event.target.value)}
                    {...invalid("angle")}
                  />
                  {errorLine("angle")}
                </div>
                <div className="lp-f-meeting">
                  <label className="lbl" htmlFor="g-meet">
                    Meeting to promote
                  </label>
                  <select id="g-meet" className="field" value={values.meetingMode} onChange={(event) => set("meetingMode", event.target.value as MeetingMode)}>
                    {MEETING_MODES.map((mode) => (
                      <option key={mode} value={mode}>
                        {MEETING_MODE_LABEL[mode]}
                      </option>
                    ))}
                  </select>
                  {!props.meetingsOn && values.meetingMode !== "none" ? (
                    <p className="help">Group meeting pages are switched off for your site, so the page promotes the CEO interview only.</p>
                  ) : null}
                </div>
                <div className="lp-f-model">
                  <label className="lbl" htmlFor="g-model">
                    AI model
                  </label>
                  <select id="g-model" className="field" value={provider} onChange={(event) => set("provider", event.target.value as Provider)} {...invalid("provider")}>
                    {PROVIDERS.map((option) => (
                      <option key={option} value={option} disabled={!props.connections[option]}>
                        {PROVIDER_INFO[option].option}
                        {props.connections[option] ? "" : ", not connected"}
                      </option>
                    ))}
                  </select>
                  {errorLine("provider")}
                </div>
                {values.meetingMode === "specific" ? (
                  <div className="lp-f-wide">
                    <label className="lbl" htmlFor="g-meeting">
                      Which meeting
                    </label>
                    {props.meetingChoices.length > 0 ? (
                      <select id="g-meeting" className="field" value={values.meetingId} onChange={(event) => set("meetingId", event.target.value)} {...invalid("meetingId")}>
                        <option value="">Choose a meeting</option>
                        {props.meetingChoices.map((meeting) => (
                          <option key={meeting.id} value={meeting.id}>
                            {meeting.label}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="help" id="g-meeting">
                        You have no published meetings coming up. Publish a group meeting page first, or choose another option.
                      </p>
                    )}
                    {errorLine("meetingId")}
                  </div>
                ) : null}
              </div>
              {/* The owner's addition: the AI asks before it drafts. */}
              <div className="lp-ask">
                <button type="button" className="btn" disabled={pending} onClick={ask}>
                  {working === "ask" ? "Thinking of questions" : asked.length > 0 ? "Ask different questions" : "Ask me a few questions first"}
                </button>
                <span className="lp-ask-note">Optional. The AI asks about this audience and your next meeting, then uses your answers as facts.</span>
              </div>
              {asked.length > 0 ? (
                <div className="lp-questions" role="group" aria-labelledby="g-q-h">
                  <div className="lp-questions-h" id="g-q-h">
                    A few questions before the draft
                  </div>
                  {asked.map((row, index) => (
                    <div key={row.question}>
                      <label className="lbl" htmlFor={`g-q-${index}`}>
                        {row.question}
                      </label>
                      <textarea
                        id={`g-q-${index}`}
                        className="field lp-textarea"
                        rows={2}
                        maxLength={ANSWER_LIMITS.answer}
                        value={row.answer}
                        onChange={(event) => setAsked(asked.map((item, at) => (at === index ? { ...item, answer: event.target.value } : item)))}
                        {...invalid(`answers.${index}.answer`)}
                      />
                      {errorLine(`answers.${index}.answer`)}
                    </div>
                  ))}
                </div>
              ) : null}
              <div className="lp-gen-actions">
                <button type="button" className="btn btn-primary" disabled={pending} onClick={generate}>
                  <Sparkle /> {working === "generate" ? "Writing the draft" : "Generate draft"}
                </button>
                <span className="lp-gen-note">Saved as a draft. Nothing is published until you say so.</span>
              </div>
              <div
                role={!state.ok ? "alert" : "status"}
                className={pending ? "notice lp-notice" : state.message ? (state.ok ? "notice lp-notice" : "notice notice-error lp-notice") : "sr-only"}
              >
                {working === "ask"
                  ? "The AI is reading what you typed. This can take a moment."
                  : pending
                    ? "The AI is writing your page. This can take a minute."
                    : (state.message ?? "")}
              </div>
            </div>
          </section>
        </div>

        <div className="col col-side lp-side">
          {/* SECTION: AI connection */}
          <section className="card lp-ai" aria-labelledby="ai-h">
            <h2 className="h2" id="ai-h">
              AI connection
            </h2>
            <p className="help">Pages are generated with your own AI account, and the provider bills you for the usage. Connect one or both.</p>
            <div className="lp-providers">
              {PROVIDERS.map((option) => (
                <Connection key={option} slug={props.slug} provider={option} connected={props.connections[option]} mayManageKeys={props.mayManageKeys} />
              ))}
            </div>
            {props.mayManageKeys ? null : <div className="note note-plain">Only a chair can connect or remove a key.</div>}
            <p className="help lp-ai-help">Your key is stored for this site only and is never shown again after you connect it.</p>
          </section>

          {/* SECTION: what the AI writes, and what stays as the chair set it */}
          <section className="card" aria-labelledby="wr-h">
            <h2 className="h2" id="wr-h">
              What the AI writes
            </h2>
            <ul className="lp-list lp-list-first">
              <li>The headline and introduction, aimed at the industry and area</li>
              <li>An industry challenges section</li>
              <li>Questions and answers for that audience</li>
              <li>The page title and description for search and social links</li>
              <li>A few sentences on what is on at your next meeting</li>
            </ul>
            <div className="lbl lp-stays">What stays as you set it</div>
            <ul className="lp-list">
              <li>Vistage program facts, the Explore link and the PDF</li>
              <li>Your chair profile, photo and member videos</li>
              <li>The next meeting and the Book a CEO Interview button</li>
              <li>The meeting&apos;s speaker and talk, from your speaker pages</li>
            </ul>
          </section>

          {/* SECTION: search and share text */}
          <SearchText key={props.pages[0]?.id ?? "none"} slug={props.slug} page={props.pages[0] ?? null} />
        </div>
      </div>
    </div>
  );
}
