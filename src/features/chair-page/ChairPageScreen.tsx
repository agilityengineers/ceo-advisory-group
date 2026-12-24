"use client";

import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useId, useMemo, useRef, useState } from "react";
import { groupDashboardName, genericGroupName } from "@/features/groups/rules";
import type { ChairOption } from "@/features/settings/queries";
import { DesignPicker } from "@/features/designs/DesignPicker";
import { designOptions, type DesignChoice } from "@/features/designs/registry";
import { Choices } from "@/ui/Choices";
import { saveChairPageAction, type ChairPageState } from "./actions";
import {
  ABOUT_MEDIA,
  ABOUT_MEDIA_LABEL,
  LINK_TARGETS,
  LINKS_TO_LABEL,
  MAIN_BUTTON_LABEL,
  MAIN_BUTTONS,
  MAX_EXPERIENCE,
  MAX_GROUPS,
  MODE_INFO,
  MODES,
  PHOTO_SHAPE_LABEL,
  PHOTO_SHAPES,
  type AboutMedia,
  type LinkTarget,
  type MainButton,
  type Mode,
  type PhotoShape,
} from "./rules";
import type { ChairPageSetup, GroupView, ProgramOption } from "./store";
import "./chair-page-setup.css";
import { CopyButton } from "@/ui/CopyButton";

/* eslint-disable @next/next/no-img-element */

const idle: ChairPageState = { ok: true };

const Plus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

/** A group as the screen holds it. `key` tells rows apart before a new group has an id. */
type GroupDraft = Pick<
  GroupView,
  "internalName" | "publicName" | "city" | "state" | "programId" | "customType" | "type" | "description" | "linksTo" | "chairMemberIds"
> & { id?: string; key: string };

type Values = {
  mode: Mode;
  vistageUrl: string;
  name: string;
  cityState: string;
  tagline: string;
  story: string;
  approach: string;
  experience: string[];
  groups: GroupDraft[];
  slug: string;
  showVideo: boolean;
  videoLink: string;
  showQuote: boolean;
  quoteText: string;
  quoteName: string;
  quoteTitle: string;
  quoteCompany: string;
  showVistageLink: boolean;
  mainButton: MainButton;
  aboutMedia: AboutMedia;
  aboutPictureAlt: string;
  design: DesignChoice;
  photoShape: PhotoShape;
};

/** The three lines the drawing starts Experience with. */
const EXPERIENCE_HINTS = ["A role or company you led", "A credential or certification", "Years chairing, or number of leaders coached"];

function startValues(page: ChairPageSetup): Values {
  const experience = [...page.experience];
  while (experience.length < EXPERIENCE_HINTS.length) experience.push("");
  return {
    mode: page.mode,
    vistageUrl: page.vistageUrl,
    name: page.name,
    cityState: page.cityState,
    tagline: page.tagline,
    story: page.story,
    approach: page.approach,
    experience,
    groups: page.groups.map((group) => ({
      id: group.id,
      key: group.id,
      internalName: group.internalName,
      publicName: group.publicName,
      city: group.city,
      state: group.state,
      programId: group.programId,
      customType: group.customType,
      type: group.type,
      description: group.description,
      linksTo: group.linksTo,
      chairMemberIds: group.chairMemberIds,
    })),
    slug: page.slug,
    showVideo: page.showVideo,
    videoLink: page.videoLink,
    showQuote: page.showQuote,
    quoteText: page.quoteText,
    quoteName: page.quoteName,
    quoteTitle: page.quoteTitle,
    quoteCompany: page.quoteCompany,
    showVistageLink: page.showVistageLink,
    mainButton: page.mainButton,
    aboutMedia: page.aboutMedia,
    aboutPictureAlt: page.aboutPictureAlt,
    design: page.design,
    photoShape: page.photoShape,
  };
}

type Props = {
  slug: string;
  /** The site's address, shown above the title and before the page name. */
  address: string;
  /** The site's address with its scheme, for "Preview page". */
  siteOrigin: string;
  /** A free account's page is on the main domain: where, or what it still needs. Null for a full account. */
  freePage?: { url: string; shown: string; host: string } | { missing: string } | null;
  chairs: ChairOption[];
  /** True when there is more than one chair page the viewer could be editing. */
  showChairSelect: boolean;
  page: ChairPageSetup | null;
  programs: ProgramOption[];
  /** The chair has a meeting page "See my next meeting" can lead to. */
  hasNextMeeting: boolean;
  /** The Co-chairs feature: while it is off, only a chair can be ticked to lead a group. */
  coChairsOn: boolean;
  /** The front page's published design, which "Same as my front page" follows. */
  frontTemplate: string;
};

/**
 * Dashboard, Chair page. Design file: ChairPageSetup.dc.html.
 *
 * Everything on the screen is saved by the one Save button, and a clean
 * save is live at once: there is no draft here.
 */
