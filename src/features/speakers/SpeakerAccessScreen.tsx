"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { enterCodeAction, saveSelfAction, uploadSelfFileAction } from "./public-actions";
import { Cross, Eye, Plus, Sheet, Upload } from "./parts";
import { MAX_RESOURCES, MAX_TALKS, newPartId, speakerEditPath, TAKEAWAYS } from "./rules";
import type { CodeState, SelfResource, SelfState, SelfTalk, SelfView } from "./self";
import "@/ui/dashboard.css";
import "./speaker-setup.css";
import "./speaker-access.css";

/* eslint-disable @next/next/no-img-element */

export type Brand = { siteName: string; logo: { show: boolean; src: string; whiteBackground: boolean; isDefault: boolean } };

/** The top bar, in the site's own brand: "Speaker page for <name>". */
export function AccessBar(props: { brand: Brand; name: string }) {
  const { logo } = props.brand;
  return (
    <header className="sa-bar">
      <div className="sa-bar-inner">
        <div className="sa-brand">
          {logo.show ? (
            <span className={logo.whiteBackground ? "sa-logo sa-logo-white" : "sa-logo"}>
              <img src={logo.src} alt="" className={logo.isDefault ? "sa-logo-default" : undefined} />
            </span>
          ) : null}
          <span>{props.brand.siteName}</span>
        </div>
        {props.name ? (
          <div className="sa-for">
            Speaker page for <strong>{props.name}</strong>
          </div>
        ) : null}
      </div>
    </header>
  );
}

const Arrow = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);

const idle: CodeState = { status: "idle" };

/**
 * Step 1 of what a speaker sees: the code. Design file: SpeakerAccess.dc.html.
 * The form posts to the server, which sets the cookie and opens the page,
 * so it works with scripts switched off.
 */
export function CodeEntry(props: { slug: string; chairName: string; groupName: string; state: "open" | "closed" | "expired" }) {
  const [state, action, pending] = useActionState(enterCodeAction, idle);
  const blocked =
    props.state === "closed"
      ? "This link is not open right now. Ask your chair to send it again."
      : props.state === "expired"
        ? `This code has stopped working. Ask ${props.chairName} for a new one.`
        : null;
  return (
    <main className="sa-gate" id="main">
      <div className="card sa-gate-card">
        <h1 className="sa-gate-title">Enter your access code</h1>
        <p className="sa-gate-lead">
          {props.chairName} sent you a code separately from this link. Enter it to open your speaker page for {props.groupName}.
        </p>
        {blocked ? (
          <p className="notice notice-error" role="alert">
            {blocked}
          </p>
        ) : (
          <form action={action} noValidate>
            <input type="hidden" name="speaker" value={props.slug} />
            <div className="sa-gate-field">
              <label className="lbl" htmlFor="sk-code">
                Access code
              </label>
              <input
                id="sk-code"
                name="code"
                className="field sa-code"
                type="text"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={64}
                required
                aria-invalid={state.status === "error" ? true : undefined}
                aria-describedby={state.status === "error" ? "sk-code-error" : undefined}
              />
              {state.status === "error" && state.message ? (
                <p className="form-error" id="sk-code-error" role="alert">
                  {state.message}
                </p>
              ) : null}
            </div>
            <button type="submit" className="btn btn-primary sa-continue" disabled={pending}>
              Continue <Arrow />
            </button>
          </form>
        )}
        <p className="help sa-gate-help">No code? Ask {props.chairName} to send it again.</p>
      </div>
    </main>
  );
}

type Values = { talks: SelfTalk[]; resources: SelfResource[]; videoLink: string; note: string };

/**
 * Step 2: the speaker's own page. Design file: SpeakerAccess.dc.html.
 * "Save for later" keeps their work; "Send to <chair>" sends it for the
 * chair to approve. Nothing here reaches the page before that.
 */
