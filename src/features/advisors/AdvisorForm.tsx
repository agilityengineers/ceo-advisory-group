"use client";

import { useRef, useState, type ReactNode } from "react";
import { Cross, Eye, Pencil, Plus, Sheet, Upload } from "@/features/speakers/parts";
import { Switch } from "@/ui/Switch";
import { saveAdvisorAction, setContactShownAction, uploadAdvisorFileAction, type AdvisorsState } from "./actions";
import { LINK_TYPES, MAX_RESOURCES, MAX_SERVICES, newPartId, RESOURCE_TYPE_LABEL, STARTING_SERVICES, type ProfileInput } from "./rules";
import { saveSelfAction, setOwnContactAction, uploadSelfFileAction, type SelfState } from "./self-actions";
import type { VisitorRow } from "./self";
import "@/features/speakers/speaker-setup.css";
import "./advisors-setup.css";

/* eslint-disable @next/next/no-img-element */

type Resource = ProfileInput["resources"][number] & { typeLabel: string };
type Values = Omit<ProfileInput, "resources"> & { resources: Resource[] };
type LinkEdit = { index: number | null; title: string; url: string; type: (typeof LINK_TYPES)[number]; kind: "file" | "link" };
type Notice = { ok: boolean; text: string } | null;

const VISITOR_ICON: Record<string, ReactNode> = {
  email: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3 7l9 6 9-6" />
    </>
  ),
  phone: (
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
  ),
  booking: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  website: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
};

export type FormMode =
  | {
      kind: "advisor";
      siteSlug: string;
      /** "Send for approval" while the chair reviews changes, else "Save and publish". */
      reviewChanges: boolean;
      advisorsChoose: boolean;
      /** The chair to ask, for the note under a locked switch. */
      chairName: string;
      hasPending: boolean;
    }
  | { kind: "chair"; siteSlug: string; advisorId: string };

/**
 * An advisor's profile, as the advisor edits it on their own dashboard
 * (AdvisorDashboard.dc.html) and as the chair edits it from Trusted
 * Advisors, in the same style. Nothing is sent until Save, except the
 * contact switch, which acts at once, and files, which are uploaded as
 * they are chosen and join the profile when it is saved.
 */