export function ChairPageScreen(props: Props) {
  const [state, formAction, pending] = useActionState(saveChairPageAction.bind(null, props.slug), idle);
  // After a clean save, and for another chair, the screen starts again from what is stored.
  const version = `${props.page?.memberId ?? "none"}:${state.savedAt ?? 0}`;
  return <Editor key={version} {...props} state={state} pending={pending} save={(data) => startTransition(() => formAction(data))} />;
}

function Editor(props: Props & { state: ChairPageState; pending: boolean; save: (data: FormData) => void }) {
  const { page, state, pending } = props;
  const router = useRouter();
  const initial = useMemo(() => (page ? startValues(page) : null), [page]);
  const [values, setValues] = useState<Values | null>(initial);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [pictureFile, setPictureFile] = useState<File | null>(null);
  const [picturePreview, setPicturePreview] = useState<string | null>(null);
  const pictureInput = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<{ index: number | null; draft: GroupDraft } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const newKeys = useRef(0);
  const dialogTitle = useId();

  const dirty = photoFile !== null || pictureFile !== null || JSON.stringify(values) !== JSON.stringify(initial);

  useEffect(() => () => {
    if (photoPreview) URL.revokeObjectURL(photoPreview);
  }, [photoPreview]);
  useEffect(() => () => {
    if (picturePreview) URL.revokeObjectURL(picturePreview);
  }, [picturePreview]);

  // Nothing here is kept until Save, so leaving with changes asks first.
  useEffect(() => {
    if (!dirty || pending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, pending]);

  useEffect(() => {
    if (editing && !dialog.current?.open) dialog.current?.showModal();
  }, [editing]);

  const errors = state.errors ?? {};
  const set = <K extends keyof Values>(name: K, value: Values[K]) => setValues((current) => (current ? { ...current, [name]: value } : current));

  function save() {
    if (!values || !page) return;
    const data = new FormData();
    data.set(
      "data",
      JSON.stringify({
        ...values,
        memberId: page.memberId,
        groups: values.groups.map((group) => ({
          id: group.id,
          internalName: group.internalName,
          publicName: group.publicName,
          city: group.city,
          state: group.state,
          chairIds: group.chairMemberIds,
          programId: group.programId,
          customType: group.customType,
          description: group.description,
          linksTo: group.linksTo,
        })),
      }),
    );
    if (photoFile) data.set("photo", photoFile);
    if (pictureFile && values.aboutMedia === "picture") data.set("aboutPicture", pictureFile);
    props.save(data);
  }

  const head = (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.address}</div>
          <h1 className="page-title">Chair page</h1>
        </div>
        <div className="cp-head-actions">
          {props.showChairSelect && page ? (
            <select
              aria-label="Chair you are editing"
              className="field"
              style={{ width: "auto" }}
              value={page.memberId}
              onChange={(event) => {
                if (dirty && !window.confirm("You have changes that are not saved. Leave them and switch chair?")) return;
                router.push(`/dashboard/${props.slug}/chair-page?chair=${event.target.value}`);
              }}
            >
              {props.chairs.map((chair) => (
                <option key={chair.memberId} value={chair.memberId}>
                  {chair.name}
                </option>
              ))}
            </select>
          ) : null}
          <button type="button" className="btn btn-primary" disabled={pending || !page} onClick={save}>
            {pending ? "Saving" : "Save"}
          </button>
        </div>
      </header>
      <p className="page-lead" style={{ marginTop: 8 }}>
        Wherever your site says &quot;About the chair&quot;, it sends people to your chair page. Choose where that goes.
        With co-chairs, each chair chooses for themselves.
      </p>
      <div
        role={state.message && !state.ok ? "alert" : "status"}
        className={state.message ? (state.ok ? "notice" : "notice notice-error") : "sr-only"}
      >
        {state.message ?? ""}
      </div>
    </>
  );

  if (!page || !values) {
    return (
      <>
        {head}
        <section className="card" style={{ marginTop: 22, maxWidth: 860 }}>
          <div className="note" style={{ marginTop: 0 }}>
            The chair has not signed in yet. Their chair page can be set up once they have.
          </div>
        </section>
      </>
    );
  }

  const live = page.saved && page.mode === "own";
  const photo = photoPreview ?? page.photoUrl;
  const picture = picturePreview ?? page.aboutPictureUrl;
  const errorLine = (key: string, id: string) =>
    errors[key] ? (
      <p className="form-error" id={id}>
        {errors[key]}
      </p>
    ) : null;
  const groupErrors = Object.entries(errors).filter(([key]) => key === "groups" || key.startsWith("groups."));
  const experienceErrors = Object.entries(errors).filter(([key]) => key === "experience" || key.startsWith("experience."));

  // "Led by" offers the site's chairs, and its co-chairs while Co-chairs is on.
  const leaders = props.chairs.filter((chair) => props.coChairsOn || chair.role === "chair");

  function openGroup(index: number | null) {
    const draft: GroupDraft =
      index === null
        ? {
            key: `new-${(newKeys.current += 1)}`,
            internalName: "",
            publicName: "",
            city: "",
            state: "",
            programId: props.programs[0]?.id ?? null,
            customType: "",
            type: props.programs[0]?.short ?? "",
            description: "",
            linksTo: props.programs[0]?.id === "ta" ? "advisors" : "meeting",
            // A new group is led by every chair of the site; untick anyone who does not lead it.
            chairMemberIds: leaders.map((chair) => chair.memberId),
          }
        : { ...values!.groups[index] };
    setEditing({ index, draft });
  }

  function keepGroup() {
    if (!editing) return;
    const draft = {
      ...editing.draft,
      internalName: editing.draft.internalName.trim(),
      publicName: editing.draft.publicName.trim(),
      city: editing.draft.city.trim(),
      state: editing.draft.state.trim(),
      customType: editing.draft.customType.trim(),
      description: editing.draft.description.trim(),
    };
    draft.type = draft.programId ? (props.programs.find((program) => program.id === draft.programId)?.short ?? "") : draft.customType;
    const next = [...values!.groups];
    if (editing.index === null) next.push(draft);
    else next[editing.index] = draft;
    set("groups", next);
    dialog.current?.close();
  }

  const groupReady = (draft: GroupDraft) => (draft.programId !== null || draft.customType.trim() !== "") && draft.chairMemberIds.length > 0;

  const vistageField = (id: string, label: string) => (
    <div>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="field"
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://www.vistage.com/..."
        value={values.vistageUrl}
        onChange={(event) => set("vistageUrl", event.target.value)}
        aria-invalid={errors.vistageUrl ? true : undefined}
        aria-describedby={errors.vistageUrl ? `${id}-error` : undefined}
      />
      {errorLine("vistageUrl", `${id}-error`)}
    </div>
  );

  const toggle = (name: "showVideo" | "showQuote" | "showVistageLink", title: string, note: string) => (
    <div className="cp-option">
      <button type="button" role="switch" className="sw" aria-checked={values[name]} aria-label={title} onClick={() => set(name, !values[name])}>
        <span className="sw-track">
          <span className="sw-knob" />
        </span>
      </button>
      <div className="cp-option-text">
        <div className="row-title">{title}</div>
        <div className="row-note">{note}</div>
      </div>
    </div>
  );

  return (
    <div className="cp" data-dirty={dirty ? "true" : "false"} data-mode={values.mode}>
      {head}

      {/* SECTION: choose where the chair page lives */}
      <section className="card" aria-labelledby="cp-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="cp-h">
          Where your chair page lives
        </h2>
        <Choices
          labelledBy="cp-h"
          name="mode"
          className="cp-choices"
          value={values.mode}
          onChange={(mode) => set("mode", mode)}
          options={MODES.map((mode) => ({ value: mode, title: MODE_INFO[mode].title, note: MODE_INFO[mode].note }))}
        />
      </section>

      {values.mode === "vistage" ? (
        /* SECTION: option, link to the Vistage page */
        <section className="card cp-vistage" aria-labelledby="vl-h">
          <h2 className="h2" id="vl-h">
            Your Vistage page
          </h2>
          <div style={{ marginTop: 14 }}>{vistageField("vl-url", "Link to the page Vistage provides for you")}</div>
          <p className="help">Paste the address of your chair page on vistage.com.</p>
          <h3 className="cp-h3">Where this link is used</h3>
          <ul className="cp-used">
            <li>The chair section of your front page.</li>
            <li>&quot;Your host&quot; on group meeting pages and event pages.</li>
            <li>Industry landing pages, speaker pages and the Trusted Advisors page.</li>
          </ul>
          <p className="help" style={{ marginTop: 10 }}>
            The link opens in a new tab, so visitors keep your site open.
          </p>
        </section>
      ) : (
        /* SECTION: option, a page on the chair's own site */
        <div className="cols" style={{ marginTop: 24 }}>
          <div className="col col-main">
            <section className="card" aria-labelledby="ab-h">
              <h2 className="h2" id="ab-h">
                1. About you
              </h2>
              <div className="cp-fields">
                <div className="cp-name">
                  <label className="lbl" htmlFor="cp-name">
                    Name
                  </label>
                  <input
                    id="cp-name"
                    className="field"
                    type="text"
                    autoComplete="off"
                    placeholder="First and last name"
                    value={values.name}
                    onChange={(event) => set("name", event.target.value)}
                    aria-invalid={errors.name ? true : undefined}
                    aria-describedby={errors.name ? "cp-name-error" : undefined}
                  />
                  {errorLine("name", "cp-name-error")}
                </div>
                <div className="cp-city">
                  <label className="lbl" htmlFor="cp-city">
                    City and state
                  </label>
                  <input
                    id="cp-city"
                    className="field"
                    type="text"
                    autoComplete="off"
                    placeholder="City, State"
                    value={values.cityState}
                    onChange={(event) => set("cityState", event.target.value)}
                    aria-invalid={errors.cityState ? true : undefined}
                    aria-describedby={errors.cityState ? "cp-city-error" : undefined}
                  />
                  {errorLine("cityState", "cp-city-error")}
                </div>
                <div className="cp-wide">
                  <div className="lbl" id="cp-photo-label">
                    Photo
                  </div>
                  <div className="cp-photo-row">
                    <div className="cp-photo">
                      {photo ? <img src={photo} alt="Your photo" /> : <div className="cp-photo-empty">Photo</div>}
                    </div>
                    <input
                      ref={fileInput}
                      type="file"
                      hidden
                      accept="image/jpeg,image/png,image/webp"
                      aria-labelledby="cp-photo-label"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (!file) return;
                        setPhotoFile(file);
                        setPhotoPreview(URL.createObjectURL(file));
                      }}
                    />
                    <button type="button" className="btn" aria-describedby="cp-photo-help" onClick={() => fileInput.current?.click()}>
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M12 16V4M6 9l6-6 6 6M4 20h16" />
                      </svg>{" "}
                      Upload a photo
                    </button>
                    <span className="cp-photo-help" id="cp-photo-help">
                      The same photo is used in the chair bubble on your front page.
                    </span>
                  </div>
                  <p role="status" className={errors.photo ? "form-error" : photoFile ? "help" : "sr-only"}>
                    {errors.photo ?? (photoFile ? "Save to keep this photo." : "")}
                  </p>
                </div>
                {/* Not in the drawing: the owner's addition. How the photo shows at the top of the chair page. */}
                <div className="cp-wide">
                  <div className="lbl" id="cp-shape-label">
                    Photo shape on your page
                  </div>
                  <Choices
                    labelledBy="cp-shape-label"
                    name="photoShape"
                    className="cp-choices cp-shapes"
                    value={values.photoShape}
                    onChange={(next) => set("photoShape", next)}
                    options={PHOTO_SHAPES.map((value) => ({
                      value,
                      title: PHOTO_SHAPE_LABEL[value],
                      note: value === "square" ? "A framed photo beside your name." : "A round photo, the largest on your site.",
                    }))}
                  />
                </div>
                <div className="cp-wide">
                  <label className="lbl" htmlFor="cp-line">
                    One line under your name
                  </label>
                  <input
                    id="cp-line"
                    className="field"
                    type="text"
                    placeholder="Who you work with and what you help them do"
                    value={values.tagline}
                    onChange={(event) => set("tagline", event.target.value)}
                    aria-invalid={errors.tagline ? true : undefined}
                    aria-describedby={errors.tagline ? "cp-line-error" : undefined}
                  />
                  {errorLine("tagline", "cp-line-error")}
                </div>
                <div className="cp-wide">
                  <label className="lbl" htmlFor="cp-story">
                    Your story
                  </label>
                  <textarea
                    id="cp-story"
                    className="field"
                    rows={3}
                    style={{ resize: "vertical" }}
                    placeholder="What you did before you became a Vistage Chair, and why you chair groups now"
                    value={values.story}
                    onChange={(event) => set("story", event.target.value)}
                    aria-invalid={errors.story ? true : undefined}
                    aria-describedby={errors.story ? "cp-story-error" : undefined}
                  />
                  {errorLine("story", "cp-story-error")}
                  <p className="help">Shown under &quot;About {values.name.split(" ")[0] || "you"}&quot;. Leave a blank line between paragraphs.</p>
                </div>
                <div className="cp-wide">
                  <label className="lbl" htmlFor="cp-work">
                    How you work with members
                  </label>
                  <textarea
                    id="cp-work"
                    className="field"
                    rows={3}
                    style={{ resize: "vertical" }}
                    placeholder="What a one-to-one looks like and what you hold members to"
                    value={values.approach}
                    onChange={(event) => set("approach", event.target.value)}
                    aria-invalid={errors.approach ? true : undefined}
                    aria-describedby={errors.approach ? "cp-work-error" : undefined}
                  />
                  {errorLine("approach", "cp-work-error")}
                  <p className="help">
                    Shown once, under &quot;How I run my group&quot;. Put your monthly meeting and one-to-ones here rather than in your story.
                  </p>
                </div>
              </div>
            </section>

            <section className="card" aria-labelledby="ex-h">
              <h2 className="h2" id="ex-h">
                2. Experience
              </h2>
              <div className="cp-lines">
                {values.experience.map((text, index) => (
                  <input
                    key={index}
                    aria-label={`Experience ${index + 1}`}
                    className="field"
                    type="text"
                    placeholder={EXPERIENCE_HINTS[index] ?? "Another line"}
                    value={text}
                    aria-invalid={errors[`experience.${index}`] ? true : undefined}
                    onChange={(event) => set("experience", values.experience.map((line, at) => (at === index ? event.target.value : line)))}
                  />
                ))}
                {experienceErrors.map(([key, message]) => (
                  <p key={key} className="form-error" style={{ margin: 0 }}>
                    {message}
                  </p>
                ))}
                <div>
                  <button
                    type="button"
                    className="btn"
                    disabled={values.experience.length >= MAX_EXPERIENCE}
                    onClick={() => set("experience", [...values.experience, ""])}
                  >
                    <Plus /> Add a line
                  </button>
                </div>
              </div>
            </section>

            {/* Not in the drawing: the owner's addition. "Picture or video": the space beside the story, under Experience. */}
            <section className="card" aria-labelledby="bs-h">
              <h2 className="h2" id="bs-h">
                Picture or video
              </h2>
              <p className="help">The space beside your story, under Experience. Choose what fills it.</p>
              <div style={{ marginTop: 12 }}>
                <Choices
                  labelledBy="bs-h"
                  name="aboutMedia"
                  className="cp-choices"
                  value={values.aboutMedia}
                  onChange={(next) => set("aboutMedia", next)}
                  options={ABOUT_MEDIA.map((value) => ({ value, title: ABOUT_MEDIA_LABEL[value].title, note: ABOUT_MEDIA_LABEL[value].note }))}
                />
              </div>
              {errorLine("aboutMedia", "bs-media-error")}
              {values.aboutMedia === "picture" ? (
                <div className="cp-fields">
                  <div className="cp-wide">
                    <div className="lbl" id="bs-picture-label">
                      Picture
                    </div>
                    <div className="cp-photo-row">
                      <div className="cp-picture">
                        {picture ? <img src={picture} alt="" /> : <div className="cp-photo-empty">Picture</div>}
                      </div>
                      <input
                        ref={pictureInput}
                        type="file"
                        hidden
                        accept="image/jpeg,image/png,image/webp"
                        aria-labelledby="bs-picture-label"
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file) return;
                          setPictureFile(file);
                          setPicturePreview(URL.createObjectURL(file));
                        }}
                      />
                      <button type="button" className="btn" aria-describedby="bs-picture-help" onClick={() => pictureInput.current?.click()}>
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M12 16V4M6 9l6-6 6 6M4 20h16" />
                        </svg>{" "}
                        {picture ? "Change the picture" : "Upload a picture"}
                      </button>
                      <span className="cp-photo-help" id="bs-picture-help">
                        A JPG, PNG or WebP image. A wide or tall photo both work: it is cropped to fit.
                      </span>
                    </div>
                    <p role="status" className={errors.aboutPicture ? "form-error" : pictureFile ? "help" : "sr-only"}>
                      {errors.aboutPicture ?? (pictureFile ? "Save to keep this picture." : "")}
                    </p>
                  </div>
                  <div className="cp-wide">
                    <label className="lbl" htmlFor="bs-alt">
                      What the picture shows
                    </label>
                    <input
                      id="bs-alt"
                      className="field"
                      type="text"
                      autoComplete="off"
                      placeholder="For example: Members of my group at our monthly meeting"
                      value={values.aboutPictureAlt}
                      onChange={(event) => set("aboutPictureAlt", event.target.value)}
                      aria-invalid={errors.aboutPictureAlt ? true : undefined}
                      aria-describedby={errors.aboutPictureAlt ? "bs-alt-error" : "bs-alt-help"}
                    />
                    {errorLine("aboutPictureAlt", "bs-alt-error")}
                    {errors.aboutPictureAlt ? null : (
                      <p className="help" id="bs-alt-help">
                        Read aloud to people who cannot see the picture.
                      </p>
                    )}
                  </div>
                </div>
              ) : null}
              {values.aboutMedia === "video" && !values.showVideo ? (
                <p className="help">Switch on Video under Page options and paste its link. It then shows here instead of further down.</p>
              ) : null}
            </section>

            <section className="card" aria-labelledby="gp-h">
              <div className="cp-card-head">
                <div style={{ minWidth: 0 }}>
                  <h2 className="h2" id="gp-h">
                    3. Groups you chair
                  </h2>
                  <p className="help">Each group links to its next meeting page, or to the Trusted Advisors page.</p>
                </div>
                <button type="button" className="btn" disabled={values.groups.length >= MAX_GROUPS} onClick={() => openGroup(null)}>
                  <Plus /> Add a group
                </button>
              </div>
              {values.groups.length === 0 ? (
                <div className="note">No groups yet. Add the groups you chair and they show on your page.</div>
              ) : (
                <div className="t-scroll">
                  <table className="t cp-groups" aria-labelledby="gp-h">
                    <thead>
                      <tr>
                        <th scope="col" style={{ width: "34%" }}>
                          Group
                        </th>
                        <th scope="col" style={{ width: "24%" }}>
                          Type
                        </th>
                        <th scope="col" style={{ width: "28%" }}>
                          Links to
                        </th>
                        <th scope="col" style={{ width: "14%", textAlign: "right" }}>
                          Edit
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {values.groups.map((group, index) => (
                        <tr key={group.key}>
                          <th scope="row">
                            {/* As drawn: one line. What visitors see and who leads the group are in its Edit form. */}
                            <div className="row-title">{groupDashboardName(group)}</div>
                          </th>
                          <td>
                            <div className="cell-text">{group.type}</div>
                          </td>
                          <td>
                            <div className="cell-text">{LINKS_TO_LABEL[group.linksTo]}</div>
                          </td>
                          <td>
                            <div className="cp-row-actions">
                              <button type="button" className="iconbtn" aria-label={`Edit ${groupDashboardName(group)}`} onClick={() => openGroup(index)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M4 20h4l10-10-4-4L4 16zM13 7l4 4" />
                                </svg>
                              </button>
                              <button
                                type="button"
                                className="iconbtn"
                                aria-label={`Remove ${groupDashboardName(group)}`}
                                onClick={() => set("groups", values.groups.filter((_, at) => at !== index))}
                              >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M6 6l12 12M18 6L6 18" />
                                </svg>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {groupErrors.map(([key, message]) => (
                <p key={key} className="form-error">
                  {message}
                </p>
              ))}
              <p className="help" style={{ marginTop: 10 }}>
                A group&apos;s link shows on your page once the page it leads to is live.
              </p>
            </section>
          </div>

          <div className="col col-side">
            {props.freePage ? (
              <section className="card" aria-labelledby="pa-h">
                <h2 className="h2" id="pa-h">
                  Page address
                </h2>
                {"url" in props.freePage ? (
                  <>
                    <p className="cp-free-address">
                      <span className="break-all">{props.freePage.shown}</span>
                      <CopyButton value={props.freePage.url} label="your page's address" />
                    </p>
                    <p className="help">
                      Your page is on {props.freePage.host}, with your state, city, group type and name in its address. It follows your name and your first
                      group. An address you have already shared keeps working.
                    </p>
                    <div style={{ marginTop: 12 }}>
                      <a href={props.freePage.url} className="btn" target="_blank" rel="noopener">
                        <Eye /> View page
                      </a>
                    </div>
                  </>
                ) : (
                  <p className="help">Your page has no address yet. {props.freePage.missing}</p>
                )}
              </section>
            ) : (
              <section className="card" aria-labelledby="pa-h">
                <h2 className="h2" id="pa-h">
                  Page address
                </h2>
                <div className="cp-address">
                  <span className="cp-address-prefix">{props.address}/chair/</span>
                  <input
                    aria-label="Page name"
                    className="field"
                    type="text"
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    value={values.slug}
                    onChange={(event) => set("slug", event.target.value.toLowerCase())}
                    aria-invalid={errors.slug ? true : undefined}
                    aria-describedby={errors.slug ? "cp-slug-error" : undefined}
                  />
                </div>
                {errorLine("slug", "cp-slug-error")}
                <p className="help">On your own domain, in the same design as the rest of your site.</p>
                <div style={{ marginTop: 12 }}>
                  {live ? (
                    <a href={`${props.siteOrigin}/chair/${page.slug}`} className="btn" target="_blank" rel="noopener">
                      <Eye /> Preview page
                    </a>
                  ) : (
                    <>
                      <button type="button" className="btn" disabled aria-describedby="cp-preview-help">
                        <Eye /> Preview page
                      </button>
                      <p className="help" id="cp-preview-help">
                        Save to see your page.
                      </p>
                    </>
                  )}
                </div>
              </section>
            )}

            <section className="card" aria-labelledby="op-h">
              <h2 className="h2" id="op-h">
                Page options
              </h2>
              <div className="cp-options">
                {toggle("showVideo", "Video", "A YouTube or Vimeo video of you.")}
                {toggle("showQuote", "A word from a member", "One short quote with the member's name and company.")}
                {toggle("showVistageLink", "Also link to my Vistage page", "Adds a My Vistage profile button at the top.")}
              </div>
              {values.showVideo ? (
                <div className="cp-option-fields">
                  <div>
                    <label className="lbl" htmlFor="op-video">
                      Your video
                    </label>
                    <input
                      id="op-video"
                      className="field"
                      type="text"
                      autoComplete="off"
                      placeholder="Paste a YouTube or Vimeo link"
                      value={values.videoLink}
                      onChange={(event) => set("videoLink", event.target.value)}
                      aria-invalid={errors.videoLink ? true : undefined}
                      aria-describedby={errors.videoLink ? "op-video-error" : page.videoTitle && values.videoLink === page.videoLink ? "op-video-title" : undefined}
                    />
                    {errorLine("videoLink", "op-video-error")}
                    {!errors.videoLink && page.videoTitle && values.videoLink === page.videoLink ? (
                      <p className="help" id="op-video-title">
                        {page.videoTitle}
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {values.showQuote ? (
                <div className="cp-option-fields">
                  <div>
                    <label className="lbl" htmlFor="op-quote">
                      Quote
                    </label>
                    <textarea
                      id="op-quote"
                      className="field"
                      rows={3}
                      style={{ resize: "vertical" }}
                      placeholder="A short quote from a member about working with you"
                      value={values.quoteText}
                      onChange={(event) => set("quoteText", event.target.value)}
                      aria-invalid={errors.quoteText ? true : undefined}
                      aria-describedby={errors.quoteText ? "op-quote-error" : undefined}
                    />
                    {errorLine("quoteText", "op-quote-error")}
                  </div>
                  {(
                    [
                      ["quoteName", "op-quote-name", "Member's name"],
                      ["quoteTitle", "op-quote-title", "Member's title"],
                      ["quoteCompany", "op-quote-company", "Member's company"],
                    ] as const
                  ).map(([name, id, label]) => (
                    <div key={name}>
                      <label className="lbl" htmlFor={id}>
                        {label}
                      </label>
                      <input
                        id={id}
                        className="field"
                        type="text"
                        autoComplete="off"
                        value={values[name]}
                        onChange={(event) => set(name, event.target.value)}
                        aria-invalid={errors[name] ? true : undefined}
                        aria-describedby={errors[name] ? `${id}-error` : undefined}
                      />
                      {errorLine(name, `${id}-error`)}
                    </div>
                  ))}
                </div>
              ) : null}
              {values.showVistageLink ? <div className="cp-option-fields">{vistageField("op-vurl", "Your Vistage page")}</div> : null}
            </section>

            {/* Not in the drawing: the owner's addition. The page's own design, from the design registry. */}
            <section className="card" aria-labelledby="dz-h">
              <h2 className="h2" id="dz-h">
                Page design
              </h2>
              <p className="help">How your chair page looks. It is live as soon as you save.</p>
              <DesignPicker
                legend="Chair page design"
                name="design"
                value={values.design}
                onChange={(next) => set("design", next as DesignChoice)}
                options={designOptions(props.frontTemplate)}
              />
            </section>

            <section className="card" aria-labelledby="ct-h">
              <h2 className="h2" id="ct-h">
                Main button
              </h2>
              <p className="help">The button at the top and bottom of the page.</p>
              <div style={{ marginTop: 12 }}>
                <select
                  aria-label="Main button"
                  className="field"
                  value={values.mainButton}
                  onChange={(event) => set("mainButton", event.target.value as MainButton)}
                  aria-describedby={values.mainButton === "meeting" && !props.hasNextMeeting ? "ct-note" : undefined}
                >
                  {MAIN_BUTTONS.map((button) => (
                    <option key={button} value={button}>
                      {MAIN_BUTTON_LABEL[button]}
                    </option>
                  ))}
                </select>
              </div>
              {values.mainButton === "meeting" && !props.hasNextMeeting ? (
                <p className="help" id="ct-note">
                  Until you have a meeting page to send people to, the button books a CEO interview.
                </p>
              ) : null}
            </section>
          </div>
        </div>
      )}

      <dialog ref={dialog} className="sheet" aria-labelledby={dialogTitle} onClose={() => setEditing(null)}>
        {editing ? (
          <form
            className="sheet-body"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (!groupReady(editing.draft)) return;
              keepGroup();
            }}
          >
            <h2 className="h2" id={dialogTitle}>
              {editing.index === null ? "Add a group" : "Edit group"}
            </h2>
            <p className="help">
              The group shows on your chair page once you save. A group belongs to the site: a change here is a change for every chair who leads it.
            </p>
            <div className="form-grid" style={{ marginTop: 18 }}>
              <div>
                <label className="lbl" htmlFor={`${dialogTitle}-type`}>
                  Type
                </label>
                <select
                  id={`${dialogTitle}-type`}
                  className="field"
                  value={editing.draft.programId ?? "custom"}
                  onChange={(event) => {
                    const programId = event.target.value === "custom" ? null : event.target.value;
                    // A Trusted Advisor group usually points at the Trusted Advisors page.
                    const linksTo: LinkTarget = programId === "ta" ? "advisors" : "meeting";
                    setEditing({ ...editing, draft: { ...editing.draft, programId, linksTo } });
                  }}
                >
                  {props.programs.map((program) => (
                    <option key={program.id} value={program.id}>
                      {program.short}
                    </option>
                  ))}
                  <option value="custom">Another type</option>
                </select>
              </div>
              <div>
                <label className="lbl" htmlFor={`${dialogTitle}-links`}>
                  Links to
                </label>
                <select
                  id={`${dialogTitle}-links`}
                  className="field"
                  value={editing.draft.linksTo}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, linksTo: event.target.value as LinkTarget } })}
                >
                  {LINK_TARGETS.map((target) => (
                    <option key={target} value={target}>
                      {LINKS_TO_LABEL[target]}
                    </option>
                  ))}
                </select>
              </div>
              {editing.draft.programId === null ? (
                <div className="wide">
                  <label className="lbl" htmlFor={`${dialogTitle}-custom`}>
                    Type name
                  </label>
                  <input
                    id={`${dialogTitle}-custom`}
                    className="field"
                    type="text"
                    required
                    maxLength={60}
                    autoComplete="off"
                    value={editing.draft.customType}
                    onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, customType: event.target.value } })}
                  />
                </div>
              ) : null}
              <div className="wide">
                <label className="lbl" htmlFor={`${dialogTitle}-internal`}>
                  Vistage group name or number
                </label>
                <input
                  id={`${dialogTitle}-internal`}
                  className="field"
                  type="text"
                  maxLength={120}
                  autoComplete="off"
                  placeholder="For example: TA 01533"
                  aria-describedby={`${dialogTitle}-internal-help`}
                  value={editing.draft.internalName}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, internalName: event.target.value } })}
                />
                <p className="help" id={`${dialogTitle}-internal-help`}>
                  Private. It shows only on your dashboard, never on a page visitors see.
                </p>
              </div>
              <div className="wide">
                <label className="lbl" htmlFor={`${dialogTitle}-public`}>
                  Name visitors see
                </label>
                <input
                  id={`${dialogTitle}-public`}
                  className="field"
                  type="text"
                  maxLength={120}
                  autoComplete="off"
                  placeholder="For example: Alpharetta Trusted Advisors"
                  aria-describedby={`${dialogTitle}-public-help`}
                  value={editing.draft.publicName}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, publicName: event.target.value } })}
                />
                <p className="help" id={`${dialogTitle}-public-help`}>
                  Left empty, pages say &quot;{genericGroupName(editing.draft.programId ? (props.programs.find((program) => program.id === editing.draft.programId)?.short ?? "") : editing.draft.customType)}&quot;.
                </p>
              </div>
              <div>
                <label className="lbl" htmlFor={`${dialogTitle}-city`}>
                  City
                </label>
                <input
                  id={`${dialogTitle}-city`}
                  className="field"
                  type="text"
                  maxLength={80}
                  autoComplete="off"
                  value={editing.draft.city}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, city: event.target.value } })}
                />
              </div>
              <div>
                <label className="lbl" htmlFor={`${dialogTitle}-state`}>
                  State
                </label>
                <input
                  id={`${dialogTitle}-state`}
                  className="field"
                  type="text"
                  maxLength={40}
                  autoComplete="off"
                  value={editing.draft.state}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, state: event.target.value } })}
                />
              </div>
              <div className="wide">
                <label className="lbl" htmlFor={`${dialogTitle}-about`}>
                  Who this group is for and when it meets
                </label>
                <textarea
                  id={`${dialogTitle}-about`}
                  className="field"
                  rows={2}
                  maxLength={300}
                  style={{ resize: "vertical" }}
                  value={editing.draft.description}
                  onChange={(event) => setEditing({ ...editing, draft: { ...editing.draft, description: event.target.value } })}
                />
              </div>
              <fieldset className="wide cp-fieldset">
                <legend className="lbl">Led by</legend>
                {leaders.map((chair) => (
                  <label className="cp-check" key={chair.memberId}>
                    <input
                      type="checkbox"
                      checked={editing.draft.chairMemberIds.includes(chair.memberId)}
                      onChange={(event) =>
                        setEditing({
                          ...editing,
                          draft: {
                            ...editing.draft,
                            chairMemberIds: event.target.checked
                              ? [...editing.draft.chairMemberIds, chair.memberId]
                              : editing.draft.chairMemberIds.filter((memberId) => memberId !== chair.memberId),
                          },
                        })
                      }
                    />{" "}
                    <span>
                      <span className="cp-check-name">{chair.name}</span> · {chair.role === "co_chair" ? "Co-chair" : "Chair"}
                    </span>
                  </label>
                ))}
                <p className="help">Pages for this group name only the chairs ticked here, and send its requests only to them.</p>
              </fieldset>
            </div>
            <div className="sheet-actions">
              <button type="button" className="btn" onClick={() => dialog.current?.close()}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!groupReady(editing.draft)}
              >
                {editing.index === null ? "Add group" : "Keep changes"}
              </button>
            </div>
          </form>
        ) : null}
      </dialog>
    </div>
  );
}

const Eye = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
