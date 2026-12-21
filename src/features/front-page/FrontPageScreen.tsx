"use client";

import Link from "next/link";
import { useCallback, useId, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { DesignPicker } from "@/features/designs/DesignPicker";
import { pageDesign } from "@/features/designs/registry";
import { Switch, type SwitchResult } from "@/ui/Switch";
import {
  addFeedAction,
  addVideoAction,
  changeFrontPageAction,
  publishFrontPageAction,
  uploadBannerAction,
  uploadLogoAction,
  type FrontPageResult,
} from "./actions";
import type { FeedState } from "./articles";
import type { Change } from "./edit";
import { CustomSectionEditor } from "./CustomSectionEditor";
import { resolveLegalText } from "./legal-defaults";
import {
  CUSTOM_SECTION_KIND_LABEL,
  CUSTOM_SECTION_KIND_NOTE,
  CUSTOM_SECTION_KINDS,
  DEFAULT_BANNER,
  isCustomSectionId,
  MAX_CUSTOM_SECTIONS,
  PLACEMENT_LABEL,
  PLACEMENTS,
  SECTION_INFO,
  TEMPLATE_LABEL,
  TEMPLATES,
  type AnySectionId,
  type CustomSection,
  type CustomSectionId,
  type CustomSectionKind,
  type FrontPageSettings,
  type Placement,
  type Template,
  type VideoCount,
} from "./settings";
import { displayLink, PROVIDER_LABEL } from "./videos";
import "./front-page.css";

/* eslint-disable @next/next/no-img-element */

type Notice = { ok: boolean; text: string } | null;

const Plus = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const Upload = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 16V4M6 10l6-6 6 6M4 20h16" />
  </svg>
);
const Cross = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
const Grip = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <circle cx="9" cy="6" r="1.6" />
    <circle cx="15" cy="6" r="1.6" />
    <circle cx="9" cy="12" r="1.6" />
    <circle cx="15" cy="12" r="1.6" />
    <circle cx="9" cy="18" r="1.6" />
    <circle cx="15" cy="18" r="1.6" />
  </svg>
);

