"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { freePageName } from "@/features/chair-page/rules";
import { formatStamp } from "@/features/time/zones";
import { Switch } from "@/ui/Switch";
import {
  approveSubmissionAction,
  attachMeetingAction,
  detachAction,
  discardSubmissionAction,
  newMembersKeyAction,
  publishSpeakerAction,
  saveSpeakerAction,
  setAttachmentTalkAction,
  setSpeakerAccessAction,
  setSpeakerCodeAction,
  emailSpeakerLinkAction,
  unpublishSpeakerAction,
  uploadSpeakerFileAction,
  type SpeakerState,
} from "./actions";
import { CopyField, Cross, Eye, Pencil, Plus, Sheet, SwitchRow, Upload } from "./parts";
import {
  defaultVideoHeading,
  MAX_PREWORK,
  MAX_RECAP_PHOTOS,
  MAX_RESOURCES,
  MAX_TALKS,
  newPartId,
  RESOURCE_TYPE_LABEL,
  TAKEAWAYS,
  type ResourceType,
  type SpeakerInput,
  type SubmissionPart,
  type TalkInput,
} from "./rules";
import type { AttachmentRow, MeetingChoice, SpeakerSetup } from "./store";

/* eslint-disable @next/next/no-img-element */

type Chair = { memberId: string; name: string };

type Props = {
  slug: string;
  /** The site's address, shown before the page name. */
  address: string;
  /** The site's address with its scheme, for links to its pages. */
  siteOrigin: string;
  setup: SpeakerSetup;
  start: SpeakerInput;
  /** The type of each file resource already on the page, by resource id. */
  resourceTypes: Record<string, ResourceType>;
  meetings: MeetingChoice[];
  chairs: Chair[];
  takenSlugs: string[];
  /** Speaker pre-work is switched on for the site. */
  preworkOn: boolean;
  timeZone: string;
};

type EditorResource = SpeakerInput["resources"][number] & { typeLabel: string };

const PART_NAME: Record<SubmissionPart, string> = { talks: "Talks", resources: "Resources", video: "Video", note: "Note to you" };

const emptyTalk = (): TalkInput => ({ id: newPartId(), title: "", summary: "", about: "", takeaways: ["", "", ""], bestFor: "" });

/**
 * One speaker being edited. Design file: SpeakerSetup.dc.html, below
 * "Your speakers".
 *
 * The page's content is a draft: "Save draft" keeps it, "Preview page"
 * shows it, "Publish" makes it what visitors see. Files are kept as soon
 * as they are uploaded and join the page when it is saved. Attachments,
 * speaker access and the members' link change at once: they are not page
 * content.
 */
