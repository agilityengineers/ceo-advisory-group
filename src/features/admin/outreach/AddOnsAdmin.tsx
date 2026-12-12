"use client";

import { useState, useTransition } from "react";
import { AUDIENCES, AUDIENCE_LABEL, type AddOnAudience } from "@/features/add-ons/rules";
import { ArrowIcon, PlusIcon } from "@/features/add-ons/icons";
import { Switch } from "@/ui/Switch";
import { saveAddOnAction, setAddOnAudienceAction, switchAddOnAction } from "./actions";
import { Sheet } from "./Sheet";
import type { AddOnRowView } from "./types";

/** Add an add-on, or edit one: name, description, link, logo and picture. */
function AddOnForm(props: { addOn: AddOnRowView | null; open: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState("");
  const addOn = props.addOn;
  const close = () => {
    setErrors({});
    setProblem("");
    props.onClose();
  };
  const error = (name: string) =>
    errors[name] ? (
      <p className="form-error" id={`ao-edit-${name}-error`}>
        {errors[name]}
      </p>
    ) : null;
  const describe = (name: string) => (errors[name] ? `ao-edit-${name}-error` : undefined);
  return (
    <Sheet open={props.open} title={addOn ? `Edit ${addOn.name}` : "Add an add-on"} onClose={close}>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          startTransition(async () => {
            const result = await saveAddOnAction(data);
            if (result.ok) {
              close();
              props.onSaved(result.message ?? "Saved.");
            } else {
              setErrors(result.errors ?? {});
              setProblem(result.errors ? "" : result.message);
            }
          });
        }}
      >
        {addOn ? <input type="hidden" name="id" value={addOn.id} /> : null}
        <div className="form-grid" style={{ marginTop: 16 }}>
          <div className="wide">
            <label className="lbl" htmlFor="ao-edit-name">
              Name
            </label>
            <input id="ao-edit-name" name="name" className="field" type="text" maxLength={80} required defaultValue={addOn?.name ?? ""} aria-invalid={errors.name ? true : undefined} aria-describedby={describe("name")} />
            {error("name")}
          </div>
          <div className="wide">
            <label className="lbl" htmlFor="ao-edit-description">
              Description
            </label>
            <textarea
              id="ao-edit-description"
              name="description"
              className="field"
              rows={3}
              maxLength={300}
              required
              defaultValue={addOn?.description ?? ""}
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={describe("description")}
            />
            {error("description")}
          </div>
          <div className="wide">
            <label className="lbl" htmlFor="ao-edit-link">
              Link
            </label>
            <input
              id="ao-edit-link"
              name="link"
              className="field"
              type="url"
              maxLength={500}
              required
              placeholder="https://"
              defaultValue={addOn?.link ?? ""}
              aria-invalid={errors.link ? true : undefined}
              aria-describedby={describe("link")}
            />
            {error("link")}
          </div>
          <div className="wide">
            <label className="lbl" htmlFor="ao-edit-logo">
              Logo
            </label>
            <input id="ao-edit-logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="co-file" aria-describedby="ao-edit-logo-help" />
            <p className="help" id="ao-edit-logo-help">
              {addOn?.logoUrl ? "A logo is set. Choose a file to replace it. " : "No logo yet: the Logo box shows. "}A square PNG, JPG or WebP image of up to 2 MB.
            </p>
            {addOn?.logoUrl ? (
              <label className="co-check">
                <input type="checkbox" name="removeLogo" value="yes" /> Remove the logo
              </label>
            ) : null}
          </div>
          <div className="wide">
            <label className="lbl" htmlFor="ao-edit-picture">
              Picture
            </label>
            <input id="ao-edit-picture" name="picture" type="file" accept="image/png,image/jpeg,image/webp" className="co-file" aria-describedby="ao-edit-picture-help" />
            <p className="help" id="ao-edit-picture-help">
              {addOn?.pictureUrl ? "A picture is set. Choose a file to replace it. " : "No picture yet: a plain box shows. "}A wide picture of the add-on&apos;s website, JPG, PNG or WebP, up to 5 MB.
            </p>
            {addOn?.pictureUrl ? (
              <label className="co-check">
                <input type="checkbox" name="removePicture" value="yes" /> Remove the picture
              </label>
            ) : null}
          </div>
        </div>
        {problem ? (
          <div role="alert" className="notice notice-error">
            {problem}
          </div>
        ) : null}
        <div className="sheet-actions">
          <button type="button" className="btn" onClick={close}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? "Saving" : addOn ? "Save" : "Add add-on"}
          </button>
        </div>
      </form>
    </Sheet>
  );
}

