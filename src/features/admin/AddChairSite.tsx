"use client";

import { useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { slugify } from "@/server/tenancy/slugs";
import { createChairSiteAction, type FormState } from "./actions";
import { ACCOUNT_LEVELS, LEVEL_LABEL } from "@/features/access/levels";

const idle: FormState = { ok: false };

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" className="btn btn-primary" disabled={pending}>
      {pending ? "Creating the site" : "Create site and send invite"}
    </button>
  );
}

/** The "Add a chair site" button and the form it opens. */
export function AddChairSite({ rootDomain }: { rootDomain: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<FormState>(idle);
  // Held here so a refused submission keeps what was typed.
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [chairName, setChairName] = useState("");
  const [chairEmail, setChairEmail] = useState("");
  // Kept here, like the boxes above, so a mistake elsewhere in the form does not put it back to Free.
  const [level, setLevel] = useState("free");
  const titleId = useId();
  const shownSlug = slugTouched ? slug : slugify(name);

  async function submit(formData: FormData) {
    const result = await createChairSiteAction(idle, formData);
    setState(result);
    if (result.ok) {
      dialog.current?.close();
      setName("");
      setSlug("");
      setSlugTouched(false);
      setChairName("");
      setChairEmail("");
      setLevel("free");
    }
  }

  const error = (field: string) =>
    state.errors?.[field] ? (
      <p className="form-error" id={`${titleId}-${field}-error`}>
        {state.errors[field]}
      </p>
    ) : null;
  const described = (field: string) =>
    state.errors?.[field] ? `${titleId}-${field}-error` : undefined;

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => dialog.current?.showModal()}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add a chair site
      </button>

      {state.ok && state.message ? (
        <div role={state.emailFailed ? "alert" : "status"} className={state.emailFailed ? "notice notice-error" : "notice"} style={{ flexBasis: "100%" }}>
          {state.message}
        </div>
      ) : null}

      <dialog ref={dialog} className="sheet" aria-labelledby={titleId}>
        <form action={submit} className="sheet-body" noValidate>
          <h2 className="h2" id={titleId}>
            Add a chair site
          </h2>
          <p className="help">
            The site starts with the launch defaults in the Feature access table. The chair gets an
            email with a link to set their password.
          </p>

          <div className="form-grid" style={{ marginTop: 18 }}>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-name`}>
                Site name
              </label>
              <input
                id={`${titleId}-name`}
                name="siteName"
                className="field"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={state.errors?.siteName ? true : undefined}
                aria-describedby={described("siteName")}
              />
              {error("siteName")}
            </div>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-slug`}>
                Site address
              </label>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <input
                  id={`${titleId}-slug`}
                  name="slug"
                  className="field"
                  style={{ flex: "1 1 180px", width: "auto" }}
                  type="text"
                  required
                  maxLength={40}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={shownSlug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                  aria-invalid={state.errors?.slug ? true : undefined}
                  aria-describedby={`${titleId}-slug-help ${described("slug") ?? ""}`.trim()}
                />
                <span style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>.{rootDomain}</span>
              </div>
              <p className="help" id={`${titleId}-slug-help`}>
                The address the site works at from day one. The chair can connect their own domain later.
              </p>
              {error("slug")}
            </div>
            <div>
              <label className="lbl" htmlFor={`${titleId}-chair`}>
                Chair&apos;s name
              </label>
              <input
                id={`${titleId}-chair`}
                name="chairName"
                className="field"
                type="text"
                required
                maxLength={120}
                autoComplete="off"
                value={chairName}
                onChange={(e) => setChairName(e.target.value)}
                aria-invalid={state.errors?.chairName ? true : undefined}
                aria-describedby={described("chairName")}
              />
              {error("chairName")}
            </div>
            <div>
              <label className="lbl" htmlFor={`${titleId}-email`}>
                Chair&apos;s email address
              </label>
              <input
                id={`${titleId}-email`}
                name="chairEmail"
                className="field"
                type="email"
                required
                autoComplete="off"
                placeholder="name@company.com"
                value={chairEmail}
                onChange={(e) => setChairEmail(e.target.value)}
                aria-invalid={state.errors?.chairEmail ? true : undefined}
                aria-describedby={described("chairEmail")}
              />
              {error("chairEmail")}
            </div>
            <div className="wide">
              <label className="lbl" htmlFor={`${titleId}-level`}>
                Account level
              </label>
              <select id={`${titleId}-level`} name="level" className="field" value={level} onChange={(e) => setLevel(e.target.value)} aria-describedby={`${titleId}-level-help`}>
                {ACCOUNT_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {LEVEL_LABEL[level]}
                  </option>
                ))}
              </select>
              <p className="help" id={`${titleId}-level-help`}>
                Free is one page with its request form. Paid and Complimentary have everything switched on in Feature access. You can change it later under Account levels.
              </p>
            </div>
          </div>

          {!state.ok && state.message ? (
            <div role="alert" className="notice notice-error">
              {state.message}
            </div>
          ) : null}

          <div className="sheet-actions">
            <button type="button" className="btn" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
            <SubmitButton />
          </div>
        </form>
      </dialog>
    </>
  );
}
