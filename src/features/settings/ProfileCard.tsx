"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ProfileView } from "./queries";

type Errors = Record<string, string> | undefined;

function Field(props: {
  id: string;
  name: string;
  label: string;
  type?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  wide?: boolean;
  error?: string;
}) {
  const errorId = `${props.id}-error`;
  return (
    <div className={props.wide ? "wide" : undefined}>
      <label className="lbl" htmlFor={props.id}>
        {props.label}
      </label>
      <input
        id={props.id}
        name={props.name}
        className="field"
        type={props.type ?? "text"}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder={props.placeholder}
        autoComplete={props.autoComplete ?? "off"}
        aria-invalid={props.error ? true : undefined}
        aria-describedby={props.error ? errorId : undefined}
      />
      {props.error ? (
        <p className="form-error" id={errorId}>
          {props.error}
        </p>
      ) : null}
    </div>
  );
}

/** Part 1 of Profile & integrations: one chair's own profile. */
export function ProfileCard(props: {
  profile: ProfileView | null;
  /** Where "Edit your Chair page" goes. Null when the Chair page is switched off. */
  chairPageHref: string | null;
  errors: Errors;
}) {
  const { profile, errors } = props;
  const [values, setValues] = useState(() => ({
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    title: profile?.title ?? "",
    company: profile?.company ?? "",
    phone: profile?.phone ?? "",
    publicEmail: profile?.publicEmail ?? "",
    cityState: profile?.cityState ?? "",
    linkedinUrl: profile?.linkedinUrl ?? "",
    bookingUrl: profile?.bookingUrl ?? "",
    shortBio: profile?.shortBio ?? "",
  }));
  const set = (name: keyof typeof values) => (value: string) => setValues((v) => ({ ...v, [name]: value }));

  const fileInput = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  function choosePhoto(file: File | undefined) {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    setPhotoNote("Save changes to keep this photo.");
    const probe = new window.Image();
    probe.onload = () => {
      if (probe.naturalWidth < 400 || probe.naturalHeight < 400) {
        setPhotoNote("That photo is smaller than 400 by 400 pixels, so it may look soft. Save changes to keep it.");
      }
    };
    probe.src = url;
  }

  const photo = preview ?? profile?.photoUrl ?? null;

  return (
    <section className="card" id="profile" aria-labelledby="pf-h">
      <h2 className="h2" id="pf-h">
        1. Your profile
      </h2>
      <p className="help">
        Your profile fills in your Chair page, your meeting pages and the emails sent in your name.
      </p>

      {!profile ? (
        <div className="note">
          The chair has not signed in yet. Their profile can be filled in once they have.
        </div>
      ) : (
        <>
          <input type="hidden" name="memberId" value={profile.memberId} />
          <div className="photo-row">
            <div className="photo-frame">
              {photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt="Your photo" />
              ) : (
                <div className="photo-empty">Your photo</div>
              )}
            </div>
            <div style={{ minWidth: 0 }}>
              <input
                ref={fileInput}
                type="file"
                name="photo"
                hidden
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => choosePhoto(event.target.files?.[0])}
              />
              <button
                type="button"
                className="btn"
                aria-describedby="pf-photo-help"
                onClick={() => fileInput.current?.click()}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 16V4M6 9l6-6 6 6M4 20h16" />
                </svg>{" "}
                Upload a photo
              </button>
              <p className="help" id="pf-photo-help">
                Square, at least 400 by 400 pixels.
              </p>
              <p role="status" className={errors?.photo ? "form-error" : photoNote ? "help" : "sr-only"}>
                {errors?.photo ?? photoNote ?? ""}
              </p>
            </div>
          </div>

          <div className="fields" style={{ marginTop: 14 }}>
            <Field id="pf-first" name="firstName" label="First name" value={values.firstName} onChange={set("firstName")} autoComplete="given-name" error={errors?.firstName} />
            <Field id="pf-last" name="lastName" label="Last name" value={values.lastName} onChange={set("lastName")} autoComplete="family-name" error={errors?.lastName} />
            <Field id="pf-title" name="title" label="Title" value={values.title} onChange={set("title")} placeholder="Vistage Chair" error={errors?.title} />
            <Field id="pf-co" name="company" label="Company or practice name" value={values.company} onChange={set("company")} error={errors?.company} />
            <Field id="pf-phone" name="phone" label="Phone" type="tel" value={values.phone} onChange={set("phone")} autoComplete="tel" error={errors?.phone} />
            <Field id="pf-email" name="publicEmail" label="Email people can reach you at" type="email" value={values.publicEmail} onChange={set("publicEmail")} error={errors?.publicEmail} />
            <Field id="pf-city" name="cityState" label="City and state" value={values.cityState} onChange={set("cityState")} error={errors?.cityState} />
            <Field id="pf-li" name="linkedinUrl" label="LinkedIn link" type="url" value={values.linkedinUrl} onChange={set("linkedinUrl")} error={errors?.linkedinUrl} />
            <Field id="pf-book" name="bookingUrl" label="Booking link" type="url" value={values.bookingUrl} onChange={set("bookingUrl")} placeholder="Your scheduling link" wide error={errors?.bookingUrl} />
            <div className="wide">
              <label className="lbl" htmlFor="pf-bio">
                Short bio
              </label>
              <textarea
                id="pf-bio"
                name="shortBio"
                className="field"
                rows={4}
                style={{ resize: "vertical" }}
                placeholder="Two or three sentences about you and the leaders you work with"
                value={values.shortBio}
                onChange={(event) => set("shortBio")(event.target.value)}
                aria-invalid={errors?.shortBio ? true : undefined}
                aria-describedby={errors?.shortBio ? "pf-bio-error" : undefined}
              />
              {errors?.shortBio ? (
                <p className="form-error" id="pf-bio-error">
                  {errors.shortBio}
                </p>
              ) : null}
            </div>
          </div>
        </>
      )}

      {props.chairPageHref ? (
        <div style={{ marginTop: 12 }}>
          <Link href={props.chairPageHref} className="arrow-link">
            Edit your Chair page{" "}
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Link>
        </div>
      ) : null}
    </section>
  );
}