export function AdvisorForm(props: {
  mode: FormMode;
  kicker: string;
  title: string;
  previewHref: string;
  start: ProfileInput;
  professions: string[];
  /** The platform's industry list, for "Industries you serve". */
  industries: string[];
  photoUrl: string | null;
  resourceTypes: Record<string, string>;
  contactShown: boolean;
  visitorSees: VisitorRow[];
  /** Above the two columns: the chair's review of waiting changes. */
  above?: ReactNode;
  /** The side column's first card ("Your page"), and its last ("Your group"). */
  sideTop?: ReactNode;
  sideBottom?: ReactNode;
}) {
  const { mode } = props;
  const [values, setValues] = useState<Values>(() => ({
    ...props.start,
    services: [...props.start.services, ...Array(Math.max(0, STARTING_SERVICES - props.start.services.length)).fill("")],
    resources: props.start.resources.map((resource) => ({
      ...resource,
      typeLabel: resource.kind === "link" ? RESOURCE_TYPE_LABEL[resource.type] : (props.resourceTypes[resource.id] ?? "PDF"),
    })),
  }));
  const [photoUrl, setPhotoUrl] = useState(props.photoUrl);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState<Record<string, Notice>>({});
  const [busy, setBusy] = useState(false);
  const [hasPending, setHasPending] = useState(mode.kind === "advisor" ? mode.hasPending : false);
  const [linkEdit, setLinkEdit] = useState<LinkEdit | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((before) => ({ ...before, [key]: value }));
  const note = (key: string, notice: Notice) => setNotes((all) => ({ ...all, [key]: notice }));

  const saveLabel = mode.kind === "advisor" ? (mode.reviewChanges ? "Send for approval" : "Save and publish") : "Save";

  async function save() {
    setBusy(true);
    const payload: ProfileInput = {
      ...values,
      services: values.services.map((service) => service.trim()).filter(Boolean),
      resources: values.resources.map((resource) =>
        resource.kind === "link"
          ? { kind: "link", id: resource.id, title: resource.title, url: resource.url, type: resource.type }
          : { kind: "file", id: resource.id, title: resource.title, fileId: resource.fileId },
      ),
    };
    let result: AdvisorsState | SelfState;
    try {
      result = mode.kind === "advisor" ? await saveSelfAction(mode.siteSlug, payload) : await saveAdvisorAction(mode.siteSlug, mode.advisorId, payload);
    } catch {
      result = { ok: false, message: "That could not be saved. Check your connection and try again." };
    }
    setErrors(result.errors ?? {});
    note("save", { ok: result.ok, text: result.message ?? (result.ok ? "Saved." : "Not saved.") });
    if (result.ok && mode.kind === "advisor") setHasPending(!(result as SelfState).live);
    setBusy(false);
  }

  async function upload(kind: "photo" | "resource", file: File | undefined) {
    if (!file) return;
    const data = new FormData();
    data.set("kind", kind);
    data.set("file", file);
    note(kind, { ok: true, text: "Uploading." });
    const result = mode.kind === "advisor" ? await uploadSelfFileAction(mode.siteSlug, data) : await uploadAdvisorFileAction(mode.siteSlug, data);
    if (!result.ok || !result.file) {
      note(kind, { ok: false, text: result.message ?? "That file could not be uploaded. Try again." });
      return;
    }
    const uploaded = result.file;
    if (kind === "photo") {
      set("photoFileId", uploaded.fileId);
      setPhotoUrl(uploaded.url);
      note(kind, { ok: true, text: `Photo uploaded. ${saveLabel} to keep it.` });
      return;
    }
    if (values.resources.length >= MAX_RESOURCES) return;
    set("resources", [...values.resources, { kind: "file", id: newPartId(), title: uploaded.title, fileId: uploaded.fileId, typeLabel: uploaded.typeLabel }]);
    note(kind, { ok: true, text: `${uploaded.title} added. ${saveLabel} to keep it.` });
  }

  const error = (key: string) =>
    errors[key] ? (
      <p className="form-error" id={`${key.replace(/\./g, "-")}-error`}>
        {errors[key]}
      </p>
    ) : null;
  const invalid = (key: string) => (errors[key] ? { "aria-invalid": true as const, "aria-describedby": `${key.replace(/\./g, "-")}-error` } : {});
  const status = (key: string) => {
    const notice = notes[key] ?? null;
    return (
      <p role={notice && !notice.ok ? "alert" : "status"} className={notice ? (notice.ok ? "help" : "form-error") : "sr-only"}>
        {notice?.text ?? ""}
      </p>
    );
  };

  const professions = values.profession && !props.professions.includes(values.profession) ? [values.profession, ...props.professions] : props.professions;
  // An industry the profile already has stays offered, even after the list changed.
  const industryChoices = [...props.industries, ...(values.industries ?? []).filter((name) => !props.industries.includes(name))];
  const choiceLocked = mode.kind === "advisor" && !mode.advisorsChoose;
  const contactNote = props.contactShown ? "On. Visitors see your details and can contact you directly." : "Off. Visitors see them blurred and ask for an introduction.";
  const sees = props.visitorSees;
  const seesHidden = sees.some((row) => row.hidden);

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.kicker}</div>
          <h1 className="page-title">{props.title}</h1>
        </div>
        <div className="as-head-actions">
          <a className="btn" href={props.previewHref} target="_blank" rel="noopener">
            <Eye /> {mode.kind === "advisor" ? "Preview my page" : "Preview page"}
          </a>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save()}>
            {saveLabel}
          </button>
        </div>
      </header>
      {mode.kind === "advisor" ? (
        <div role="status" className="ap-status">
          {mode.reviewChanges
            ? hasPending
              ? `Your changes are with ${mode.chairName} for approval. They show on your page once approved.`
              : `Your changes go to ${mode.chairName} for approval before they show on your page.`
            : "Your changes show on your page as soon as you save."}
        </div>
      ) : null}
      {status("save")}
      {props.above}

      <div className="cols">
        <div className="col col-main">
          <section className="card" aria-labelledby="ay-h">
            <h2 className="h2" id="ay-h">
              1. About you
            </h2>
            <div className="ap-fields">
              <div className="ap-f-240">
                <label className="lbl" htmlFor="ad-name">
                  {mode.kind === "advisor" ? "Your name" : "Name"}
                </label>
                <input id="ad-name" className="field" type="text" maxLength={160} value={values.name} onChange={(event) => set("name", event.target.value)} {...invalid("name")} />
                {error("name")}
              </div>
              <div className="ap-f-200">
                <label className="lbl" htmlFor="ad-role">
                  Title
                </label>
                <input id="ad-role" className="field" type="text" maxLength={160} value={values.title} onChange={(event) => set("title", event.target.value)} />
              </div>
              <div className="ap-f-200">
                <label className="lbl" htmlFor="ad-firm">
                  Firm
                </label>
                <input id="ad-firm" className="field" type="text" maxLength={160} value={values.firm} onChange={(event) => set("firm", event.target.value)} />
              </div>
              <div className="ap-f-200">
                <label className="lbl" htmlFor="ad-field">
                  Profession
                </label>
                <select id="ad-field" className="field" value={values.profession} onChange={(event) => set("profession", event.target.value)}>
                  {values.profession === "" ? <option value="">Choose one</option> : null}
                  {professions.map((profession) => (
                    <option key={profession} value={profession}>
                      {profession}
                    </option>
                  ))}
                </select>
              </div>
              <div className="ap-f-wide">
                <div className="lbl">Photo</div>
                <div className="ap-photo-row">
                  <div className="ap-photo">{photoUrl ? <img src={photoUrl} alt={values.name ? `Photo of ${values.name}` : "Your photo"} /> : <div className="ap-photo-empty">Photo</div>}</div>
                  <button type="button" className="btn" onClick={() => photoInput.current?.click()}>
                    <Upload /> Upload a photo
                  </button>
                  <input
                    ref={photoInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    tabIndex={-1}
                    aria-label="Photo file"
                    onChange={(event) => {
                      void upload("photo", event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                  <span className="ap-photo-help">A head-and-shoulders photo, at least 800 pixels wide.</span>
                </div>
                {status("photo")}
              </div>
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-line">
                  One line on who you help
                </label>
                <input
                  id="ad-line"
                  className="field"
                  type="text"
                  maxLength={300}
                  placeholder="Who you help and the result you are known for"
                  value={values.line}
                  onChange={(event) => set("line", event.target.value)}
                />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="hh-h">
            <h2 className="h2" id="hh-h">
              2. How you help
            </h2>
            <div className="ap-fields">
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-about">
                  About you and your firm
                </label>
                <textarea
                  id="ad-about"
                  className="field as-area"
                  rows={4}
                  maxLength={6000}
                  placeholder="Your background, the work you do and how you like to work with a client"
                  value={values.about}
                  onChange={(event) => set("about", event.target.value)}
                />
              </div>
              <div className="ap-f-wide">
                <div className="lbl" id="ad-services">
                  Services
                </div>
                <div className="ap-services" role="group" aria-labelledby="ad-services">
                  {values.services.map((service, index) => (
                    <div className="ap-service" key={index}>
                      <input
                        aria-label={`Service ${index + 1}`}
                        className="field"
                        type="text"
                        maxLength={200}
                        placeholder={["Service one", "Service two", "Service three"][index] ?? ""}
                        value={service}
                        onChange={(event) =>
                          set(
                            "services",
                            values.services.map((existing, at) => (at === index ? event.target.value : existing)),
                          )
                        }
                      />
                      {index >= STARTING_SERVICES ? (
                        <button
                          type="button"
                          className="iconbtn"
                          aria-label={`Remove service ${index + 1}`}
                          onClick={() =>
                            set(
                              "services",
                              values.services.filter((_, at) => at !== index),
                            )
                          }
                        >
                          <Cross />
                        </button>
                      ) : null}
                    </div>
                  ))}
                  <div>
                    <button type="button" className="btn" disabled={values.services.length >= MAX_SERVICES} onClick={() => set("services", [...values.services, ""])}>
                      <Plus /> Add a service
                    </button>
                  </div>
                </div>
                {error("services")}
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="gr-h">
            <h2 className="h2" id="gr-h">
              3. A good referral for you
            </h2>
            <p className="help">Tell members exactly who to send your way.</p>
            <fieldset className="ap-industries">
              <legend className="lbl">{mode.kind === "advisor" ? "Industries you serve" : "Industries they serve"}</legend>
              <div className="ap-industry-boxes">
                {industryChoices.map((name) => (
                  <label key={name} className="ap-industry">
                    <input
                      type="checkbox"
                      checked={(values.industries ?? []).includes(name)}
                      onChange={(event) =>
                        set("industries", event.target.checked ? [...(values.industries ?? []), name] : (values.industries ?? []).filter((chosen) => chosen !== name))
                      }
                    />{" "}
                    {name}
                  </label>
                ))}
              </div>
              {error("industries")}
            </fieldset>
            <div className="ap-fields">
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-kind">
                  Kind of company
                </label>
                <input
                  id="ad-kind"
                  className="field"
                  type="text"
                  maxLength={200}
                  placeholder="Industry, ownership or stage"
                  value={values.referral.kind}
                  onChange={(event) => set("referral", { ...values.referral, kind: event.target.value })}
                />
              </div>
              <div className="ap-f-240">
                <label className="lbl" htmlFor="ad-size">
                  Size
                </label>
                <input
                  id="ad-size"
                  className="field"
                  type="text"
                  maxLength={200}
                  placeholder="Revenue or number of employees"
                  value={values.referral.size}
                  onChange={(event) => set("referral", { ...values.referral, size: event.target.value })}
                />
              </div>
              <div className="ap-f-320">
                <label className="lbl" htmlFor="ad-sit">
                  Situation
                </label>
                <input
                  id="ad-sit"
                  className="field"
                  type="text"
                  maxLength={300}
                  placeholder={mode.kind === "advisor" ? "What is going on when they need you" : "What is going on when they need this advisor"}
                  value={values.referral.situation}
                  onChange={(event) => set("referral", { ...values.referral, situation: event.target.value })}
                />
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="cd-h">
            <h2 className="h2" id="cd-h">
              4. Contact details
            </h2>
            <div className="ap-fields">
              <div className="ap-f-240">
                <label className="lbl" htmlFor="ad-email">
                  Email
                </label>
                <input
                  id="ad-email"
                  className="field"
                  type="email"
                  maxLength={254}
                  value={values.contact.email}
                  onChange={(event) => set("contact", { ...values.contact, email: event.target.value })}
                  {...invalid("contact.email")}
                />
                {error("contact.email")}
              </div>
              <div className="ap-f-200">
                <label className="lbl" htmlFor="ad-phone">
                  Phone
                </label>
                <input
                  id="ad-phone"
                  className="field"
                  type="tel"
                  maxLength={40}
                  value={values.contact.phone}
                  onChange={(event) => set("contact", { ...values.contact, phone: event.target.value })}
                  {...invalid("contact.phone")}
                />
                {error("contact.phone")}
              </div>
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-book">
                  Booking link
                </label>
                <input
                  id="ad-book"
                  className="field"
                  type="url"
                  maxLength={500}
                  placeholder="https://"
                  value={values.contact.booking}
                  onChange={(event) => set("contact", { ...values.contact, booking: event.target.value })}
                  {...invalid("contact.booking")}
                />
                {error("contact.booking")}
              </div>
              <div className="ap-f-240">
                <label className="lbl" htmlFor="ad-web">
                  Website
                </label>
                <input
                  id="ad-web"
                  className="field"
                  type="url"
                  maxLength={500}
                  placeholder="https://"
                  value={values.contact.website}
                  onChange={(event) => set("contact", { ...values.contact, website: event.target.value })}
                  {...invalid("contact.website")}
                />
                {error("contact.website")}
              </div>
              <div className="ap-f-240">
                <label className="lbl" htmlFor="ad-li">
                  LinkedIn
                </label>
                <input
                  id="ad-li"
                  className="field"
                  type="url"
                  maxLength={500}
                  placeholder="https://"
                  value={values.contact.linkedin}
                  onChange={(event) => set("contact", { ...values.contact, linkedin: event.target.value })}
                  {...invalid("contact.linkedin")}
                />
                {error("contact.linkedin")}
              </div>
            </div>
            <div className={choiceLocked ? "ap-switch ap-switch-locked" : "ap-switch"} aria-disabled={choiceLocked ? true : undefined}>
              <Switch
                label={mode.kind === "advisor" ? "Show my contact details on my page" : "Show their contact details on their page"}
                checked={props.contactShown}
                disabled={choiceLocked}
                onChange={async (next) =>
                  mode.kind === "advisor" ? setOwnContactAction(mode.siteSlug, next) : setContactShownAction(mode.siteSlug, mode.advisorId, next)
                }
              />
              <div className="ss-min">
                <div className="ss-row-title">{mode.kind === "advisor" ? "Show my contact details on my page" : "Show their contact details on their page"}</div>
                <div className="ss-row-note">
                  {mode.kind === "advisor" ? contactNote : props.contactShown ? "On. Visitors see their details and can contact them directly." : "Off. Visitors see them blurred and ask for an introduction."}
                </div>
              </div>
            </div>
            {choiceLocked ? (
              <p className="help ap-locked-help">Your chair decides this for the whole group. Ask {mode.kind === "advisor" ? mode.chairName : "your chair"} if you would like it changed.</p>
            ) : null}
          </section>

          <section className="card" aria-labelledby="vr-h">
            <div className="ap-section-head">
              <h2 className="h2" id="vr-h">
                5. Video, articles and resources
              </h2>
              <div className="ap-section-actions">
                <button type="button" className="btn" disabled={values.resources.length >= MAX_RESOURCES} onClick={() => fileInput.current?.click()}>
                  <Upload /> Upload a file
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept="application/pdf,.pptx,.docx,.xlsx"
                  hidden
                  tabIndex={-1}
                  aria-label="Resource file"
                  onChange={(event) => {
                    void upload("resource", event.target.files?.[0]);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  className="btn"
                  disabled={values.resources.length >= MAX_RESOURCES}
                  onClick={() => setLinkEdit({ index: null, title: "", url: "", type: "article", kind: "link" })}
                >
                  <Plus /> Add a link
                </button>
              </div>
            </div>
            {status("resource")}
            <div className="ap-fields">
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-video">
                  YouTube or Vimeo link
                </label>
                <input
                  id="ad-video"
                  className="field"
                  type="url"
                  maxLength={2000}
                  placeholder="Paste the link to your video"
                  value={values.videoLink}
                  onChange={(event) => set("videoLink", event.target.value)}
                  {...invalid("videoLink")}
                />
                {error("videoLink")}
              </div>
            </div>
            {values.resources.length === 0 ? (
              <div className="note">No articles or resources yet. Upload a PDF, PowerPoint, Word or Excel file, or add a link.</div>
            ) : (
              <div className="t-scroll">
                <table className="t ap-resources">
                  <thead>
                    <tr>
                      <th scope="col" className="ap-res-title">
                        Article or resource
                      </th>
                      <th scope="col" className="ap-res-type">
                        Type
                      </th>
                      <th scope="col" className="ap-res-edit">
                        Edit
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {values.resources.map((resource, index) => (
                      <tr key={resource.id}>
                        <th scope="row">
                          <div className="row-title">{resource.title || "Untitled"}</div>
                          {error(`resources.${index}.url`)}
                        </th>
                        <td>
                          <div className="ap-cell">{resource.typeLabel}</div>
                        </td>
                        <td>
                          <div className="as-edit">
                            <button
                              type="button"
                              className="iconbtn"
                              aria-label={`Edit ${resource.title || "Untitled"}`}
                              onClick={() =>
                                setLinkEdit({
                                  index,
                                  title: resource.title,
                                  url: resource.kind === "link" ? resource.url : "",
                                  type: resource.kind === "link" ? resource.type : "link",
                                  kind: resource.kind,
                                })
                              }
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
            {error("resources")}
          </section>

          {/* Not drawn on this screen: "A word from a member" is drawn on the profile, and has to be written somewhere. */}
          <section className="card" aria-labelledby="wm-h">
            <h2 className="h2" id="wm-h">
              6. A word from a member
            </h2>
            <p className="help">Optional. A short quote from a member who has worked with {mode.kind === "advisor" ? "you" : "this advisor"}, with their permission.</p>
            <div className="ap-fields">
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-quote">
                  Quote
                </label>
                <textarea id="ad-quote" className="field as-area" rows={2} maxLength={600} value={values.quote.text} onChange={(event) => set("quote", { ...values.quote, text: event.target.value })} />
              </div>
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="ad-quote-by">
                  Member&apos;s name, title and company
                </label>
                <input id="ad-quote-by" className="field" type="text" maxLength={200} value={values.quote.by} onChange={(event) => set("quote", { ...values.quote, by: event.target.value })} />
              </div>
            </div>
          </section>
        </div>

        <div className="col col-side">
          {props.sideTop}
          <section className="card" aria-labelledby="vs-h">
            <h2 className="h2" id="vs-h">
              What a visitor sees
            </h2>
            <p className="help">This changes as you use the switch in Contact details.</p>
            <div className="ap-sees">
              {sees.map((row) => (
                <div className="ap-sees-row" key={row.field}>
                  <span className="ap-sees-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {VISITOR_ICON[row.field]}
                    </svg>
                  </span>
                  <span className="ss-min">
                    <span className="ap-sees-label">{row.label}</span>
                    {row.hidden ? (
                      <span className="ap-sees-value ap-sees-hidden" aria-label="Hidden">
                        {row.value}
                      </span>
                    ) : (
                      <span className="ap-sees-value">{row.value}</span>
                    )}
                  </span>
                </div>
              ))}
              <div className="ap-sees-note">
                {seesHidden
                  ? mode.kind === "advisor"
                    ? "Visitors ask for an introduction, which comes to you and your chair."
                    : "Visitors ask for an introduction, which comes to this advisor and to you."
                  : mode.kind === "advisor"
                    ? "Visitors can contact you directly, or ask your chair for an introduction."
                    : "Visitors can contact this advisor directly, or ask you for an introduction."}
              </div>
            </div>
          </section>
          {props.sideBottom}
        </div>
      </div>

      <Sheet open={linkEdit !== null} title={linkEdit?.index === null ? "Add a link" : linkEdit?.kind === "file" ? "Edit the file's title" : "Edit the link"} onClose={() => setLinkEdit(null)}>
        {linkEdit ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const title = linkEdit.title.trim();
              if (linkEdit.kind === "file" && linkEdit.index !== null) {
                set(
                  "resources",
                  values.resources.map((resource, at) => (at === linkEdit.index ? { ...resource, title: title || resource.title } : resource)),
                );
              } else {
                const next: Resource = { kind: "link", id: linkEdit.index === null ? newPartId() : values.resources[linkEdit.index].id, title, url: linkEdit.url.trim(), type: linkEdit.type, typeLabel: RESOURCE_TYPE_LABEL[linkEdit.type] };
                set(
                  "resources",
                  linkEdit.index === null ? [...values.resources, next] : values.resources.map((resource, at) => (at === linkEdit.index ? next : resource)),
                );
              }
              setLinkEdit(null);
            }}
          >
            <div className="ap-fields">
              <div className="ap-f-wide">
                <label className="lbl" htmlFor="lk-title">
                  Title
                </label>
                <input id="lk-title" className="field" type="text" maxLength={200} required value={linkEdit.title} onChange={(event) => setLinkEdit({ ...linkEdit, title: event.target.value })} />
              </div>
              {linkEdit.kind === "link" ? (
                <>
                  <div className="ap-f-wide">
                    <label className="lbl" htmlFor="lk-url">
                      Link
                    </label>
                    <input id="lk-url" className="field" type="url" maxLength={2000} required placeholder="https://" value={linkEdit.url} onChange={(event) => setLinkEdit({ ...linkEdit, url: event.target.value })} />
                  </div>
                  <div className="ap-f-wide">
                    <label className="lbl" htmlFor="lk-type">
                      Type
                    </label>
                    <select id="lk-type" className="field" value={linkEdit.type} onChange={(event) => setLinkEdit({ ...linkEdit, type: event.target.value as LinkEdit["type"] })}>
                      {LINK_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {RESOURCE_TYPE_LABEL[type]}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              ) : null}
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => setLinkEdit(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                {linkEdit.index === null ? "Add the link" : "Done"}
              </button>
            </div>
          </form>
        ) : null}
      </Sheet>
    </>
  );
}