export function SpeakerOwnPage(props: { view: SelfView }) {
  const { view } = props;
  const router = useRouter();
  const start: Values = { talks: view.talks, resources: view.resources, videoLink: view.videoLink, note: view.note };
  const [values, setValues] = useState<Values>(start);
  const [saved, setSaved] = useState(JSON.stringify(start));
  const [state, setState] = useState<SelfState>({ ok: true });
  const [busy, startBusy] = useTransition();
  const [working, setWorking] = useState<"save" | "send" | "preview" | null>(null);
  const [upload, setUpload] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState<{ title: string; url: string } | null>(null);
  const [sent, setSent] = useState(view.status === "sent");
  const fileInput = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(values) !== saved;
  const errors = state.errors ?? {};

  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const payload = (current: Values) => ({
    talks: current.talks.map((talk) => ({ id: talk.id, title: talk.title, about: talk.about, takeaways: talk.takeaways })),
    resources: current.resources.map((resource) =>
      resource.kind === "file" ? { kind: "file", id: resource.id, title: resource.title, fileId: resource.fileId } : { kind: "link", id: resource.id, title: resource.title, url: resource.url },
    ),
    videoLink: current.videoLink,
    note: current.note,
  });

  function run(kind: "save" | "send" | "preview") {
    setWorking(kind);
    startBusy(async () => {
      const sending = values;
      const result = await saveSelfAction(view.slug, payload(sending), kind === "send");
      setWorking(null);
      setState(result);
      if (!result.ok) return;
      setSaved(JSON.stringify(sending));
      if (kind === "send") setSent(true);
      if (kind === "preview") router.push(`${speakerEditPath(view.slug)}/preview`);
    });
  }

  const setTalk = (index: number, change: Partial<SelfTalk>) =>
    setValues((before) => ({ ...before, talks: before.talks.map((talk, at) => (at === index ? { ...talk, ...change } : talk)) }));

  return (
    <main className="sa-page" id="main">
      <div className="sa-head">
        <div className="ss-min">
          <h1 className="sa-title">Welcome, {view.firstName || view.name}</h1>
          <p className="sa-lead">
            {view.chairName} has set up a page for your talk at {view.groupName}
            {view.date ? (
              <>
                {" "}
                on <strong>{view.date}</strong>
              </>
            ) : null}
            . Add whatever you would like members to know. Fill in as much or as little as you like.
          </p>
        </div>
        <div className="ss-head-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => run("save")}>
            {working === "save" ? "Saving" : "Save for later"}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run("send")}>
            {working === "send" ? "Sending" : `Send to ${view.chairFirst}`}
          </button>
        </div>
      </div>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>
      {sent && !state.message ? (
        <p className="note" data-testid="sent-note">
          You sent your details to {view.chairFirst}. You can still change them and send them again.
        </p>
      ) : null}

      <div className="ss-cols sa-cols">
        <div className="col col-main">
          <section className="card" aria-labelledby="k1-h">
            <div className="ss-card-head">
              <div className="ss-min">
                <h2 className="h2" id="k1-h">
                  1. Your talks
                </h2>
                <p className="help">Tell members what each talk covers and what they will take away.</p>
              </div>
              <button
                type="button"
                className="btn"
                disabled={values.talks.length >= MAX_TALKS}
                onClick={() => setValues((before) => ({ ...before, talks: [...before.talks, { id: newPartId(), title: "", about: "", takeaways: ["", "", ""] }] }))}
              >
                <Plus /> Add another talk
              </button>
            </div>
            <div className="sa-talks">
              {values.talks.length === 0 ? <div className="note">No talks yet. Choose Add another talk to add one.</div> : null}
              {values.talks.map((talk, index) => (
                <div className="sa-talk" key={talk.id}>
                  <div className="ss-fields sa-talk-fields">
                    <div className="ss-wide">
                      <label className="lbl" htmlFor={`sk-t${index + 1}`}>
                        Talk title
                      </label>
                      <input
                        id={`sk-t${index + 1}`}
                        className="field"
                        type="text"
                        maxLength={200}
                        value={talk.title}
                        onChange={(event) => setTalk(index, { title: event.target.value })}
                        aria-invalid={errors[`talks.${index}.title`] ? true : undefined}
                      />
                    </div>
                    <div className="ss-wide">
                      <label className="lbl" htmlFor={`sk-s${index + 1}`}>
                        What this talk covers
                      </label>
                      <textarea
                        id={`sk-s${index + 1}`}
                        className="field ss-area"
                        rows={3}
                        maxLength={4000}
                        placeholder="The problem it takes on and how the session runs"
                        value={talk.about}
                        onChange={(event) => setTalk(index, { about: event.target.value })}
                      />
                    </div>
                    <div className="ss-wide">
                      <div className="lbl">What members will take away</div>
                      <div className="ss-takeaways">
                        {Array.from({ length: TAKEAWAYS }, (_, at) => (
                          <input
                            key={at}
                            className="field"
                            type="text"
                            maxLength={300}
                            aria-label={`Takeaway ${at + 1} for talk ${index + 1}`}
                            placeholder={["First takeaway", "Second takeaway", "Third takeaway"][at]}
                            value={talk.takeaways[at] ?? ""}
                            onChange={(event) => {
                              const takeaways = [...talk.takeaways, "", "", ""].slice(0, TAKEAWAYS);
                              takeaways[at] = event.target.value;
                              setTalk(index, { takeaways });
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card" aria-labelledby="k2-h">
            <div className="ss-card-head">
              <div className="ss-min">
                <h2 className="h2" id="k2-h">
                  2. Resources for the group
                </h2>
                <p className="help">Slides, handouts and links. Members get them after the meeting.</p>
              </div>
              <div className="ss-buttons">
                <button type="button" className="btn" disabled={busy || values.resources.length >= MAX_RESOURCES} onClick={() => fileInput.current?.click()}>
                  <Upload /> Upload a file
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Choose a file"
                  accept=".pdf,.pptx,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (!file) return;
                    const data = new FormData();
                    data.set("file", file);
                    setUpload({ ok: true, text: "Uploading." });
                    startBusy(async () => {
                      const result = await uploadSelfFileAction(view.slug, data);
                      if (!result.ok) {
                        setUpload({ ok: false, text: result.message });
                        return;
                      }
                      setValues((before) => ({ ...before, resources: [...before.resources, { ...result.resource, id: newPartId() }] }));
                      setUpload({ ok: true, text: `${result.resource.title} added. Save or send to keep it.` });
                    });
                  }}
                />
                <button type="button" className="btn" disabled={values.resources.length >= MAX_RESOURCES} onClick={() => setAdding({ title: "", url: "" })}>
                  <Plus /> Add a link
                </button>
              </div>
            </div>
            <p role={upload && !upload.ok ? "alert" : "status"} className={upload ? (upload.ok ? "help" : "form-error") : "sr-only"}>
              {upload?.text ?? ""}
            </p>
            {values.resources.length > 0 ? (
              <div className="t-scroll">
                <table className="t" style={{ minWidth: 420 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "62%" }}>
                        Resource
                      </th>
                      <th scope="col" style={{ width: "24%" }}>
                        Type
                      </th>
                      <th scope="col" style={{ width: "14%", textAlign: "right" }}>
                        Remove
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.resources.map((resource, index) => (
                      <tr key={resource.id}>
                        <th scope="row">
                          <div className="row-title">{resource.title}</div>
                          {errors[`resources.${index}.url`] ? <p className="form-error">{errors[`resources.${index}.url`]}</p> : null}
                        </th>
                        <td>
                          <div className="ss-cell">{resource.typeLabel}</div>
                        </td>
                        <td>
                          <div className="ss-actions">
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Remove ${resource.title}`}
                              onClick={() => setValues((before) => ({ ...before, resources: before.resources.filter((_, at) => at !== index) }))}
                            >
                              <Cross />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="note">Nothing added yet.</div>
            )}
          </section>

          <section className="card" aria-labelledby="k3-h">
            <h2 className="h2" id="k3-h">
              3. A video, if you have one
            </h2>
            <div className="ss-fields">
              <div className="ss-wide">
                <label className="lbl" htmlFor="sk-video">
                  YouTube or Vimeo link
                </label>
                <input
                  id="sk-video"
                  className="field"
                  type="url"
                  maxLength={2000}
                  placeholder="Paste the link"
                  value={values.videoLink}
                  onChange={(event) => setValues((before) => ({ ...before, videoLink: event.target.value }))}
                />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="k4-h">
            <h2 className="h2" id="k4-h">
              4. Anything to correct?
            </h2>
            <p className="help">Your name, title, bio and photo were added by your chair. Say here if anything should change.</p>
            <div className="ss-fields">
              <div className="ss-wide">
                <label className="lbl" htmlFor="sk-note">
                  Note to your chair
                </label>
                <textarea
                  id="sk-note"
                  className="field ss-area"
                  rows={3}
                  maxLength={3000}
                  value={values.note}
                  onChange={(event) => setValues((before) => ({ ...before, note: event.target.value }))}
                />
              </div>
            </div>
          </section>
        </div>

        <div className="col sa-side">
          <section className="card" aria-labelledby="k5-h">
            <h2 className="h2" id="k5-h">
              Your page
            </h2>
            <p className="help">See the page as members and guests will.</p>
            <div className="ss-gap">
              <a
                href={`${speakerEditPath(view.slug)}/preview`}
                className="btn"
                onClick={(event) => {
                  // What is on the screen is kept first, so the preview shows it.
                  if (!dirty) return;
                  event.preventDefault();
                  run("preview");
                }}
              >
                <Eye /> {working === "preview" ? "Opening the preview" : "Preview my page"}
              </a>
            </div>
          </section>

          <section className="card" aria-labelledby="k6-h">
            <h2 className="h2" id="k6-h">
              What happens next
            </h2>
            <ol className="sa-next">
              <li>
                <span className="sa-next-number">1</span>
                <span>You send your details to {view.chairFirst}.</span>
              </li>
              <li>
                <span className="sa-next-number">2</span>
                <span>{view.chairFirst} reviews them. Nothing shows on the page before that.</span>
              </li>
              <li>
                <span className="sa-next-number">3</span>
                <span>Your page goes live and is shared with the group.</span>
              </li>
            </ol>
          </section>
        </div>
      </div>

      <Sheet open={adding !== null} title="Add a link" onClose={() => setAdding(null)}>
        {adding ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const url = adding.url.trim();
              if (!url) return;
              setValues((before) => ({
                ...before,
                resources: [...before.resources, { id: newPartId(), title: adding.title.trim() || url, typeLabel: "Link", kind: "link", fileId: null, url }],
              }));
              setAdding(null);
            }}
          >
            <div className="ss-fields">
              <div className="ss-wide">
                <label className="lbl" htmlFor="sk-link-title">
                  Name
                </label>
                <input id="sk-link-title" className="field" type="text" maxLength={200} value={adding.title} onChange={(event) => setAdding({ ...adding, title: event.target.value })} />
              </div>
              <div className="ss-wide">
                <label className="lbl" htmlFor="sk-link-url">
                  Link
                </label>
                <input id="sk-link-url" className="field" type="url" maxLength={500} placeholder="https://" value={adding.url} onChange={(event) => setAdding({ ...adding, url: event.target.value })} />
              </div>
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setAdding(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={!adding.url.trim()}>
                Add the link
              </button>
            </div>
          </form>
        ) : null}
      </Sheet>
    </main>
  );
}