function AudienceSelect({ addOn, onSaid }: { addOn: AddOnRowView; onSaid: (message: string) => void }) {
  const [value, setValue] = useState<AddOnAudience>(addOn.audience);
  const [, startTransition] = useTransition();
  return (
    <select
      aria-label={`Who sees ${addOn.name}`}
      className="field co-who"
      value={value}
      onChange={(event) => {
        const next = event.target.value as AddOnAudience;
        const before = value;
        setValue(next);
        startTransition(async () => {
          const result = await setAddOnAudienceAction(addOn.id, next);
          if (!result.ok) setValue(before);
          onSaid(result.ok ? `${addOn.name}: ${AUDIENCE_LABEL[next].toLowerCase()} see it.` : result.message);
        });
      }}
    >
      {AUDIENCES.map((audience) => (
        <option key={audience} value={audience}>
          {AUDIENCE_LABEL[audience]}
        </option>
      ))}
    </select>
  );
}

/** Chair outreach, Add-ons: the products on every chair's Add-ons page. */
export function AddOnsAdmin(props: { addOns: AddOnRowView[]; ownAddOnsPage: string | null; children?: React.ReactNode }) {
  const [editing, setEditing] = useState<AddOnRowView | null>(null);
  const [adding, setAdding] = useState(false);
  const [said, setSaid] = useState("");
  const shown = props.addOns.filter((addOn) => addOn.promoted);
  return (
    <section className="card co-brands" id="brands" aria-labelledby="br-h">
      <div className="co-card-head">
        <h2 className="h2" id="br-h">
          Add-ons
        </h2>
        <button type="button" className="btn" onClick={() => setAdding(true)}>
          <PlusIcon /> Add an add-on
        </button>
      </div>
      <p className="help" style={{ maxWidth: 820 }}>
        These are the products on the Add-ons page in every chair&apos;s dashboard. Switch one off to hide it. Edit a name, description, link, logo or picture, or add another add-on, tool or system.
      </p>
      <p role="status" id="co-brands-said" className={said ? "help co-ok" : "sr-only"}>
        {said}
      </p>
      <div className="co-brands-cols">
        <div className="co-brands-list">
          {props.addOns.map((addOn) => (
            <div key={addOn.id} className="co-brand" data-add-on={addOn.name}>
              <div className="co-brand-switch">
                <Switch label={`Promote ${addOn.name} to chairs`} checked={addOn.promoted} onChange={(next) => switchAddOnAction(addOn.id, next)} />
              </div>
              <div className="co-brand-info">
                <div className="co-brand-name">{addOn.name}</div>
                <div className="co-brand-desc">{addOn.description}</div>
                <div className="co-brand-links">
                  <a href={addOn.link} target="_blank" rel="noopener noreferrer">
                    {addOn.host}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                  <button type="button" className="co-linkbtn" onClick={() => setEditing(addOn)}>
                    Edit<span className="sr-only"> {addOn.name}</span>
                  </button>
                </div>
              </div>
              <div className="co-brand-who">
                <AudienceSelect addOn={addOn} onSaid={setSaid} />
              </div>
            </div>
          ))}
        </div>
        <div className="co-brands-side">
          <div className="co-preview">
            <div className="co-preview-kicker">
              What a chair sees on {props.ownAddOnsPage ? <a href={props.ownAddOnsPage}>their Add-ons page</a> : "their Add-ons page"}
            </div>
            <div className="co-preview-title">More ways to build your authority</div>
            <div className="co-tiles">
              {shown.map((addOn) => (
                <div key={addOn.id} className="co-tile">
                  <div className="co-tile-bar" />
                  <div className="co-tile-name">{addOn.name}</div>
                  <p className="co-tile-desc">{addOn.description}</p>
                  <div className="co-tile-visit">
                    Visit the site <ArrowIcon />
                  </div>
                </div>
              ))}
              {shown.length === 0 ? <div className="co-tile-none">No add-on is on, so the Add-ons page is empty.</div> : null}
            </div>
          </div>
          {props.children}
        </div>
      </div>
      <AddOnForm addOn={editing} open={editing !== null} onClose={() => setEditing(null)} onSaved={setSaid} />
      <AddOnForm addOn={null} open={adding} onClose={() => setAdding(false)} onSaved={setSaid} />
    </section>
  );
}
