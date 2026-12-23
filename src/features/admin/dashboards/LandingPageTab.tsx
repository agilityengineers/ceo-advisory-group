"use client";

import { useLayoutEffect, useOptimistic, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import {
  applyLandingChange,
  BACKGROUND_INFO,
  BACKGROUNDS,
  SECTION_INFO,
  TOP_MAX,
  USUAL_TOP,
  usualSearch,
  SEARCH_MAX,
  shownSearch,
  type Background,
  type LandingChange,
  type LandingSettings,
  type SearchWording,
  type SuiteRow,
  type TopWording,
} from "@/features/dashboard-landing/settings";
import { Switch, type SwitchResult } from "@/ui/Switch";
import { changeLandingAction, publishLandingAction, replacePictureAction, saveSearchAction, saveTopAction, switchListingAction, uploadSharePictureAction, type DashboardResult } from "./actions";
import type { LandingEdit } from "./landing";
import type { DashboardView } from "./rules";

/**
 * The Landing page tab of the open dashboard. Design file:
 * SuperAdminDashboards.dc.html. Every switch and arrow saves into the draft
 * as it is used, and the wording with its own button. Visitors see none of
 * it until "Publish changes".
 */
const NO_ANSWER: DashboardResult = { ok: false, message: "That could not be saved. Check your connection and try again." };

export function LandingCards({ dashboard, landing, children }: { dashboard: DashboardView; landing: LandingEdit; children: ReactNode }) {
  const [draft, showChange] = useOptimistic(landing.draft, applyLandingChange);
  const [, startTransition] = useTransition();
  const [said, setSaid] = useState<{ about: string; result: DashboardResult } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [top, setTop] = useState<TopWording>(landing.draft.top);
  const [publishing, setPublishing] = useState(false);
  const savedSearch = shownSearch(landing.draft.search, dashboard.name);
  // Null until something is typed, so words that follow the dashboard's name go on doing so.
  const [typedSearch, setSearch] = useState<SearchWording | null>(null);
  const search = typedSearch ?? savedSearch;
  const differs = (typed: string, saved: string) => typed.replace(/\s+/g, " ").trim() !== saved;
  const topTyped = (["label", "heading", "intro"] as const).some((box) => differs(top[box], landing.draft.top[box]));
  const searchTyped = (["title", "description"] as const).some((box) => differs(search[box], savedSearch[box]));
  const typed = topTyped || searchTyped;

  const send = (work: Promise<DashboardResult>) => work.catch(() => NO_ANSWER);

  /** One small change: on screen at once, and back as it was if the server refuses. */
  function change(next: LandingChange, about: string): Promise<SwitchResult> {
    return new Promise((resolve) => {
      startTransition(async () => {
        showChange(next);
        const result = await send(changeLandingAction(dashboard.id, next));
        setSaid(result.ok ? null : { about, result });
        resolve(result.ok ? { ok: true } : { ok: false, message: "" });
      });
    });
  }

  async function saved(about: "top" | "search", work: Promise<DashboardResult>): Promise<boolean> {
    const result = await send(work);
    setErrors(result.errors ?? {});
    setSaid(result.errors ? null : { about, result });
    return result.ok;
  }
  const saveWording = () => saved("top", saveTopAction(dashboard.id, top));
  async function saveSearch() {
    const ok = await saved("search", saveSearchAction(dashboard.id, search));
    if (ok) setSearch(null);
    return ok;
  }

  const note = (about: string) => (said?.about === about ? <div className={said.result.ok ? "notice" : "notice notice-error"}>{said.result.message}</div> : null);
  const wasPublished = landing.published && !landing.hasChanges && !typed;

  return (
    <>
      <div className="db-draft" data-changes={wasPublished ? "false" : "true"}>
        <span>
          {wasPublished
            ? "Everything here is published. Changes you make are kept as a draft until you press Publish changes."
            : "You are editing a draft. Visitors see nothing new until you press Publish changes."}
        </span>
        <span className="db-draft-buttons">
          <a className="btn" href={`/preview/dashboard/${dashboard.key}`} target="_blank" rel="noopener">
            Preview
          </a>
          <button
            type="button"
            className="btn btn-primary"
            disabled={publishing}
            onClick={async () => {
              setPublishing(true);
              // Words typed and not saved yet are part of what is being published.
              if ((!topTyped || (await saveWording())) && (!searchTyped || (await saveSearch()))) setSaid({ about: "publish", result: await send(publishLandingAction(dashboard.id)) });
              setPublishing(false);
            }}
          >
            {publishing ? "Publishing" : "Publish changes"}
          </button>
        </span>
      </div>
      <div role="status">{note("publish")}</div>

      {children}

      <TopOfThePage
        top={top}
        errors={errors}
        onType={setTop}
        onSave={() => startTransition(async () => void (await saveWording()))}
      >
        <div role="status">{note("top")}</div>
      </TopOfThePage>

      <SearchEngines
        dashboard={dashboard}
        search={search}
        picture={draft.search.picture}
        errors={errors}
        onType={setSearch}
        onSave={() => startTransition(async () => void (await saveSearch()))}
        onNoPicture={() => void change({ kind: "noSharePicture" }, "search")}
        onUploaded={(result) => setSaid({ about: "search", result })}
      >
        <div role="status">{note("search")}</div>
      </SearchEngines>

      <section className="card db-card" aria-labelledby="db-sections">
        <h2 className="h2" id="db-sections">
          Sections
        </h2>
        <p className="help db-help">Switch a section off to leave it out, and use the arrows to move it, as on Front page.</p>
        <OrderedList
          items={draft.sections.map(({ id, on }) => ({ id, on, ...SECTION_INFO[id], label: SECTION_INFO[id].name, always: id === "invite" }))}
          onOrder={(ids) => void change({ kind: "sectionOrder", ids }, "sections")}
          onSwitch={(id, on) => change({ kind: "section", id, on }, "sections")}
        />
        <div role="status">{note("sections")}</div>
      </section>

      <BackgroundPictures
        dashboardId={dashboard.id}
        backgrounds={draft.backgrounds}
        onSwitch={(id, on) => change({ kind: "background", id, on }, "pictures")}
        onOriginal={(id) => void change({ kind: "backgroundOriginal", id }, "pictures")}
        onUploaded={(result) => setSaid({ about: "pictures", result })}
      >
        <div role="status">{note("pictures")}</div>
      </BackgroundPictures>

      <section className="card db-card" aria-labelledby="db-suite">
        <h2 className="h2" id="db-suite">
          The suite
        </h2>
        <p className="help db-help">
          The steps a visitor sees, in order. Each product&apos;s name, description and link come from Add-ons, which you edit on Chair outreach, so they are written once. Switch
          a step off until that product is ready.
        </p>
        <OrderedList
          numbered
          items={draft.suite.flatMap(({ id, on }) => {
            const row: SuiteRow | undefined = landing.suite.find((one) => one.id === id);
            return row ? [{ ...row, on, label: `Show ${row.name}`, always: id === "here" }] : [];
          })}
          onOrder={(ids) => void change({ kind: "stepOrder", ids }, "suite")}
          onSwitch={(id, on) => change({ kind: "step", id, on }, "suite")}
        />
        <div role="status">{note("suite")}</div>
      </section>
    </>
  );
}

/* ------------------------------------------------------------------ Top of the page */

function TopOfThePage(props: { top: TopWording; errors: Record<string, string>; onType: (top: TopWording) => void; onSave: () => void; children: ReactNode }) {
  const { top, errors } = props;
  const box = (name: keyof TopWording) => ({
    id: `db-top-${name}`,
    className: "field",
    maxLength: TOP_MAX[name],
    placeholder: USUAL_TOP[name],
    value: top[name],
    onChange: (event: { target: { value: string } }) => props.onType({ ...top, [name]: event.target.value }),
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `db-top-${name}-error` : undefined,
  });
  const error = (name: keyof TopWording) =>
    errors[name] ? (
      <p className="form-error" role="alert" id={`db-top-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  return (
    <section className="card db-card" aria-labelledby="db-top">
      <h2 className="h2" id="db-top">
        Top of the page
      </h2>
      <p className="help db-help">The same three boxes as Hero wording on Front page. A box left empty keeps the usual wording.</p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          props.onSave();
        }}
      >
        <div className="db-fields">
          <div>
            <label className="lbl" htmlFor="db-top-label">
              Small heading
            </label>
            <input type="text" {...box("label")} />
            {error("label")}
          </div>
          <div>
            <label className="lbl" htmlFor="db-top-heading">
              Headline
            </label>
            <input type="text" {...box("heading")} />
            {error("heading")}
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <label className="lbl" htmlFor="db-top-intro">
            Opening paragraph
          </label>
          <textarea rows={3} style={{ display: "block", resize: "vertical", lineHeight: 1.5 }} {...box("intro")} />
          {error("intro")}
        </div>
        <div className="db-actions">
          <button type="submit" className="btn">
            Save wording
          </button>
        </div>
      </form>
      {props.children}
    </section>
  );
}

/* ------------------------------------------------------------------ Search engines */

/** What the switch does for search engines, as things stand. */
function listingNote(dashboard: DashboardView): string {
  const main = dashboard.addresses.find((address) => address.isMain);
  if (!dashboard.published || main?.status !== "connected") {
    return dashboard.listed ? `On, but not listed until ${main?.hostname ?? "the main address"} is connected.` : "Off until you publish and the main address is connected. A draft is never listed.";
  }
  if (!dashboard.listed) return "Off. The page asks search engines not to list it.";
  return dashboard.on ? `On. Listed under ${main.hostname} only.` : "On, but not listed until you show this dashboard to visitors.";
}

function SearchEngines(props: {
  dashboard: DashboardView;
  search: SearchWording;
  picture: string | null;
  errors: Record<string, string>;
  onType: (search: SearchWording) => void;
  onSave: () => void;
  onNoPicture: () => void;
  onUploaded: (result: DashboardResult) => void;
  children: ReactNode;
}) {
  const { dashboard, search, picture, errors } = props;
  const main = dashboard.addresses.find((address) => address.isMain);
  const usual = usualSearch(dashboard.name);
  const box = (name: keyof SearchWording) => ({
    id: `db-search-${name}`,
    className: "field",
    maxLength: SEARCH_MAX[name],
    placeholder: usual[name],
    value: search[name],
    onChange: (event: { target: { value: string } }) => props.onType({ ...search, [name]: event.target.value }),
    "aria-invalid": errors[name] ? (true as const) : undefined,
    "aria-describedby": errors[name] ? `db-search-${name}-error` : undefined,
  });
  const error = (name: keyof SearchWording) =>
    errors[name] ? (
      <p className="form-error" role="alert" id={`db-search-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  return (
    <section className="card db-card" aria-labelledby="db-search">
      <h2 className="h2" id="db-search">
        Search engines
      </h2>
      <p className="help db-help">
        What a search engine shows for this dashboard. It is listed under the main address only, with its own page list, the way each chair site already is. A chair&apos;s own
        domain is a separate site with its own listing, so nothing here changes theirs.
      </p>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          props.onSave();
        }}
      >
        <div className="db-fields">
          <div>
            <label className="lbl" htmlFor="db-search-title">
              Page title
            </label>
            <input type="text" {...box("title")} />
            {error("title")}
          </div>
          <div>
            <label className="lbl" htmlFor="db-search-address">
              Listed under
            </label>
            <input type="text" id="db-search-address" className="field db-fixed" readOnly value={main ? `https://${main.hostname}` : "No address yet"} />
          </div>
        </div>
        <div style={{ marginTop: 16 }}>
          <label className="lbl" htmlFor="db-search-description">
            Description
          </label>
          <textarea rows={2} style={{ display: "block", resize: "vertical", lineHeight: 1.5 }} {...box("description")} />
          {error("description")}
        </div>
        <div className="db-actions">
          <button type="submit" className="btn" aria-label="Save wording for search engines">
            Save wording
          </button>
        </div>
      </form>
      <ul className="db-rows db-rows-after">
        <li className="db-row db-row-wide">
          <div className="db-row-text">
            <div className="row-title">Let search engines list this page</div>
            <div className="row-note">{listingNote(dashboard)}</div>
          </div>
          <Switch
            label="Let search engines list this page"
            checked={dashboard.listed}
            // It can always be turned off.
            disabled={!dashboard.listed && (!dashboard.published || main?.status !== "connected")}
            onChange={(on) => switchListingAction(dashboard.id, on)}
          />
        </li>
        <li className="db-row db-picture db-share">
          {picture ? (
            // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, at a fixed small size
            <img src={picture} alt="Picture chosen for shared links" width={122} height={64} />
          ) : null}
          <div className="db-row-text">
            <div className="row-title">Picture for shared links</div>
            <div className="row-note">Shown when the address is shared in a message or on social media. Best at 1,200 by 630 pixels.</div>
          </div>
          {picture ? (
            <button type="button" className="btn" aria-label="Remove the picture for shared links" onClick={props.onNoPicture}>
              Remove
            </button>
          ) : null}
          <PictureButton name="shared links" idle={picture ? "Replace picture" : "Upload picture"} upload={(data) => uploadSharePictureAction(dashboard.id, data)} onDone={props.onUploaded} />
        </li>
      </ul>
      {props.children}
    </section>
  );
}

/* ------------------------------------------------------------------ rows with arrows and a switch */

const Chevron = ({ up }: { up: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
  </svg>
);

type OrderedItem<T extends string> = { id: T; name: string; note: string; label: string; on: boolean; always: boolean };

function OrderedList<T extends string>(props: { items: OrderedItem<T>[]; numbered?: boolean; onOrder: (ids: T[]) => void; onSwitch: (id: T, on: boolean) => Promise<SwitchResult> }) {
  const { items } = props;
  const [spoken, setSpoken] = useState("");
  const list = useRef<HTMLElement>(null);
  /** The arrow that gets the keyboard back once its row has moved. */
  const refocus = useRef<{ id: T; to: "up" | "down" } | null>(null);

  // In the same step as the move, so the keyboard is back before anything else can be pressed.
  useLayoutEffect(() => {
    const last = refocus.current;
    if (!last) return;
    refocus.current = null;
    const arrows = [...(list.current?.querySelectorAll<HTMLButtonElement>(`[data-arrow^="${last.id} "]`) ?? [])];
    // At the end of the list that arrow has nowhere to go, so the other one takes over.
    (arrows.find((arrow) => arrow.dataset.arrow === `${last.id} ${last.to}` && !arrow.disabled) ?? arrows.find((arrow) => !arrow.disabled))?.focus();
  });

  function move(index: number, to: "up" | "down") {
    const target = index + (to === "up" ? -1 : 1);
    const ids = items.map((item) => item.id);
    [ids[index], ids[target]] = [ids[target], ids[index]];
    refocus.current = { id: items[index].id, to };
    setSpoken(`${items[index].name} moved to position ${target + 1} of ${items.length}.`);
    props.onOrder(ids);
  }

  const rows = items.map((item, index) => (
    <li key={item.id} className="db-row" data-row={item.id}>
      {props.numbered ? <span className="db-number">{index + 1}</span> : null}
      <div className="db-row-text">
        <div className="row-title">{item.name}</div>
        <div className="row-note">{item.note}</div>
      </div>
      <span className="db-arrows">
        {(["up", "down"] as const).map((to) => (
          <button
            key={to}
            type="button"
            className="iconbtn"
            data-arrow={`${item.id} ${to}`}
            aria-label={`Move ${item.name} ${to}`}
            disabled={index === (to === "up" ? 0 : items.length - 1)}
            onClick={() => move(index, to)}
          >
            <Chevron up={to === "up"} />
          </button>
        ))}
      </span>
      {item.always ? <span className="db-always">Always on</span> : <Switch label={item.label} checked={item.on} onChange={(on) => props.onSwitch(item.id, on)} />}
    </li>
  ));
  return (
    <>
      {props.numbered ? (
        <ol className="db-rows" ref={list as RefObject<HTMLOListElement | null>}>
          {rows}
        </ol>
      ) : (
        <ul className="db-rows" ref={list as RefObject<HTMLUListElement | null>}>
          {rows}
        </ul>
      )}
      <p className="sr-only" role="status">
        {spoken}
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ Background pictures */

function BackgroundPictures(props: {
  dashboardId: string;
  backgrounds: LandingSettings["backgrounds"];
  onSwitch: (id: Background, on: boolean) => Promise<SwitchResult>;
  onOriginal: (id: Background) => void;
  onUploaded: (result: DashboardResult) => void;
  children: ReactNode;
}) {
  return (
    <section className="card db-card" aria-labelledby="db-pictures">
      <h2 className="h2" id="db-pictures">
        Background pictures
      </h2>
      <p className="help db-help">
        The dark sections are a solid color unless you switch a picture on. The picture sits under a blue tint so the words stay easy to read. Use a JPG or PNG at least 1,920
        pixels wide. The three here are the ones the front page templates already use.
      </p>
      <ul className="db-rows">
        {BACKGROUNDS.map((id) => {
          const { name, picture: original } = BACKGROUND_INFO[id];
          const { on, picture } = props.backgrounds[id];
          return (
            <li key={id} className="db-row db-picture" data-row={id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- an uploaded picture, at a fixed small size */}
              <img src={picture} alt={`Picture chosen for ${name}`} width={128} height={64} />
              <div className="db-row-text">
                <div className="row-title">{name}</div>
                <div className="row-note">{on ? "The picture shows, under a blue tint." : "Solid color now. Switch on to show the picture."}</div>
              </div>
              {picture !== original ? (
                <button type="button" className="btn" aria-label={`Use the original picture for ${name}`} onClick={() => props.onOriginal(id)}>
                  Use the original
                </button>
              ) : null}
              <PictureButton name={name} idle="Replace picture" upload={(data) => replacePictureAction(props.dashboardId, id, data)} onDone={props.onUploaded} />
              <Switch label={`Background picture for ${name}`} checked={on} onChange={(next) => props.onSwitch(id, next)} />
            </li>
          );
        })}
      </ul>
      {props.children}
    </section>
  );
}

function PictureButton(props: { name: string; idle: string; upload: (data: FormData) => Promise<DashboardResult>; onDone: (result: DashboardResult) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={`Picture file for ${props.name}`}
        accept="image/jpeg,image/png"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          const data = new FormData();
          data.set("file", file);
          // The server refuses a file larger than it will read at all.
          props.onDone(await props.upload(data).catch(() => ({ ok: false, message: "That file could not be uploaded. Check its size and try again." })));
          setBusy(false);
        }}
      />
      <button type="button" className="btn" disabled={busy} aria-label={`${props.idle} for ${props.name}`} onClick={() => input.current?.click()}>
        {busy ? "Uploading" : props.idle}
      </button>
    </>
  );
}