/** The two-button choice drawn across the dashboard ("None / White", "Single chair / Co-chairs"). */
function Seg<T extends string | number>(props: {
  label: string;
  value: T;
  options: { value: T; label: string; disabled?: boolean }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="group" aria-label={props.label} className="fp-seg">
      {props.options.map((option) => (
        <button
          key={String(option.value)}
          type="button"
          aria-pressed={option.value === props.value}
          disabled={option.disabled}
          onClick={() => {
            if (option.value !== props.value) props.onChange(option.value);
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A short message beside the control it is about. Spoken when it changes. */
function Note({ notice }: { notice: Notice }) {
  return (
    <p role={notice && !notice.ok ? "alert" : "status"} className={notice ? (notice.ok ? "help" : "form-error") : "sr-only"}>
      {notice?.text ?? ""}
    </p>
  );
}

/**
 * Front page settings. Design file: Dashboard.dc.html.
 *
 * Every control saves into the draft as it is used. "Preview" opens the
 * draft; "Publish changes" makes it what visitors see.
 */
export function FrontPageScreen(props: {
  slug: string;
  /** The site's address, shown above the title. */
  kicker: string;
  siteName: string;
  draft: FrontPageSettings;
  hasChanges: boolean;
  feeds: FeedState[];
  /** The Co-chairs feature is switched on for this site. */
  coChairsOn: boolean;
  /** AI landing pages is switched on for this site. */
  landingPagesOn: boolean;
  /** How many chairs and co-chairs the site has. */
  chairCount: number;
  /** Profile & integrations, when the viewer may open it. */
  profileHref: string | null;
  year: number;
}) {
  const { slug } = props;
  const [draft, setDraft] = useState(props.draft);
  const [hasChanges, setHasChanges] = useState(props.hasChanges);
  const [feeds, setFeeds] = useState(props.feeds);
  const [busy, setBusy] = useState(false);
  /** Changes on their way to the server. The draft is safe to preview once this is back to none. */
  const [saving, setSaving] = useState(0);
  const [top, setTop] = useState<Notice>(null);
  const [notes, setNotes] = useState<Record<string, Notice>>({});

  // Counts the changes sent, so an answer to an earlier one cannot undo a later one on screen.
  const sent = useRef(0);

  /** Takes in what the server stored. Returns true when the change was kept. */
  const settle = useCallback((result: FrontPageResult, key?: string, quiet = false, turn = ++sent.current): boolean => {
    if (turn === sent.current) {
      if (result.draft) setDraft(result.draft);
      if (result.hasChanges !== undefined) setHasChanges(result.hasChanges);
      if (result.feeds) setFeeds(result.feeds);
    }
    const notice: Notice = result.ok
      ? result.message && !quiet
        ? { ok: true, text: result.message }
        : null
      : { ok: false, text: result.message ?? "Something went wrong. Try again." };
    if (key) setNotes((all) => ({ ...all, [key]: notice }));
    else setTop(notice);
    return result.ok;
  }, []);

  /** One small change. The screen shows it at once and falls back if the server refuses. */
  const change = useCallback(
    async (next: Change, key: string, optimistic?: (current: FrontPageSettings) => FrontPageSettings): Promise<boolean> => {
      const before = draft;
      const turn = ++sent.current;
      if (optimistic) setDraft(optimistic(draft));
      setSaving((count) => count + 1);
      try {
        const result = await changeFrontPageAction(slug, next);
        if (!result.ok && optimistic && turn === sent.current) setDraft(before);
        return settle(result, key, false, turn);
      } catch {
        if (optimistic && turn === sent.current) setDraft(before);
        return settle({ ok: false, message: "That could not be saved. Check your connection and try again." }, key, false, turn);
      } finally {
        setSaving((count) => count - 1);
      }
    },
    [draft, settle, slug],
  );

  const forSwitch = async (ok: Promise<boolean>): Promise<SwitchResult> =>
    (await ok) ? { ok: true } : { ok: false, message: "That could not be saved. Try again." };

  const isOn = (id: AnySectionId) => draft.sections.find((section) => section.id === id)?.on ?? false;

  return (
    <>
      <header className="page-head">
        <div>
          <div className="page-kicker">{props.kicker}</div>
          <h1 className="page-title">Front page</h1>
        </div>
        <div className="fp-head-actions">
          <a className="btn" href={`/preview/${slug}`} target="_blank" rel="noopener">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z" />
              <circle cx="12" cy="12" r="3" />
            </svg>{" "}
            Preview
          </a>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              settle(await publishFrontPageAction(slug));
              setBusy(false);
            }}
          >
            {busy ? "Publishing" : "Publish changes"}
          </button>
        </div>
      </header>
      <p className="fp-state" data-changes={hasChanges ? "true" : "false"} data-saving={saving > 0 ? "true" : "false"}>
        {hasChanges
          ? "You have changes that visitors cannot see yet. Preview them, then publish."
          : "Everything here is published. Changes you make are saved as a draft until you publish."}
      </p>
      <div role={top && !top.ok ? "alert" : "status"} className={top ? (top.ok ? "notice" : "notice notice-error") : "sr-only"}>
        {top?.text ?? ""}
      </div>

      <div className="cols">
        <div className="col col-main">
          <SectionsCard
            slug={slug}
            draft={draft}
            notice={notes.sections ?? null}
            onToggle={(id, on) =>
              forSwitch(
                change({ kind: "section", id, on }, "sections", (d) => ({
                  ...d,
                  sections: d.sections.map((s) => (s.id === id ? { ...s, on } : s)),
                })),
              )
            }
            onOrder={(ids) => {
              const on = new Map(draft.sections.map((s) => [s.id, s.on]));
              void change({ kind: "order", ids }, "sections", (d) => ({
                ...d,
                sections: ids.map((id) => ({ id, on: on.get(id) ?? true })),
              }));
            }}
            onAddCustom={(sectionKind) => change({ kind: "customSectionAdd", sectionKind }, "sections")}
            onUpdateCustom={(section) => change({ kind: "customSectionUpdate", section }, "sections")}
            onRemoveCustom={(id) =>
              void change({ kind: "customSectionRemove", id }, "sections", (d) => ({
                ...d,
                customSections: d.customSections.filter((s) => s.id !== id),
                sections: d.sections.filter((s) => s.id !== id),
              }))
            }
            onUploadedSectionImage={(result) => settle(result, "sections")}
          />

          <HeroCopyCard
            key={`${draft.heroCopy.label}|${draft.heroCopy.heading}|${draft.heroCopy.intro}`}
            draft={draft}
            notice={notes.heroCopy ?? null}
            onSave={(heroCopy) => void change({ kind: "heroCopy", ...heroCopy }, "heroCopy")}
          />

          <LogoCard
            slug={slug}
            siteName={props.siteName}
            draft={draft}
            notice={notes.logo ?? null}
            onShow={(on) => forSwitch(change({ kind: "logoShow", on }, "logo", (d) => ({ ...d, logo: { ...d.logo, show: on } })))}
            onBackground={(value) =>
              void change({ kind: "logoBackground", value }, "logo", (d) => ({ ...d, logo: { ...d.logo, background: value } }))
            }
            onDefault={() => void change({ kind: "logoDefault" }, "logo")}
            onUploaded={(result) => settle(result, "logo")}
          />

          <VideosCard
            draft={draft}
            landingPagesOn={props.landingPagesOn}
            notice={notes.videos ?? null}
            onAdd={async (input) => settle(await addVideoAction(slug, input), "videos")}
            onPlacement={(id, placement) =>
              void change({ kind: "videoPlacement", id, placement }, "videos", (d) => ({
                ...d,
                videos: d.videos.map((v) => (v.id === id ? { ...v, placement } : v)),
              }))
            }
            onRemove={(id) =>
              void change({ kind: "videoRemove", id }, "videos", (d) => ({ ...d, videos: d.videos.filter((v) => v.id !== id) }))
            }
            onCount={(value) =>
              void change({ kind: "testimonialCount", value }, "videos", (d) => ({ ...d, testimonials: { ...d.testimonials, count: value } }))
            }
          />

          <FooterCard
            draft={draft}
            siteName={props.siteName}
            year={props.year}
            notice={notes.footer ?? null}
            onFooter={(businessLine, address) => void change({ kind: "footer", businessLine, address }, "footer")}
            onLegal={(page, text) => void change({ kind: "legal", page, text }, "footer")}
          />
        </div>

        <div className="col fp-side">
          <section className="card" id="templates" aria-labelledby="tpl-h">
            <h2 className="h2" id="tpl-h">
              Template
            </h2>
            {/* The snapshots are the owner's addition: a small picture of each design, from the design registry. */}
            <DesignPicker
              legend="Front page design"
              name="tpl"
              className="fp-templates dz-compact"
              optionClassName="fp-template"
              value={draft.template}
              onChange={(value) => {
                const template = value as Template;
                void change({ kind: "template", value: template }, "template", (d) => ({ ...d, template }));
              }}
              options={TEMPLATES.map((template) => ({ value: template, title: TEMPLATE_LABEL[template], snapshot: pageDesign(template, template).snapshots.frontPage }))}
            />
            <div className="lbl fp-gap-16">Chairs</div>
            <Seg
              label="Chairs"
              value={draft.chairsMode}
              options={[
                { value: "single", label: "Single chair" },
                { value: "co", label: "Co-chairs", disabled: !props.coChairsOn && draft.chairsMode !== "co" },
              ]}
              onChange={(value) => void change({ kind: "chairs", value }, "template", (d) => ({ ...d, chairsMode: value }))}
            />
            {!props.coChairsOn ? (
              <p className="help">Co-chairs is not switched on for your site.</p>
            ) : draft.chairsMode === "co" && props.chairCount < 2 ? (
              <p className="help">
                Your site has one chair so far. Both chairs show once a co-chair has been invited and has signed in.
              </p>
            ) : null}
            {draft.template === "classic" ? (
              <p className="help">
                The Classic design is the original page. It has no closing call to action, so that section shows on Modern
                and Midnight only.
              </p>
            ) : null}
            <Note notice={notes.template ?? null} />
            {props.profileHref ? (
              <Link href={props.profileHref} className="fp-arrow-link">
                Edit chair profiles and photos{" "}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
            ) : null}
          </section>

          <FeedsCard
            draft={draft}
            feeds={feeds}
            notice={notes.feeds ?? null}
            onAdd={async (input) => settle(await addFeedAction(slug, input), "feeds")}
            onRemove={(id) => void change({ kind: "feedRemove", id }, "feeds", (d) => ({ ...d, feeds: d.feeds.filter((f) => f.id !== id) }))}
            onColumns={(value) => void change({ kind: "columns", value }, "feeds", (d) => ({ ...d, articles: { ...d.articles, columns: value } }))}
            onCount={(value) => void change({ kind: "count", value }, "feeds", (d) => ({ ...d, articles: { ...d.articles, count: value } }))}
          />

          <BannerCard
            key={draft.banner.link}
            slug={slug}
            draft={draft}
            shown={isOn("banner")}
            notice={notes.banner ?? null}
            onShow={(on) =>
              forSwitch(
                change({ kind: "section", id: "banner", on }, "banner", (d) => ({
                  ...d,
                  sections: d.sections.map((s) => (s.id === "banner" ? { ...s, on } : s)),
                })),
              )
            }
            onRemove={() => void change({ kind: "bannerRemove" }, "banner")}
            onDefault={() => void change({ kind: "bannerDefault" }, "banner")}
            onLink={(value) => void change({ kind: "bannerLink", value }, "banner")}
            onUploaded={(result) => settle(result, "banner")}
          />
        </div>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ Sections */

function SectionsCard(props: {
  slug: string;
  draft: FrontPageSettings;
  notice: Notice;
  onToggle: (id: AnySectionId, on: boolean) => Promise<SwitchResult>;
  onOrder: (ids: AnySectionId[]) => void;
  onAddCustom: (kind: CustomSectionKind) => Promise<boolean>;
  onUpdateCustom: (section: CustomSection) => Promise<boolean>;
  onRemoveCustom: (id: CustomSectionId) => void;
  onUploadedSectionImage: (result: FrontPageResult) => void;
}) {
  const sections = props.draft.sections;
  const customById = new Map<string, CustomSection>(props.draft.customSections.map((c) => [c.id, c]));
  const [dragging, setDragging] = useState<AnySectionId | null>(null);
  const [over, setOver] = useState<AnySectionId | null>(null);
  const [editingId, setEditingId] = useState<CustomSectionId | null>(null);
  const [newKind, setNewKind] = useState<CustomSectionKind>("text-image");
  const [adding, setAdding] = useState(false);
  const [spoken, setSpoken] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const helpId = useId();
  /** The row whose handle gets the keyboard back once it has moved. */
  const refocus = useRef<AnySectionId | null>(null);

  // Runs straight after the list is redrawn, in the same step as the move, so
  // the keyboard is back on the handle before anything else can be pressed.
  useLayoutEffect(() => {
    const id = refocus.current;
    if (!id) return;
    refocus.current = null;
    list.current?.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus();
  });

  const ids = sections.map((section) => section.id);

  function labelFor(id: AnySectionId): { name: string; note: string; custom: CustomSection | null } {
    if (isCustomSectionId(id)) {
      const custom = customById.get(id) ?? null;
      return {
        name: custom?.heading.trim() || (custom ? CUSTOM_SECTION_KIND_LABEL[custom.kind] : "Custom section"),
        note: custom ? `${CUSTOM_SECTION_KIND_LABEL[custom.kind]} · Custom section` : "Custom section",
        custom,
      };
    }
    return { ...SECTION_INFO[id], custom: null };
  }

  function move(id: AnySectionId, to: number) {
    const from = ids.indexOf(id);
    const target = Math.max(0, Math.min(ids.length - 1, to));
    if (from < 0 || from === target) return;
    const next = ids.slice();
    next.splice(from, 1);
    next.splice(target, 0, id);
    props.onOrder(next);
    // Position counts the fixed first row, as a person reading the list would.
    setSpoken(`${labelFor(id).name} moved to position ${target + 2} of ${ids.length + 1}.`);
    // Keep the keyboard on the row that moved (see the layout effect above).
    refocus.current = id;
  }

  function onDrop(event: DragEvent, target: AnySectionId) {
    event.preventDefault();
    if (dragging && dragging !== target) move(dragging, ids.indexOf(target));
    setDragging(null);
    setOver(null);
  }

  const atCustomLimit = props.draft.customSections.length >= MAX_CUSTOM_SECTIONS;

  return (
    <section className="card" aria-labelledby="sec-h">
      <h2 className="h2" id="sec-h">
        Sections
      </h2>
      <p className="help">Choose which sections appear on the front page. Drag to change the order.</p>
      <p className="sr-only" id={helpId}>
        To move a section with the keyboard, focus its handle and press the up or down arrow key.
      </p>
      <ul className="fp-sections" ref={list}>
        <li className="fp-section">
          <span className="fp-grip fp-grip-fixed">
            <Grip />
          </span>
          <div className="fp-section-text">
            <div className="fp-section-name">{SECTION_INFO.hero.name}</div>
            <div className="fp-section-note">{SECTION_INFO.hero.note}</div>
          </div>
          <span className="fp-section-status">Always on</span>
          <span className="fp-switch-space" />
        </li>
        {sections.map((section, index) => {
          const info = labelFor(section.id);
          const isEditing = info.custom !== null && editingId === info.custom.id;
          return (
            <li
              key={section.id}
              className={isEditing ? "fp-section fp-section-wrap" : "fp-section"}
              data-section={section.id}
              data-dragging={dragging === section.id ? "true" : undefined}
              data-over={over === section.id && dragging !== section.id ? "true" : undefined}
              draggable={!isEditing}
              onDragStart={(event) => {
                if (isEditing) return;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", section.id);
                setDragging(section.id);
              }}
              onDragOver={(event) => {
                if (!dragging) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setOver(section.id);
              }}
              onDrop={(event) => onDrop(event, section.id)}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
            >
              <div className="fp-section-row">
                <button
                  type="button"
                  className="fp-grip"
                  data-grip={section.id}
                  aria-label={`Move ${info.name}`}
                  aria-describedby={helpId}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowUp") {
                      event.preventDefault();
                      move(section.id, index - 1);
                    } else if (event.key === "ArrowDown") {
                      event.preventDefault();
                      move(section.id, index + 1);
                    }
                  }}
                >
                  <Grip />
                </button>
                <div className="fp-section-text">
                  <div className="fp-section-name">{info.name}</div>
                  <div className="fp-section-note">{info.note}</div>
                </div>
                {info.custom ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    // Said in full, so one Edit can be told from the next.
                    aria-label={`${isEditing ? "Close" : "Edit"} ${info.name}`}
                    aria-expanded={isEditing}
                    onClick={() => setEditingId(isEditing ? null : info.custom!.id)}
                  >
                    {isEditing ? "Close" : "Edit"}
                  </button>
                ) : null}
                {/* Shown on touch screens, where there is nothing to drag with and no arrow keys. */}
                <span className="fp-moves">
                  <button type="button" className="iconbtn" aria-label={`Move ${info.name} up`} disabled={index === 0} onClick={() => move(section.id, index - 1)}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 19V5M6 11l6-6 6 6" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={`Move ${info.name} down`}
                    disabled={index === sections.length - 1}
                    onClick={() => move(section.id, index + 1)}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M12 5v14M6 13l6 6 6-6" />
                    </svg>
                  </button>
                </span>
                <span className="fp-section-status">{section.on ? "Showing" : "Hidden"}</span>
                <Switch label={`Show ${info.name}`} checked={section.on} onChange={(next) => props.onToggle(section.id, next)} />
              </div>
              {isEditing && info.custom ? (
                <CustomSectionEditor
                  key={info.custom.id}
                  slug={props.slug}
                  section={info.custom}
                  onSave={props.onUpdateCustom}
                  onRemove={() => {
                    setEditingId(null);
                    props.onRemoveCustom(info.custom!.id);
                  }}
                  onUploaded={props.onUploadedSectionImage}
                  onClose={() => setEditingId(null)}
                />
              ) : null}
            </li>
          );
        })}
      </ul>
      {/* Custom sections are not in the drawing: their own line says what they are, and the drawn help above stays as drawn. */}
      <p className="help fp-gap-14" id="fp-new-section-help">
        Add a section of your own, then choose Edit to write it. {CUSTOM_SECTION_KIND_LABEL[newKind]}: {CUSTOM_SECTION_KIND_NOTE[newKind]}
      </p>
      <div className="fp-add-section">
        <label htmlFor="fp-new-section-kind" className="sr-only">
          Kind of section
        </label>
        <select
          id="fp-new-section-kind"
          aria-describedby="fp-new-section-help"
          value={newKind}
          disabled={atCustomLimit || adding}
          onChange={(e) => setNewKind(e.target.value as CustomSectionKind)}
        >
          {CUSTOM_SECTION_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {CUSTOM_SECTION_KIND_LABEL[kind]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn"
          disabled={atCustomLimit || adding}
          onClick={async () => {
            const beforeIds = new Set(props.draft.customSections.map((c) => c.id));
            setAdding(true);
            const ok = await props.onAddCustom(newKind);
            setAdding(false);
            if (ok) {
              // Newly added section will appear in draft; user can click Edit or we open it if visible.
              const newest = props.draft.customSections.find((c) => !beforeIds.has(c.id));
              if (newest) setEditingId(newest.id);
            }
          }}
        >
          <Plus /> {adding ? "Adding" : "Add section"}
        </button>
        {atCustomLimit ? <span className="help">A front page can hold {MAX_CUSTOM_SECTIONS} custom sections. Remove one to add another.</span> : null}
      </div>
      <p className="sr-only" role="status">
        {spoken}
      </p>
      <Note notice={props.notice} />
    </section>
  );
}

/* ------------------------------------------------------------------ Hero wording */

function HeroCopyCard(props: {
  draft: FrontPageSettings;
  notice: Notice;
  onSave: (heroCopy: { label: string; heading: string; intro: string }) => void;
}) {
  const [label, setLabel] = useState(props.draft.heroCopy.label);
  const [heading, setHeading] = useState(props.draft.heroCopy.heading);
  const [intro, setIntro] = useState(props.draft.heroCopy.intro);
  const hasAny = Boolean(label.trim() || heading.trim() || intro.trim());

  return (
    <section className="card" aria-labelledby="hero-copy-h">
      <h2 className="h2" id="hero-copy-h">
        Hero wording
      </h2>
      <p className="help">Optional. Leave a box empty and the page uses its usual wording there.</p>
      <div className="fp-stack">
        <div>
          <label className="lbl" htmlFor="fp-hero-label">
            Small heading
          </label>
          <input
            id="fp-hero-label"
            className="field"
            type="text"
            maxLength={120}
            placeholder="Group Facilitator"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </div>
        <div>
          <label className="lbl" htmlFor="fp-hero-heading">
            Headline
          </label>
          <input
            id="fp-hero-heading"
            className="field"
            type="text"
            maxLength={180}
            placeholder="Leave empty for the usual headline"
            value={heading}
            onChange={(e) => setHeading(e.target.value)}
          />
        </div>
        <div>
          <label className="lbl" htmlFor="fp-hero-intro">
            Opening paragraph
          </label>
          <textarea
            id="fp-hero-intro"
            className="field fp-cs-text"
            rows={3}
            maxLength={1500}
            placeholder="Leave empty for the usual paragraph"
            value={intro}
            onChange={(e) => setIntro(e.target.value)}
          />
        </div>
        <div className="fp-cs-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => props.onSave({ label, heading, intro })}
          >
            Save hero wording
          </button>
          {hasAny ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                setLabel("");
                setHeading("");
                setIntro("");
                props.onSave({ label: "", heading: "", intro: "" });
              }}
            >
              Use the usual wording
            </button>
          ) : null}
        </div>
      </div>
      <Note notice={props.notice} />
    </section>
  );
}

/* ------------------------------------------------------------------ Logo */

function FileButton(props: {
  label: string;
  accept: string;
  upload: (formData: FormData) => Promise<FrontPageResult>;
  onDone: (result: FrontPageResult) => void;
  inputLabel: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={props.inputLabel}
        accept={props.accept}
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          const formData = new FormData();
          formData.set("file", file);
          try {
            props.onDone(await props.upload(formData));
          } catch {
            // The server refuses a file larger than it will read at all.
            props.onDone({ ok: false, message: "That file could not be uploaded. Check its size and try again." });
          }
          setBusy(false);
        }}
      />
      <button type="button" className="btn" disabled={busy} onClick={() => input.current?.click()}>
        <Upload /> {busy ? "Uploading" : props.label}
      </button>
    </>
  );
}

