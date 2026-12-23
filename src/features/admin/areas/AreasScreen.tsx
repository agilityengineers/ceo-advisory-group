"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { US_STATES } from "@/features/leads/rules";
import type { AreaChair } from "@/server/area-pages";
import { Switch } from "@/ui/Switch";
import { createAreaAction, removeAreaAction, saveAreaAction, setAreaLinksAction, type AreaResult } from "./actions";
import { AREA_TYPES } from "./rules";
import type { AreasView, AreaView } from "./store";
import "./areas.css";

/**
 * Super admin, Areas: pages on the main site that list the chairs in one
 * place. There is no drawing for this screen: it is built from the parts
 * All chair sites is drawn with.
 */
export function AreasScreen({ view, origin }: { view: AreasView; origin: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<AreaResult | null>(null);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [type, setType] = useState("");

  const add = () => {
    setSaid(null);
    startTransition(async () => {
      const result = await createAreaAction(state, city, type);
      setSaid(result);
      if (result.ok) {
        setCity("");
        setType("");
        router.refresh();
      }
    });
  };

  return (
    <>
      <section className="card" aria-labelledby="ar-add-h" style={{ marginTop: 22 }}>
        <h2 className="h2" id="ar-add-h">
          Add an area
        </h2>
        <p className="help" style={{ maxWidth: 860 }}>
          An area page lists the chairs in one place, at an address on the main site made from the state, the city and, for a narrower page, the group type. Nobody
          is put on a page by itself: you choose the chairs and their order, and visitors see the page only once you publish it.
        </p>
        <div className="ar-add">
          <div>
            <label className="lbl" htmlFor="ar-state">
              State
            </label>
            <select id="ar-state" className="field" value={state} onChange={(event) => setState(event.target.value)} aria-invalid={said?.errors?.state ? true : undefined}>
              <option value="">Choose a state</option>
              {US_STATES.map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="lbl" htmlFor="ar-city">
              City
            </label>
            <input id="ar-city" className="field" type="text" maxLength={80} value={city} onChange={(event) => setCity(event.target.value)} aria-invalid={said?.errors?.city ? true : undefined} />
          </div>
          <div>
            <label className="lbl" htmlFor="ar-type">
              Group type
            </label>
            <select id="ar-type" className="field" value={type} onChange={(event) => setType(event.target.value)}>
              <option value="">Every group type</option>
              {AREA_TYPES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={add}>
            Add area
          </button>
        </div>
        <p role={said && !said.ok ? "alert" : "status"} className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
          {said ? [said.message, ...Object.values(said.errors ?? {})].filter((line, index, all) => all.indexOf(line) === index).join(" ") : ""}
        </p>
      </section>

      <section className="card card-gap" aria-labelledby="ar-links-h">
        <h2 className="h2" id="ar-links-h">
          On the main site&apos;s front page
        </h2>
        <div className="ar-switch">
          <Switch label="Link to the area pages from the main site's front page" checked={view.linksOn} onChange={async (next) => setAreaLinksAction(next)} />
          <p className="help">
            With this on, the main site&apos;s front page shows a short list of your published area pages, above its footer. Links from the front page are what help
            these pages, and the chairs on them, be found by search engines.
          </p>
        </div>
      </section>

      {view.areas.length === 0 ? (
        <section className="card card-gap" aria-label="Area pages">
          <p className="prose">There are no area pages yet. Add the first one above.</p>
        </section>
      ) : (
        view.areas.map((area) => <AreaCard key={`${area.id}:${area.memberIds.join(",")}:${area.published}`} area={area} chairs={view.chairs} host={view.host} origin={origin} />)
      )}
    </>
  );
}

/** One area page: its heading and opening, the chairs on it in order, and whether visitors see it. */
function AreaCard({ area, chairs, host, origin }: { area: AreaView; chairs: AreaChair[]; host: string | null; origin: string | null }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<AreaResult | null>(null);
  const [title, setTitle] = useState(area.title);
  const [intro, setIntro] = useState(area.intro);
  const [memberIds, setMemberIds] = useState(area.memberIds);
  const [published, setPublished] = useState(area.published);
  const [adding, setAdding] = useState("");
  const id = `ar-${area.id}`;
  const on = memberIds.flatMap((memberId) => chairs.filter((chair) => chair.memberId === memberId));
  const off = chairs.filter((chair) => !memberIds.includes(chair.memberId));
  const address = `${host ?? "the main site"}/of/${area.path}`;

  const run = (work: () => Promise<AreaResult>) => {
    setSaid(null);
    startTransition(async () => {
      const result = await work();
      setSaid(result);
      if (result.ok) router.refresh();
    });
  };
  const move = (index: number, by: number) =>
    setMemberIds((all) => {
      const next = [...all];
      const [taken] = next.splice(index, 1);
      next.splice(index + by, 0, taken);
      return next;
    });

  return (
    <section className="card card-gap ar-area" aria-labelledby={`${id}-h`} data-area={area.path}>
      <div className="ar-head">
        <h2 className="h2" id={`${id}-h`}>
          {area.title}
        </h2>
        <span className={area.published ? "pill pill-ok" : "pill"}>{area.published ? "Published" : "Not published"}</span>
      </div>
      <p className="help break-all">
        {area.published && origin ? (
          <a className="ar-link" href={`${origin}/of/${area.path}`} target="_blank" rel="noopener">
            {address}
          </a>
        ) : (
          address
        )}
      </p>

      <div className="form-grid" style={{ marginTop: 14 }}>
        <div className="wide">
          <label className="lbl" htmlFor={`${id}-title`}>
            Heading
          </label>
          <input id={`${id}-title`} className="field" type="text" maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} aria-invalid={said?.errors?.title ? true : undefined} />
        </div>
        <div className="wide">
          <label className="lbl" htmlFor={`${id}-intro`}>
            Opening
          </label>
          <textarea id={`${id}-intro`} className="field" rows={3} maxLength={600} value={intro} onChange={(event) => setIntro(event.target.value)} aria-describedby={`${id}-intro-help`} />
          <p className="help" id={`${id}-intro-help`}>
            A few sentences under the heading. Search engines show them under the page&apos;s title.
          </p>
        </div>
      </div>

      <h3 className="lbl" style={{ marginTop: 16 }}>
        Chairs on this page, in order
      </h3>
      {on.length === 0 ? (
        <p className="help">Nobody yet. Add a chair below.</p>
      ) : (
        <ol className="ar-chairs">
          {on.map((chair, index) => (
            <li key={chair.memberId}>
              <div>
                <div className="row-title">{chair.name}</div>
                <div className="row-note">{[chair.siteName, chair.city, chair.place.kind === "free" ? "Free account" : ""].filter(Boolean).join(" · ")}</div>
              </div>
              <div className="ar-row-actions">
                <button type="button" className="btn btn-small" disabled={index === 0} aria-label={`Move up: ${chair.name}`} onClick={() => move(index, -1)}>
                  Move up
                </button>
                <button type="button" className="btn btn-small" disabled={index === on.length - 1} aria-label={`Move down: ${chair.name}`} onClick={() => move(index, 1)}>
                  Move down
                </button>
                <button type="button" className="btn btn-small" aria-label={`Take off: ${chair.name}`} onClick={() => setMemberIds((all) => all.filter((one) => one !== chair.memberId))}>
                  Take off
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <div className="ar-add-chair">
        <div>
          <label className="lbl" htmlFor={`${id}-chair`}>
            Add a chair
          </label>
          <select id={`${id}-chair`} className="field" value={adding} onChange={(event) => setAdding(event.target.value)}>
            <option value="">{off.length === 0 ? "Every chair with a page is on it" : "Choose a chair"}</option>
            {off.map((chair) => (
              <option key={chair.memberId} value={chair.memberId}>
                {chair.name} ({[chair.siteName, chair.city].filter(Boolean).join(", ")})
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="btn"
          disabled={!adding}
          onClick={() => {
            setMemberIds((all) => [...all, adding]);
            setAdding("");
          }}
        >
          Add to page
        </button>
      </div>

      <label className="ar-publish">
        <input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} /> Published: visitors can open this page
      </label>

      <div className="ar-actions">
        <button type="button" className="btn btn-primary" disabled={pending} onClick={() => run(() => saveAreaAction(area.id, { title, intro, memberIds, published }))}>
          Save
        </button>
        <button
          type="button"
          className="btn"
          disabled={pending}
          onClick={() => {
            if (window.confirm(`Delete the page for ${area.title}? Its address will not be found.`)) run(() => removeAreaAction(area.id));
          }}
        >
          Delete this page
        </button>
      </div>
      <p role={said && !said.ok ? "alert" : "status"} className={said ? (said.ok ? "help" : "form-error") : "sr-only"}>
        {said ? [said.message, ...Object.values(said.errors ?? {})].filter((line, index, all) => all.indexOf(line) === index).join(" ") : ""}
      </p>
    </section>
  );
}