export function SpeakerEditor(props: Props) {
  const router = useRouter();
  const { setup, slug } = props;
  const initial = useMemo(
    () => ({
      ...props.start,
      resources: props.start.resources.map((resource) => ({
        ...resource,
        typeLabel: resource.kind === "link" ? "Link" : RESOURCE_TYPE_LABEL[props.resourceTypes[resource.id] ?? "pdf"],
      })),
      talks: props.start.talks.map((talk) => ({ ...talk, takeaways: [...talk.takeaways, "", "", ""].slice(0, TAKEAWAYS) })),
    }),
    [props.start, props.resourceTypes],
  );
  const [values, setValues] = useState<Omit<SpeakerInput, "resources"> & { resources: EditorResource[] }>(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [photoUrl, setPhotoUrl] = useState(setup.draft.photo?.url ?? null);
  const [recapPhotos, setRecapPhotos] = useState(setup.draft.recapPhotos);
  const [status, setStatus] = useState(setup.status);
  const [liveSlug, setLiveSlug] = useState(setup.liveSlug);
  const [unpublished, setUnpublished] = useState(setup.hasChanges);
  const [state, setState] = useState<SpeakerState>({ ok: true });
  const [busy, startBusy] = useTransition();
  const [working, setWorking] = useState<"save" | "preview" | "publish" | null>(null);
  const [talkEdit, setTalkEdit] = useState<{ index: number | null; talk: TalkInput } | null>(null);
  const [linkEdit, setLinkEdit] = useState<{ index: number | null; title: string; url: string; kind: "file" | "link" } | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [notes, setNotes] = useState<Record<string, { ok: boolean; text: string } | null>>({});
  const [membersKey, setMembersKey] = useState(setup.membersKey);
  const [code, setCode] = useState("");
  const [speakerEmail, setSpeakerEmail] = useState(setup.access.emailedTo);
  const fileInput = useRef<HTMLInputElement>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const recapInput = useRef<HTMLInputElement>(null);

  const current = JSON.stringify({ ...values });
  const dirty = current !== saved;
  const errors = state.errors ?? {};
  const taken = useMemo(() => new Set(props.takenSlugs), [props.takenSlugs]);

  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const set = <K extends keyof typeof values>(name: K, value: (typeof values)[K]) => setValues((before) => ({ ...before, [name]: value }));
  const note = (key: string, ok: boolean, text: string) => setNotes((all) => ({ ...all, [key]: { ok, text } }));
  const noteLine = (name: string) => (
    <p role={notes[name] && !notes[name]!.ok ? "alert" : "status"} className={notes[name] ? (notes[name]!.ok ? "help" : "form-error") : "sr-only"}>
      {notes[name]?.text ?? ""}
    </p>
  );
  const errorLine = (key: string, elementId: string) =>
    errors[key] ? (
      <p className="form-error" id={elementId}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: string, elementId: string) => ({
    "aria-invalid": errors[key] ? (true as const) : undefined,
    "aria-describedby": errors[key] ? elementId : undefined,
  });

  function run(kind: "save" | "preview" | "publish") {
    setWorking(kind);
    startBusy(async () => {
      const sending = values;
      const result = kind === "publish" ? await publishSpeakerAction(slug, setup.id, sending) : await saveSpeakerAction(slug, setup.id, sending);
      setWorking(null);
      setState(result);
      if (!result.ok) {
        // A refused publish still saved the draft when the fields were sound.
        if (result.id) setSaved(JSON.stringify(sending));
        return;
      }
      setSaved(JSON.stringify(sending));
      if (kind === "publish" && result.publishedSlug) {
        setStatus("published");
        setLiveSlug(result.publishedSlug);
        setUnpublished(false);
      } else if (status === "published") setUnpublished(true);
      router.refresh();
      if (kind === "preview") router.push(`/preview/${slug}/speakers/${setup.id}`);
    });
  }

  function preview() {
    if (!dirty) router.push(`/preview/${slug}/speakers/${setup.id}`);
    else run("preview");
  }

  async function upload(kind: "photo" | "resource" | "recap", file: File | undefined): Promise<void> {
    if (!file) return;
    const data = new FormData();
    data.set("kind", kind);
    data.set("file", file);
    note(kind, true, "Uploading.");
    const result = await uploadSpeakerFileAction(slug, data);
    if (!result.ok || !result.file) {
      note(kind, false, result.message ?? "That file could not be uploaded. Try again.");
      return;
    }
    const uploaded = result.file;
    if (kind === "photo") {
      set("photoFileId", uploaded.fileId);
      setPhotoUrl(uploaded.url);
      note(kind, true, "Photo added. Save to keep it on the page.");
    } else if (kind === "recap") {
      setRecapPhotos((before) => [...before, { fileId: uploaded.fileId, url: uploaded.url }].slice(0, MAX_RECAP_PHOTOS));
      set("recapPhotoFileIds", [...values.recapPhotoFileIds, uploaded.fileId].slice(0, MAX_RECAP_PHOTOS));
      note(kind, true, "Photo added. Save to keep it on the page.");
    } else {
      set("resources", [
        ...values.resources,
        { kind: "file", id: newPartId(), title: uploaded.title, fileId: uploaded.fileId, addedBy: "chair", typeLabel: RESOURCE_TYPE_LABEL[uploaded.type] },
      ]);
      note(kind, true, `${uploaded.title} added. Save to keep it on the page.`);
    }
  }

  const immediate = (key: string, work: () => Promise<SpeakerState>, after?: (result: SpeakerState) => void) =>
    startBusy(async () => {
      const result = await work();
      note(key, result.ok, result.message ?? (result.ok ? "Saved." : "That could not be saved. Try again."));
      if (result.ok) {
        after?.(result);
        router.refresh();
      }
    });

  const talkName = (talk: TalkInput) => talk.title || "Untitled talk";
  const sendToValue = values.next.sendTo.join(",");
  const sendOptions = [
    ...props.chairs.map((chair) => ({ value: chair.memberId, label: chair.name })),
    ...(props.chairs.length > 1 ? [{ value: props.chairs.map((chair) => chair.memberId).join(","), label: props.chairs.map((chair) => chair.name).join(" and ") }] : []),
  ];
  const liveUrl = `${props.siteOrigin}/speakers/${liveSlug}`;
  const speakerLink = `${props.address}/speakers/${liveSlug}/edit`;
  const membersLink = `${props.address}/speakers/${liveSlug}?key=${membersKey}`;
  const submission = setup.submission;

  return (
    <div className="ss-editor" data-dirty={dirty ? "true" : "false"} data-status={status}>
      <div className="ss-edit-head">
        <h2 className="ss-edit-title">Editing: {values.name || "New speaker"}</h2>
        <div className="ss-head-actions">
          <button type="button" className="btn" disabled={busy} onClick={preview}>
            <Eye /> {working === "preview" ? "Opening the preview" : "Preview page"}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => run("save")}>
            {working === "save" ? "Saving" : "Save draft"}
          </button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run("publish")}>
            {working === "publish" ? "Publishing" : "Publish"}
          </button>
        </div>
      </div>
      <p className="ss-state" data-testid="speaker-state">
        {status === "published" ? (
          <>
            <span className="pill pill-ok">Published</span>{" "}
            <a href={liveUrl} target="_blank" rel="noopener">
              {props.address}/speakers/{liveSlug}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
            {unpublished || dirty ? " You have changes visitors cannot see yet. Publish to show them." : ""}{" "}
            <button
              type="button"
              className="ss-text-button"
              disabled={busy}
              onClick={() => {
                if (!window.confirm("Take this page down? Visitors can no longer open it. Your draft is kept.")) return;
                startBusy(async () => {
                  const result = await unpublishSpeakerAction(slug, setup.id);
                  setState(result);
                  if (result.ok) {
                    setStatus("draft");
                    router.refresh();
                  }
                });
              }}
            >
              Take the page down
            </button>
          </>
        ) : (
          <>
            <span className="pill pill-warn">Draft</span> Visitors cannot see this page until you publish it.
          </>
        )}
      </p>
      <div role={state.message && !state.ok ? "alert" : "status"} className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {state.message ?? ""}
      </div>

      {submission ? (
        <section className="card ss-sent" aria-labelledby="fs-h">
          <h2 className="h2" id="fs-h">
            From the speaker
          </h2>
          <p className="help">
            {values.name || "The speaker"} sent these{submission.sentAt ? ` on ${formatStamp(submission.sentAt, props.timeZone)}` : ""}. Nothing here shows on the page until you approve
            it. Approved parts go into your draft; publish to show them.
          </p>
          {dirty ? <p className="note note-warn">Save your changes first, so approving does not overwrite them.</p> : null}
          <ul className="ss-sent-list">
            {submission.parts.map((part) => (
              <li key={part}>
                <div className="ss-min">
                  <div className="ss-row-title">{PART_NAME[part]}</div>
                  <div className="ss-row-note">
                    {part === "talks"
                      ? submission.talks.map((talk) => `${talk.title}${talk.isNew ? " (new)" : " (changed)"}`).join(", ")
                      : part === "resources"
                        ? submission.resources.map((resource) => `${resource.title} (${RESOURCE_TYPE_LABEL[resource.type]})`).join(", ")
                        : part === "video"
                          ? submission.videoLink
                          : submission.note}
                  </div>
                </div>
                <div className="ss-sent-actions">
                  {part !== "note" ? (
                    <button
                      type="button"
                      className="btn btn-small"
                      disabled={busy || dirty}
                      aria-label={`Approve ${PART_NAME[part]}`}
                      onClick={() => immediate("sent", () => approveSubmissionAction(slug, setup.id, [part]), () => router.refresh())}
                    >
                      Approve
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy || dirty}
                    aria-label={`${part === "note" ? "Done with" : "Discard"} ${PART_NAME[part]}`}
                    onClick={() => immediate("sent", () => discardSubmissionAction(slug, setup.id, [part]))}
                  >
                    {part === "note" ? "Done" : "Discard"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="ss-sent-all">
            <button type="button" className="btn btn-primary" disabled={busy || dirty} onClick={() => immediate("sent", () => approveSubmissionAction(slug, setup.id, [...submission.parts]))}>
              Approve all
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy || dirty}
              onClick={() => {
                if (window.confirm("Discard everything the speaker sent? Your page stays as it is.")) immediate("sent", () => discardSubmissionAction(slug, setup.id, [...submission.parts]));
              }}
            >
              Discard all
            </button>
          </div>
          {noteLine("sent")}
        </section>
      ) : null}

      <div className="ss-cols">
        <div className="col col-main">
          {/* SECTION: speaker details */}
          <section className="card" aria-labelledby="sd-h">
            <h2 className="h2" id="sd-h">
              1. Speaker details
            </h2>
            <p className="help">Enter the basics yourself. You can take the bio and photo from the speaker&apos;s Vistage profile.</p>
            <div className="ss-fields">
              <div className="ss-half">
                <label className="lbl" htmlFor="sp-name">
                  Speaker name
                </label>
                <input id="sp-name" className="field" type="text" placeholder="Speaker name" maxLength={160} value={values.name} onChange={(event) => set("name", event.target.value)} {...invalid("name", "sp-name-error")} />
                {errorLine("name", "sp-name-error")}
              </div>
              <div className="ss-half">
                <label className="lbl" htmlFor="sp-role">
                  Title and company
                </label>
                <input id="sp-role" className="field" type="text" placeholder="Title, company" maxLength={200} value={values.role} onChange={(event) => set("role", event.target.value)} />
              </div>
              <div className="ss-wide">
                <div className="lbl">Photo</div>
                <div className="ss-photo-row">
                  <div className="ss-photo">{photoUrl ? <img src={photoUrl} alt={`Photo of ${values.name || "the speaker"}`} /> : <div className="ss-photo-empty">Photo</div>}</div>
                  <button type="button" className="btn" onClick={() => photoInput.current?.click()}>
                    <Upload /> Upload a photo
                  </button>
                  <input
                    ref={photoInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Choose a photo"
                    onChange={(event) => {
                      void upload("photo", event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  {photoUrl ? (
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        set("photoFileId", null);
                        setPhotoUrl(null);
                      }}
                    >
                      Remove photo
                    </button>
                  ) : null}
                  <span className="ss-photo-note">A head-and-shoulders photo, at least 800 pixels wide.</span>
                </div>
                {noteLine("photo")}
              </div>
              <div className="ss-wide">
                <label className="lbl" htmlFor="sp-bio">
                  About the speaker
                </label>
                <textarea
                  id="sp-bio"
                  className="field ss-area"
                  rows={4}
                  maxLength={6000}
                  placeholder="The speaker's background and why they are worth hearing"
                  value={values.about}
                  onChange={(event) => set("about", event.target.value)}
                />
              </div>
              {(
                [
                  ["website", "sp-web", "Website"],
                  ["linkedin", "sp-li", "LinkedIn"],
                  ["bookLink", "sp-book", "Book or other link"],
                ] as const
              ).map(([name, id, label]) => (
                <div className="ss-third" key={name}>
                  <label className="lbl" htmlFor={id}>
                    {label}
                  </label>
                  <input id={id} className="field" type="url" placeholder="https://" maxLength={500} value={values[name]} onChange={(event) => set(name, event.target.value)} {...invalid(name, `${id}-error`)} />
                  {errorLine(name, `${id}-error`)}
                </div>
              ))}
            </div>
          </section>

          {/* SECTION: talks */}
          <section className="card" aria-labelledby="tk-h">
            <div className="ss-card-head">
              <div className="ss-min">
                <h2 className="h2" id="tk-h">
                  2. Talks
                </h2>
                <p className="help">A speaker can give more than one talk. Add each one here, then pick the talk when you attach the speaker to a meeting or event.</p>
              </div>
              <button type="button" className="btn" disabled={values.talks.length >= MAX_TALKS} onClick={() => setTalkEdit({ index: null, talk: emptyTalk() })}>
                <Plus /> Add a talk
              </button>
            </div>
            {errorLine("talks", "tk-error")}
            {values.talks.length === 0 ? (
              <div className="note">No talks yet. Add the talk the speaker gives.</div>
            ) : (
              <div className="t-scroll">
                <table className="t" style={{ minWidth: 620 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "40%" }}>
                        Talk
                      </th>
                      <th scope="col" style={{ width: "20%" }}>
                        Best for
                      </th>
                      <th scope="col" style={{ width: "26%" }}>
                        Used at
                      </th>
                      <th scope="col" style={{ width: "14%", textAlign: "right" }}>
                        Edit
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.talks.map((talk, index) => (
                      <tr key={talk.id}>
                        <th scope="row">
                          <div>
                            <div className="row-title">{talkName(talk)}</div>
                            {talk.summary ? <div className="ss-cell ss-clamp">{talk.summary}</div> : null}
                            {errors[`talks.${index}`] ? <p className="form-error">{errors[`talks.${index}`]}</p> : null}
                          </div>
                        </th>
                        <td>
                          <div className="ss-cell">{talk.bestFor || "Not set"}</div>
                        </td>
                        <td>
                          <div className="cell-text">{setup.usedAt[talk.id] ?? "Not used yet"}</div>
                        </td>
                        <td>
                          <div className="ss-actions">
                            <button type="button" className="iconbtn" aria-label={`Edit ${talkName(talk)}`} onClick={() => setTalkEdit({ index, talk: { ...talk, takeaways: [...talk.takeaways] } })}>
                              <Pencil />
                            </button>
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Remove ${talkName(talk)}`}
                              onClick={() => {
                                if (window.confirm(`Remove "${talkName(talk)}" from this speaker? Meetings that use it show the first talk instead.`)) {
                                  set(
                                    "talks",
                                    values.talks.filter((_, at) => at !== index),
                                  );
                                }
                              }}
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
            )}
          </section>

          {/* SECTION: video */}
          <section className="card" aria-labelledby="vd-h">
            <div className="ss-switch-head">
              <Switch
                label="Show a video"
                checked={values.showVideo}
                onChange={async (next) => {
                  set("showVideo", next);
                  return { ok: true };
                }}
              />
              <div className="ss-min">
                <h2 className="h2" id="vd-h">
                  3. Video
                </h2>
                <p className="help ss-help-tight">An interview you recorded with the speaker, or one of their own videos. Leave it off if there is none.</p>
              </div>
            </div>
            {values.showVideo ? (
              <div className="ss-fields">
                <div className="ss-video-link">
                  <label className="lbl" htmlFor="sp-vurl">
                    YouTube or Vimeo link
                  </label>
                  <input
                    id="sp-vurl"
                    className="field"
                    type="url"
                    placeholder="Paste the link to the video"
                    maxLength={2000}
                    value={values.videoLink}
                    onChange={(event) => set("videoLink", event.target.value)}
                    {...invalid("videoLink", "sp-vurl-error")}
                  />
                  {errorLine("videoLink", "sp-vurl-error")}
                </div>
                <div className="ss-video-title">
                  <label className="lbl" htmlFor="sp-vtitle">
                    Heading above the video
                  </label>
                  <input
                    id="sp-vtitle"
                    className="field"
                    type="text"
                    maxLength={200}
                    placeholder={defaultVideoHeading(values.name)}
                    value={values.videoHeading}
                    onChange={(event) => set("videoHeading", event.target.value)}
                  />
                </div>
              </div>
            ) : null}
          </section>

          {/* SECTION: resources */}
          <section className="card" aria-labelledby="rs-h">
            <div className="ss-card-head">
              <div className="ss-min">
                <h2 className="h2" id="rs-h">
                  4. Resources from the speaker
                </h2>
                <p className="help">Slides, handouts and links the speaker provides for the group.</p>
              </div>
              <div className="ss-buttons">
                <button type="button" className="btn" disabled={values.resources.length >= MAX_RESOURCES} onClick={() => fileInput.current?.click()}>
                  <Upload /> Upload a file
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept=".pdf,.pptx,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  className="sr-only"
                  tabIndex={-1}
                  aria-label="Choose a file"
                  onChange={(event) => {
                    void upload("resource", event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button type="button" className="btn" disabled={values.resources.length >= MAX_RESOURCES} onClick={() => setLinkEdit({ index: null, title: "", url: "", kind: "link" })}>
                  <Plus /> Add a link
                </button>
              </div>
            </div>
            {noteLine("resource")}
            {values.resources.length === 0 ? (
              <div className="note">No resources yet. Upload a PDF, PowerPoint, Word or Excel file, or add a link.</div>
            ) : (
              <div className="t-scroll">
                <table className="t" style={{ minWidth: 560 }}>
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "46%" }}>
                        Resource
                      </th>
                      <th scope="col" style={{ width: "14%" }}>
                        Type
                      </th>
                      <th scope="col" style={{ width: "26%" }}>
                        Added by
                      </th>
                      <th scope="col" style={{ width: "14%", textAlign: "right" }}>
                        Edit
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.resources.map((resource, index) => (
                      <tr key={resource.id}>
                        <th scope="row">
                          <div className="row-title">{resource.title || "Untitled"}</div>
                          {errors[`resources.${index}.url`] ? <p className="form-error">{errors[`resources.${index}.url`]}</p> : null}
                        </th>
                        <td>
                          <div className="ss-cell">{resource.typeLabel}</div>
                        </td>
                        <td>
                          <div className="ss-cell">{resource.addedBy === "speaker" ? "Speaker" : "You"}</div>
                        </td>
                        <td>
                          <div className="ss-actions">
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Edit ${resource.title || "Untitled"}`}
                              onClick={() => setLinkEdit({ index, title: resource.title, url: resource.kind === "link" ? resource.url : "", kind: resource.kind })}
                            >
                              <Pencil />
                            </button>
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Remove ${resource.title || "Untitled"}`}
                              onClick={() =>
                                set(
                                  "resources",
                                  values.resources.filter((_, at) => at !== index),
                                )
                              }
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
            )}
            <h3 className="ss-h3">Who can open them</h3>
            <SwitchRow
              label="Group members only"
              note="Members open resources with a private link you send them. Other visitors see that resources are for members."
              checked={values.membersOnly}
              onChange={(next) => {
                set("membersOnly", next);
                return { ok: true };
              }}
            />
            <SwitchRow
              last
              label="Release only after the meeting"
              note="Resources stay closed until the meeting date has passed."
              checked={values.afterMeeting}
              onChange={(next) => {
                set("afterMeeting", next);
                return { ok: true };
              }}
            />
            {values.membersOnly ? (
              <>
                <CopyField id="r-link" label="Private link for members" value={membersLink} button="Copy link" wide />
                <div className="ss-key-row">
                  <button
                    type="button"
                    className="ss-text-button"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm("Make a new private link? The link you sent before stops opening members-only resources.")) return;
                      immediate("key", () => newMembersKeyAction(slug, setup.id), (result) => {
                        const next = (result as { key?: string }).key;
                        if (next) setMembersKey(next);
                      });
                    }}
                  >
                    Make a new private link
                  </button>
                  {noteLine("key")}
                </div>
              </>
            ) : null}
          </section>

          {/* Not drawn: the recap and photos that "Keep the page up after the meeting" promises. */}
          {values.options.keepUp ? (
            <section className="card" aria-labelledby="ft-h">
              <h2 className="h2" id="ft-h">
                From the meeting
              </h2>
              <p className="help">Shown on the page once the meeting is over: a short recap and a few photos.</p>
              <div className="ss-fields">
                <div className="ss-wide">
                  <label className="lbl" htmlFor="sp-recap">
                    Your recap
                  </label>
                  <textarea
                    id="sp-recap"
                    className="field ss-area"
                    rows={4}
                    maxLength={3000}
                    placeholder="What the group worked on with the speaker, and what members said they would do differently"
                    value={values.recap}
                    onChange={(event) => set("recap", event.target.value)}
                  />
                </div>
                <div className="ss-wide">
                  <div className="lbl">Meeting photos</div>
                  {recapPhotos.length > 0 ? (
                    <ul className="ss-recap-photos">
                      {recapPhotos.map((photo, index) => (
                        <li key={photo.fileId}>
                          <img src={photo.url} alt={`Meeting photo ${index + 1}`} />
                          <button
                            type="button"
                            className="iconbtn"
                            aria-label={`Remove meeting photo ${index + 1}`}
                            onClick={() => {
                              setRecapPhotos((before) => before.filter((candidate) => candidate.fileId !== photo.fileId));
                              set(
                                "recapPhotoFileIds",
                                values.recapPhotoFileIds.filter((id) => id !== photo.fileId),
                              );
                            }}
                          >
                            <Cross />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  <button type="button" className="btn" disabled={recapPhotos.length >= MAX_RECAP_PHOTOS} onClick={() => recapInput.current?.click()}>
                    <Upload /> Upload a photo
                  </button>
                  <input
                    ref={recapInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label="Choose a meeting photo"
                    onChange={(event) => {
                      void upload("recap", event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  {noteLine("recap")}
                </div>
              </div>
            </section>
          ) : null}

          {/* Shown only while Speaker pre-work is switched on for the site. */}
          {props.preworkOn ? (
            <section className="card" aria-labelledby="pw-h">
              <div className="ss-card-head">
                <div className="ss-min">
                  <h2 className="h2" id="pw-h">
                    Before the meeting
                  </h2>
                  <p className="help">For members of the group: what to think about, read or bring. Shown until the meeting.</p>
                </div>
                <button type="button" className="btn" disabled={values.prework.length >= MAX_PREWORK} onClick={() => set("prework", [...values.prework, ""])}>
                  <Plus /> Add an item
                </button>
              </div>
              {values.prework.length === 0 ? <div className="note">No items yet. The section shows once you add one.</div> : null}
              <ol className="ss-prework">
                {values.prework.map((item, index) => (
                  <li key={index}>
                    <span className="ss-prework-number" aria-hidden="true">
                      {index + 1}.
                    </span>
                    <input
                      className="field"
                      type="text"
                      maxLength={300}
                      aria-label={`Item ${index + 1}`}
                      value={item}
                      onChange={(event) =>
                        set(
                          "prework",
                          values.prework.map((candidate, at) => (at === index ? event.target.value : candidate)),
                        )
                      }
                    />
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label={`Remove item ${index + 1}`}
                      onClick={() =>
                        set(
                          "prework",
                          values.prework.filter((_, at) => at !== index),
                        )
                      }
                    >
                      <Cross />
                    </button>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}
        </div>

        <div className="col col-side">
          {/* SECTION: attached to */}
          <section className="card" aria-labelledby="at-h">
            <h2 className="h2" id="at-h">
              Attached to
            </h2>
            <p className="help">The page shows the next date on this list. Each meeting or event page gets a Meet the speaker block.</p>
            {setup.attachments.length === 0 ? (
              <div className="note">Not attached to a meeting yet.</div>
            ) : (
              <div className="t-scroll ss-attached">
                <table className="t">
                  <thead>
                    <tr>
                      <th scope="col" style={{ width: "48%" }}>
                        Meeting or event
                      </th>
                      <th scope="col" style={{ width: "38%" }}>
                        Talk
                      </th>
                      <th scope="col" style={{ width: "14%", textAlign: "right" }}>
                        Detach
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {setup.attachments.map((attachment: AttachmentRow) => (
                      <tr key={attachment.id}>
                        <th scope="row">
                          <div>
                            <div className="row-title">{attachment.title}</div>
                            <div className="ss-cell">{attachment.detail}</div>
                          </div>
                        </th>
                        <td>
                          <select
                            className="field ss-select-small"
                            aria-label={`Talk for ${attachment.title}`}
                            value={attachment.talkId ?? ""}
                            disabled={busy || values.talks.length === 0}
                            onChange={(event) => immediate("attach", () => setAttachmentTalkAction(slug, attachment.id, event.target.value))}
                          >
                            {values.talks.length === 0 ? <option value="">No talks yet</option> : null}
                            {values.talks.map((talk) => (
                              <option key={talk.id} value={talk.id}>
                                {talkName(talk)}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div className="ss-actions">
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Detach from ${attachment.title}`}
                              disabled={busy}
                              onClick={() => immediate("attach", () => detachAction(slug, attachment.id))}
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
            )}
            <button type="button" className="btn ss-attach" onClick={() => setAttaching(true)}>
              <Plus /> Attach to a meeting or event
            </button>
            {noteLine("attach")}
          </section>

          {/* SECTION: speaker access */}
          <section className="card" aria-labelledby="sa-h">
            <div className="ss-switch-head">
              <Switch
                label="Let the speaker add to this page"
                checked={setup.access.on}
                onChange={async (next) => {
                  const result = await setSpeakerAccessAction(slug, setup.id, next);
                  if (result.ok) router.refresh();
                  return result.ok ? { ok: true } : { ok: false, message: result.message ?? "That could not be saved. Try again." };
                }}
              />
              <div className="ss-min">
                <h2 className="h2" id="sa-h">
                  Speaker access
                </h2>
                <p className="help ss-help-tight">
                  {setup.access.on ? "On. The speaker can add details about their talks with a link and a code you set." : "Off. Only you and your team can edit this page."}
                </p>
              </div>
            </div>
            {setup.access.on ? (
              <div className="ss-access">
                <form
                  noValidate
                  onSubmit={(event) => {
                    event.preventDefault();
                    immediate("code", () => setSpeakerCodeAction(slug, setup.id, code), () => setCode(""));
                  }}
                >
                  <label className="lbl" htmlFor="sa-code">
                    Access code
                  </label>
                  <div className="ss-code-row">
                    <input
                      id="sa-code"
                      className="field"
                      type="text"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      maxLength={64}
                      placeholder={setup.access.hasCode ? "Type a new code to change it" : "Set a code for this speaker"}
                      value={code}
                      onChange={(event) => setCode(event.target.value)}
                      aria-describedby="sa-code-help"
                    />
                    <button type="submit" className="btn" disabled={busy || !code.trim()}>
                      Set code
                    </button>
                  </div>
                </form>
                <p className="help" id="sa-code-help">
                  You choose the code. The speaker must enter it after opening their link. Send it apart from the link, by text or phone.
                </p>
                <p className="help" data-testid="code-state">
                  {setup.access.hasCode
                    ? `A code is set${setup.access.codeSetAt ? `, since ${formatStamp(setup.access.codeSetAt, props.timeZone)}` : ""}. It stops working 30 days after the speaker's last meeting.`
                    : "No code yet. The link opens once you set one."}
                  {setup.access.lockedUntil ? ` The link is locked after too many wrong codes until ${formatStamp(setup.access.lockedUntil, props.timeZone)}.` : ""}
                </p>
                {noteLine("code")}
                <CopyField id="sa-link" label="Speaker link" value={speakerLink} button="Copy" />
                <form
                  noValidate
                  className="ss-gap"
                  onSubmit={(event) => {
                    event.preventDefault();
                    immediate("emailLink", () => emailSpeakerLinkAction(slug, setup.id, speakerEmail));
                  }}
                >
                  <label className="lbl" htmlFor="sa-email">
                    Speaker&apos;s email address
                  </label>
                  <div className="ss-code-row">
                    <input
                      id="sa-email"
                      className="field"
                      type="email"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      maxLength={254}
                      placeholder="speaker@theiremail.com"
                      value={speakerEmail}
                      onChange={(event) => setSpeakerEmail(event.target.value)}
                      aria-describedby="sa-email-help"
                    />
                    <button type="submit" className="btn" disabled={busy || !speakerEmail.trim() || !setup.access.hasCode}>
                      Email the link
                    </button>
                  </div>
                </form>
                <p className="help" id="sa-email-help">
                  We email the speaker their link in your name. The code is never in the email: send it apart, by text or phone.
                  {setup.access.hasCode ? "" : " Set a code first."}
                </p>
                {setup.access.emailedAt ? (
                  <p className="help" data-testid="link-emailed">
                    Link emailed to {setup.access.emailedTo} on {formatStamp(setup.access.emailedAt, props.timeZone)}.
                  </p>
                ) : null}
                {noteLine("emailLink")}
                <h3 className="ss-h3-small">What the speaker can add</h3>
                <ul className="ss-bullets">
                  <li>More about each talk: the summary and what members take away.</li>
                  <li>Resources for the group: files and links.</li>
                </ul>
                <p className="help ss-help-gap">
                  Nothing the speaker adds shows on the page until you approve it. You can edit every part of this page yourself, whether or not the speaker adds anything.
                </p>
                <div className="ss-gap">
                  <a href={`${props.siteOrigin}/speakers/${liveSlug}/edit`} className="btn" target="_blank" rel="noopener">
                    <Eye /> See what the speaker sees<span className="sr-only"> (opens in a new tab)</span>
                  </a>
                </div>
              </div>
            ) : null}
          </section>

          {/* SECTION: page options */}
          <section className="card" aria-labelledby="po-h">
            <h2 className="h2" id="po-h">
              Page options
            </h2>
            <p className="help">Every part below is yours to turn on or off for this speaker.</p>
            <div className="ss-rows">
              {(
                [
                  ["talks", "Other talks by this speaker", "Lists every talk above, with the one at the next meeting marked."],
                  ["links", "Speaker's own links", "Website, LinkedIn and book buttons."],
                  ["location", "Meeting location", "Off by default. Guests get the location once they are invited. Event locations always show on the event page."],
                  ["keepUp", "Keep the page up after the meeting", "The page becomes a record with your recap, photos and the resources."],
                  ["list", "Include in your Speakers list", "Shows this speaker on the Speakers page of your site, upcoming and past."],
                ] as const
              ).map(([key, label, text], index, all) => (
                <SwitchRow
                  key={key}
                  label={label}
                  note={text}
                  last={index === all.length - 1}
                  checked={values.options[key]}
                  onChange={(next) => {
                    set("options", { ...values.options, [key]: next });
                    return { ok: true };
                  }}
                />
              ))}
            </div>
          </section>

          {/* SECTION: next step for visitors */}
          <section className="card" aria-labelledby="ns-h">
            <h2 className="h2" id="ns-h">
              Next step for visitors
            </h2>
            <p className="help">A guest seat starts with a CEO interview, so both buttons send the request to you. You talk first, then decide together whether to invite them.</p>
            <div className="ss-rows">
              {(
                [
                  ["seat", "Request a guest seat", "The guest form, on the speaker page. Shows while a meeting date is coming up."],
                  ["meetingLink", "Link to the meeting or event page", "A second button in the top section."],
                  ["interview", "Book a CEO interview", "Used in the header, and in place of the guest seat once the meeting is over."],
                ] as const
              ).map(([key, label, text], index, all) => (
                <SwitchRow
                  key={key}
                  label={label}
                  note={text}
                  last={index === all.length - 1}
                  checked={values.next[key]}
                  onChange={(next) => {
                    set("next", { ...values.next, [key]: next });
                    return { ok: true };
                  }}
                />
              ))}
            </div>
            <div className="ss-gap">
              <label className="lbl" htmlFor="ns-to">
                Requests go to
              </label>
              <select
                id="ns-to"
                className="field"
                value={sendOptions.some((option) => option.value === sendToValue) ? sendToValue : ""}
                onChange={(event) => set("next", { ...values.next, sendTo: event.target.value ? event.target.value.split(",") : [] })}
                {...invalid("sendTo", "ns-to-error")}
              >
                {sendOptions.some((option) => option.value === sendToValue) ? null : <option value="">Choose who gets requests</option>}
                {sendOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {errorLine("sendTo", "ns-to-error")}
            </div>
          </section>

          {/* SECTION: page address */}
          <section className="card" aria-labelledby="pa-h">
            <h2 className="h2" id="pa-h">
              Page address
            </h2>
            <div className="ss-address">
              <span>{props.address}/speakers/</span>
              <input
                className="field"
                type="text"
                aria-label="Page name"
                maxLength={60}
                value={values.slug}
                onChange={(event) => set("slug", event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
                {...invalid("slug", "pa-error")}
              />
            </div>
            {errorLine("slug", "pa-error")}
            {!errors.slug && taken.has(values.slug) ? (
              <p className="help">
                Another speaker uses that name. <button type="button" className="ss-text-button" onClick={() => set("slug", freePageName(values.slug, taken))}>Use {freePageName(values.slug, taken)}</button>
              </p>
            ) : null}
          </section>
        </div>
      </div>

      <Sheet open={talkEdit !== null} title={talkEdit?.index === null ? "Add a talk" : "Edit the talk"} onClose={() => setTalkEdit(null)}>
        {talkEdit ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const talk = { ...talkEdit.talk, title: talkEdit.talk.title.trim() };
              if (!talk.title) return;
              set("talks", talkEdit.index === null ? [...values.talks, talk] : values.talks.map((candidate, at) => (at === talkEdit.index ? talk : candidate)));
              setTalkEdit(null);
            }}
          >
            <div className="ss-fields">
              <div className="ss-wide">
                <label className="lbl" htmlFor="tk-title">
                  Talk title
                </label>
                <input
                  id="tk-title"
                  className="field"
                  type="text"
                  maxLength={200}
                  required
                  value={talkEdit.talk.title}
                  onChange={(event) => setTalkEdit({ ...talkEdit, talk: { ...talkEdit.talk, title: event.target.value } })}
                  aria-describedby="tk-title-help"
                />
                <p className="help" id="tk-title-help">
                  {talkEdit.talk.title.trim() ? "" : "A talk needs a title."}
                </p>
              </div>
              <div className="ss-wide">
                <label className="lbl" htmlFor="tk-summary">
                  In one or two sentences
                </label>
                <textarea
                  id="tk-summary"
                  className="field ss-area"
                  rows={2}
                  maxLength={400}
                  placeholder="What this talk is about and why it matters to the people in the room"
                  value={talkEdit.talk.summary}
                  onChange={(event) => setTalkEdit({ ...talkEdit, talk: { ...talkEdit.talk, summary: event.target.value } })}
                />
              </div>
              <div className="ss-wide">
                <label className="lbl" htmlFor="tk-about">
                  What this talk covers
                </label>
                <textarea
                  id="tk-about"
                  className="field ss-area"
                  rows={4}
                  maxLength={4000}
                  placeholder="The problem it takes on and how the session runs"
                  value={talkEdit.talk.about}
                  onChange={(event) => setTalkEdit({ ...talkEdit, talk: { ...talkEdit.talk, about: event.target.value } })}
                />
              </div>
              <div className="ss-wide">
                <div className="lbl">What members will take away</div>
                <div className="ss-takeaways">
                  {[0, 1, 2].map((at) => (
                    <input
                      key={at}
                      className="field"
                      type="text"
                      maxLength={300}
                      aria-label={`Takeaway ${at + 1}`}
                      value={talkEdit.talk.takeaways[at] ?? ""}
                      onChange={(event) => {
                        const takeaways = [...talkEdit.talk.takeaways, "", "", ""].slice(0, TAKEAWAYS);
                        takeaways[at] = event.target.value;
                        setTalkEdit({ ...talkEdit, talk: { ...talkEdit.talk, takeaways } });
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="ss-wide">
                <label className="lbl" htmlFor="tk-best">
                  Best for
                </label>
                <input
                  id="tk-best"
                  className="field"
                  type="text"
                  maxLength={120}
                  placeholder="Group type or audience"
                  value={talkEdit.talk.bestFor}
                  onChange={(event) => setTalkEdit({ ...talkEdit, talk: { ...talkEdit.talk, bestFor: event.target.value } })}
                />
              </div>
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setTalkEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={!talkEdit.talk.title.trim()}>
                {talkEdit.index === null ? "Add the talk" : "Done"}
              </button>
            </div>
          </form>
        ) : null}
      </Sheet>

      <Sheet open={linkEdit !== null} title={linkEdit?.index === null ? "Add a link" : "Edit the resource"} onClose={() => setLinkEdit(null)}>
        {linkEdit ? (
          <form
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const title = linkEdit.title.trim();
              const url = linkEdit.url.trim();
              if (linkEdit.kind === "link" && !url) return;
              if (linkEdit.index === null) {
                set("resources", [...values.resources, { kind: "link", id: newPartId(), title: title || url, url, addedBy: "chair", typeLabel: "Link" }]);
              } else {
                set(
                  "resources",
                  values.resources.map((resource, at) =>
                    at !== linkEdit.index ? resource : resource.kind === "link" ? { ...resource, title: title || url, url } : { ...resource, title: title || resource.title },
                  ),
                );
              }
              setLinkEdit(null);
            }}
          >
            <div className="ss-fields">
              <div className="ss-wide">
                <label className="lbl" htmlFor="rl-title">
                  Name
                </label>
                <input
                  id="rl-title"
                  className="field"
                  type="text"
                  maxLength={200}
                  placeholder="Recommended reading or tool"
                  value={linkEdit.title}
                  onChange={(event) => setLinkEdit({ ...linkEdit, title: event.target.value })}
                />
              </div>
              {linkEdit.kind === "link" ? (
                <div className="ss-wide">
                  <label className="lbl" htmlFor="rl-url">
                    Link
                  </label>
                  <input
                    id="rl-url"
                    className="field"
                    type="url"
                    maxLength={500}
                    placeholder="https://"
                    value={linkEdit.url}
                    onChange={(event) => setLinkEdit({ ...linkEdit, url: event.target.value })}
                  />
                </div>
              ) : null}
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setLinkEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={linkEdit.kind === "link" && !linkEdit.url.trim()}>
                {linkEdit.index === null ? "Add the link" : "Done"}
              </button>
            </div>
          </form>
        ) : null}
      </Sheet>

      <AttachSheet
        open={attaching}
        onClose={() => setAttaching(false)}
        meetings={props.meetings}
        talks={values.talks}
        speakerName={values.name}
        onAttach={(meetingId, talkId) => {
          const kind = props.meetings.find((choice) => choice.id === meetingId)?.kind ?? "meeting";
          immediate("attach", () => attachMeetingAction(slug, setup.id, meetingId, talkId, kind), () => setAttaching(false));
        }}
        busy={busy}
      />
    </div>
  );
}

function AttachSheet(props: {
  open: boolean;
  onClose: () => void;
  meetings: MeetingChoice[];
  talks: TalkInput[];
  speakerName: string;
  onAttach: (meetingId: string, talkId: string | null) => void;
  busy: boolean;
}) {
  const free = props.meetings.filter((meeting) => !meeting.takenBy);
  const [meeting, setMeeting] = useState("");
  const [talk, setTalk] = useState("");
  const chosenMeeting = free.some((candidate) => candidate.id === meeting) ? meeting : (free[0]?.id ?? "");
  const chosenTalk = props.talks.some((candidate) => candidate.id === talk) ? talk : (props.talks[0]?.id ?? "");
  return (
    <Sheet open={props.open} title="Attach to a meeting or event" onClose={props.onClose}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (chosenMeeting) props.onAttach(chosenMeeting, chosenTalk || null);
        }}
      >
        {props.meetings.length === 0 ? (
          <p className="note">There are no published group meeting pages or events yet. Publish one, then attach the speaker to it.</p>
        ) : (
          <div className="ss-fields">
            <div className="ss-wide">
              <label className="lbl" htmlFor="at-meeting">
                Meeting
              </label>
              <select id="at-meeting" className="field" value={chosenMeeting} onChange={(event) => setMeeting(event.target.value)}>
                {props.meetings.map((candidate) => (
                  <option key={candidate.id} value={candidate.id} disabled={Boolean(candidate.takenBy)}>
                    {candidate.label}
                    {candidate.takenBy ? ` (speaker: ${candidate.takenBy})` : ""}
                  </option>
                ))}
              </select>
              <p className="help">A meeting has one speaker. An event can have several.</p>
            </div>
            <div className="ss-wide">
              <label className="lbl" htmlFor="at-talk">
                Talk
              </label>
              <select id="at-talk" className="field" value={chosenTalk} onChange={(event) => setTalk(event.target.value)}>
                {props.talks.length === 0 ? <option value="">No talks yet</option> : null}
                {props.talks.map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    {candidate.title || "Untitled talk"}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={props.onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={props.busy || !chosenMeeting}>
            Attach
          </button>
        </div>
      </form>
    </Sheet>
  );
}