function LogoCard(props: {
  slug: string;
  siteName: string;
  draft: FrontPageSettings;
  notice: Notice;
  onShow: (on: boolean) => Promise<SwitchResult>;
  onBackground: (value: "none" | "white") => void;
  onDefault: () => void;
  onUploaded: (result: FrontPageResult) => void;
}) {
  const { logo } = props.draft;
  const isDefault = logo.src.startsWith("/brand/");
  return (
    <section className="card" id="logo" aria-labelledby="logo-h">
      <div className="fp-card-head">
        <h2 className="h2" id="logo-h">
          Logo
        </h2>
        <div className="fp-card-switch">
          <span className="fp-section-status">{logo.show ? "Showing" : "Hidden"}</span>
          <Switch label="Show the logo on the site" checked={logo.show} onChange={props.onShow} />
        </div>
      </div>
      <p className="help">
        Shown in the page header and in the closing band. The CEO Advisory Group logo is the default.
      </p>
      <div className="fp-logo-cols">
        <div className="fp-logo-main">
          <div className="lbl">Preview</div>
          <div className="fp-logo-preview">
            {logo.show ? (
              <span className={logo.background === "white" ? "fp-logo-plate fp-logo-plate-white" : "fp-logo-plate"}>
                <img src={logo.src} alt="Current logo" className={isDefault ? "fp-logo-default" : undefined} />
              </span>
            ) : null}
            <span className="fp-logo-name">{props.siteName}</span>
          </div>
          <div className="fp-buttons">
            <FileButton
              label="Upload logo (.png)"
              inputLabel="Logo file"
              accept="image/png"
              upload={(formData) => uploadLogoAction(props.slug, formData)}
              onDone={props.onUploaded}
            />
            <button type="button" className="btn" onClick={props.onDefault}>
              Use default logo
            </button>
          </div>
          <Note notice={props.notice} />
          <div className="lbl fp-gap-16">Logo background</div>
          <Seg
            label="Logo background"
            value={logo.background}
            options={[
              { value: "none", label: "None" },
              { value: "white", label: "White" },
            ]}
            onChange={props.onBackground}
          />
          <p className="help">Choose White if your logo is dark or in color. It applies everywhere the logo appears.</p>
        </div>
        <div className="fp-logo-tips">
          <div className="lbl">What makes a logo look right</div>
          <ul>
            <li>Upload a PNG file with a transparent background.</li>
            <li>
              White or light artwork works best, because the header is dark. For a dark or color logo, set Logo background
              to White.
            </li>
            <li>Square to wide shapes fit: up to 4 times wider than tall.</li>
            <li>Make it at least 200 px tall so it stays sharp. It displays 48 px tall in the header.</li>
            <li>Trim empty space around the artwork, and keep the file under 1 MB.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ Videos */

function VideosCard(props: {
  draft: FrontPageSettings;
  landingPagesOn: boolean;
  notice: Notice;
  onAdd: (input: string) => Promise<boolean>;
  onPlacement: (id: string, placement: Placement) => void;
  onRemove: (id: string) => void;
  onCount: (value: VideoCount) => void;
}) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const testimonials = props.draft.videos.filter((video) => video.placement === "testimonials").length;
  const wanted = props.draft.testimonials.count;

  async function add() {
    if (busy) return;
    setBusy(true);
    if (await props.onAdd(input)) setInput("");
    setBusy(false);
  }

  return (
    <section className="card" id="videos" aria-labelledby="vid-h">
      <h2 className="h2" id="vid-h">
        Videos
      </h2>
      <p className="help">Add a video by link or embed code. YouTube and Vimeo are both supported.</p>
      <label className="lbl fp-gap-16" htmlFor="vid-url">
        Add a video
      </label>
      <div className="fp-add-row">
        <input
          id="vid-url"
          className="field fp-add-wide"
          type="text"
          placeholder="Paste a YouTube or Vimeo link, or an embed code"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void add();
            }
          }}
          autoComplete="off"
        />
        <button type="button" className="btn" onClick={() => void add()} disabled={busy}>
          <Plus /> {busy ? "Adding" : "Add video"}
        </button>
      </div>
      <Note notice={props.notice} />
      <div className="fp-table-scroll" tabIndex={0} role="region" aria-label="Videos on the front page">
        <table className="t fp-videos">
          <thead>
            <tr>
              <th scope="col" style={{ width: "35%" }}>
                Video
              </th>
              <th scope="col" style={{ width: "12%" }}>
                Source
              </th>
              <th scope="col" style={{ width: "22%" }}>
                Link
              </th>
              <th scope="col" style={{ width: "23%" }}>
                Shown in
              </th>
              <th scope="col" style={{ width: "8%", textAlign: "right" }}>
                Remove
              </th>
            </tr>
          </thead>
          <tbody>
            {props.draft.videos.length === 0 ? (
              <tr>
                <td colSpan={5}>
                  <div className="cell-text">No videos yet. Add one above.</div>
                </td>
              </tr>
            ) : null}
            {props.draft.videos.map((video) => (
              <tr key={video.id}>
                <th scope="row">
                  <div className="fp-video">
                    {video.thumbnail ? <img src={video.thumbnail} alt="" /> : <span className="fp-no-preview">No preview</span>}
                    <span className="fp-video-title">{video.title}</span>
                  </div>
                </th>
                <td>
                  <span className="fp-source">{PROVIDER_LABEL[video.provider]}</span>
                </td>
                <td>
                  <div className="cell-text break-all">{displayLink(video)}</div>
                </td>
                <td>
                  <select
                    className="fp-select"
                    aria-label={`Where ${video.title} is shown`}
                    value={video.placement}
                    onChange={(event) => props.onPlacement(video.id, event.target.value as Placement)}
                  >
                    {/* "Landing pages" is offered where the site has landing pages. */}
                    {PLACEMENTS.filter((placement) => placement !== "landing" || props.landingPagesOn || video.placement === "landing").map((placement) => (
                      <option key={placement} value={placement}>
                        {PLACEMENT_LABEL[placement]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <div className="fp-end">
                    <button type="button" className="iconbtn" aria-label={`Remove ${video.title}`} onClick={() => props.onRemove(video.id)}>
                      <Cross />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* Not in the drawing: how many member videos show, and the videos kept for landing pages. */}
      <div className="lbl fp-gap-18">Member testimonials</div>
      <Seg
        label="Videos in Member testimonials"
        value={wanted}
        options={[
          { value: 3, label: "3 videos (default)" },
          { value: 6, label: "6 videos" },
        ]}
        onChange={(value) => props.onCount(value as VideoCount)}
      />
      <p className="help">
        Three videos fill one row. Six fill two rows. When you have more Testimonials videos than that, each visit shows a different set, picked at random.
      </p>
      {wanted === 6 && testimonials < 6 ? (
        <p className="help" data-testid="testimonials-short">
          Two rows need at least six Testimonials videos. You have {testimonials}, so one row shows for now.
        </p>
      ) : null}
      {props.landingPagesOn ? (
        <p className="help">
          A video shown in &quot;Landing pages&quot; stays off your front page. You choose the videos for each landing page when you review that page.
        </p>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ Feeds */

function FeedsCard(props: {
  draft: FrontPageSettings;
  feeds: FeedState[];
  notice: Notice;
  onAdd: (input: string) => Promise<boolean>;
  onRemove: (id: string) => void;
  onColumns: (value: 2 | 3) => void;
  onCount: (value: 3 | 6 | 9) => void;
}) {
  const { draft } = props;
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  async function add() {
    if (busy) return;
    setBusy(true);
    if (await props.onAdd(input)) setInput("");
    setBusy(false);
  }

  return (
    <section className="card" id="feeds" aria-labelledby="feed-h">
      <h2 className="h2" id="feed-h">
        Articles &amp; RSS feeds
      </h2>
      <p className="help">Articles on the front page come from the feeds below.</p>
      <table className="t fp-feeds">
        <thead>
          <tr>
            <th scope="col" style={{ width: "62%" }}>
              Feed
            </th>
            <th scope="col" style={{ width: "22%" }}>
              Posts
            </th>
            <th scope="col" style={{ width: "16%", textAlign: "right" }}>
              Remove
            </th>
          </tr>
        </thead>
        <tbody>
          {draft.feeds.length === 0 ? (
            <tr>
              <td colSpan={3}>
                <div className="cell-text">No feeds yet. The Articles &amp; News section stays hidden until you add one.</div>
              </td>
            </tr>
          ) : null}
          {draft.feeds.map((feed) => {
            const state = props.feeds.find((s) => s.url === feed.url);
            return (
              <tr key={feed.id}>
                <th scope="row">
                  <div>
                    <div className="row-title">{feed.title}</div>
                    <div className="cell-text break-all">{feed.url.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "")}</div>
                    {state?.status === "failed" ? (
                      <div className="fp-feed-problem">We could not read this feed the last time we tried.</div>
                    ) : null}
                  </div>
                </th>
                <td>
                  <div className="cell-text">{draft.articles.count} latest</div>
                </td>
                <td>
                  <div className="fp-end">
                    <button type="button" className="iconbtn" aria-label={`Remove feed ${feed.title}`} onClick={() => props.onRemove(feed.id)}>
                      <Cross />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <label className="lbl fp-gap-16" htmlFor="feed-url">
        Add an RSS feed
      </label>
      <div className="fp-add-row">
        <input
          id="feed-url"
          className="field fp-add-narrow"
          type="url"
          placeholder="https://example.com/feed.xml"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void add();
            }
          }}
          autoComplete="off"
        />
        <button type="button" className="btn" onClick={() => void add()} disabled={busy}>
          <Plus /> {busy ? "Adding" : "Add feed"}
        </button>
      </div>
      <Note notice={props.notice} />
      <div className="lbl fp-gap-18">Layout</div>
      <Seg
        label="Article layout"
        value={draft.articles.columns}
        options={[
          { value: 3, label: "3 columns (default)" },
          { value: 2, label: "2 columns" },
        ]}
        onChange={(value) => props.onColumns(value as 2 | 3)}
      />
      <label className="lbl fp-gap-16" htmlFor="feed-count">
        Posts to show
      </label>
      <select
        id="feed-count"
        className="field"
        value={draft.articles.count}
        onChange={(event) => props.onCount(Number(event.target.value) as 3 | 6 | 9)}
      >
        <option value={3}>3</option>
        <option value={6}>6</option>
        <option value={9}>9</option>
      </select>
    </section>
  );
}

/* ------------------------------------------------------------------ Promo banner */

function BannerCard(props: {
  slug: string;
  draft: FrontPageSettings;
  shown: boolean;
  notice: Notice;
  onShow: (on: boolean) => Promise<SwitchResult>;
  onRemove: () => void;
  onDefault: () => void;
  onLink: (value: string) => void;
  onUploaded: (result: FrontPageResult) => void;
}) {
  const { banner } = props.draft;
  const [link, setLink] = useState(banner.link);
  return (
    <section className="card" id="banner" aria-labelledby="ban-h">
      <div className="fp-card-head">
        <h2 className="h2" id="ban-h">
          Promo banner (ad)
        </h2>
        <div className="fp-card-switch">
          <span className="fp-section-status">{props.shown ? "Showing" : "Hidden"}</span>
          <Switch label="Show promo banner on the front page" checked={props.shown} onChange={props.onShow} />
        </div>
      </div>
      <p className="help">An optional ad image shown under the member videos. Upload your own to replace it.</p>
      {banner.image ? (
        <img
          className="fp-banner"
          data-hidden={props.shown ? undefined : "true"}
          src={banner.image}
          alt={
            banner.image === DEFAULT_BANNER
              ? "Current promo banner: Vistage, get real results from a CEO peer group you can trust."
              : "Current promo banner"
          }
        />
      ) : (
        <div className="fp-banner fp-banner-none">No image. Nothing shows on the front page.</div>
      )}
      <div className="fp-buttons">
        <FileButton
          label="Replace image"
          inputLabel="Banner image file"
          accept="image/jpeg,image/png"
          upload={(formData) => uploadBannerAction(props.slug, formData)}
          onDone={props.onUploaded}
        />
        {banner.image ? (
          <button type="button" className="btn" onClick={props.onRemove}>
            Remove image
          </button>
        ) : (
          <button type="button" className="btn" onClick={props.onDefault}>
            Use default image
          </button>
        )}
      </div>
      <p className="help">JPG or PNG. 1114 × 627 px works best.</p>
      <label className="lbl fp-gap-14" htmlFor="ban-link">
        Link when clicked
      </label>
      <input
        id="ban-link"
        className="field"
        type="url"
        placeholder="https://"
        value={link}
        onChange={(event) => setLink(event.target.value)}
        onBlur={() => {
          if (link.trim() !== banner.link) props.onLink(link);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        autoComplete="off"
      />
      <Note notice={props.notice} />
    </section>
  );
}

/* ------------------------------------------------------------------ Footer and legal pages */

const LEGAL_FIELDS = [
  { page: "contact", label: "Contact Us page", help: "Shown at /contact, above your name, phone and address." },
  { page: "terms", label: "Terms of Service page", help: "Shown at /terms." },
  { page: "privacy", label: "Privacy Policy page", help: "Shown at /privacy." },
] as const;

function FooterCard(props: {
  draft: FrontPageSettings;
  siteName: string;
  year: number;
  notice: Notice;
  onFooter: (businessLine: string, address: string) => void;
  onLegal: (page: "contact" | "terms" | "privacy", text: string) => void;
}) {
  const { footer, legal } = props.draft;
  const [businessLine, setBusinessLine] = useState(footer.businessLine);
  const [address, setAddress] = useState(footer.address);
  const [texts, setTexts] = useState({
    contact: legal.contact,
    terms: resolveLegalText("terms", legal.terms),
    privacy: resolveLegalText("privacy", legal.privacy),
  });

  const saveFooter = () => {
    if (businessLine.trim() !== footer.businessLine || address.trim() !== footer.address) props.onFooter(businessLine, address);
  };
  const business = businessLine.trim();
  const place = address.trim().replace(/\.$/, "");

  return (
    <section className="card" id="footer" aria-labelledby="foot-h">
      <h2 className="h2" id="foot-h">
        Footer and legal pages
      </h2>
      <p className="help">
        The line at the bottom of every page, and the three pages it links to. Plain text: a blank line starts a new
        paragraph.
      </p>
      <div className="fields fp-gap-16">
        <div>
          <label className="lbl" htmlFor="foot-business">
            Business name line
          </label>
          <input
            id="foot-business"
            className="field"
            type="text"
            maxLength={200}
            placeholder="an Example Company, LLC Brand"
            value={businessLine}
            onChange={(event) => setBusinessLine(event.target.value)}
            onBlur={saveFooter}
            aria-describedby="foot-business-help"
            autoComplete="off"
          />
          <p className="help" id="foot-business-help">
            Printed after your site name. Leave it empty if you have none.
          </p>
        </div>
        <div>
          <label className="lbl" htmlFor="foot-address">
            Address
          </label>
          <input
            id="foot-address"
            className="field"
            type="text"
            maxLength={300}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            onBlur={saveFooter}
            autoComplete="off"
          />
        </div>
      </div>
      <div className="lbl fp-gap-16">How the footer reads</div>
      <p className="fp-footer-sample">
        © {props.year} {props.siteName}
        {business ? ` | ${business}` : ""} All Rights Reserved. {place ? `${place}. ` : ""}Contact Us. Terms of Service .
        Privacy Policy
      </p>
      {LEGAL_FIELDS.map((field) => (
        <div key={field.page} className="fp-gap-16">
          <label className="lbl" htmlFor={`legal-${field.page}`}>
            {field.label}
          </label>
          <textarea
            id={`legal-${field.page}`}
            className="field fp-legal"
            rows={6}
            value={texts[field.page]}
            onChange={(event) => setTexts((all) => ({ ...all, [field.page]: event.target.value }))}
            onBlur={() => {
              if (texts[field.page].trim() !== legal[field.page]) props.onLegal(field.page, texts[field.page]);
            }}
            aria-describedby={`legal-${field.page}-help`}
          />
          <p className="help" id={`legal-${field.page}-help`}>
            {field.help}
          </p>
        </div>
      ))}
      <p className="help">
        The starting wording is general. Read it and change it to fit your business before you rely on it.
      </p>
      <Note notice={props.notice} />
    </section>
  );
}
