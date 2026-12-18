"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { ProfileView } from "@/features/settings/queries";
import { saveAboutAction } from "./actions";
import { IDLE, StepActions, StepMessage, TextField } from "./parts";

/**
 * "About you": the chair's own profile. The same fields, with the same
 * names, as "Your profile" on Profile & integrations, saved to the same place.
 */
export function AboutStep(props: { slug: string; profile: ProfileView; back: string | null; skip: string | null }) {
  const { profile } = props;
  const [state, formAction, pending] = useActionState(saveAboutAction.bind(null, props.slug), IDLE);
  const errors = state.errors ?? {};
  const [values, setValues] = useState(() => ({
    firstName: profile.firstName,
    lastName: profile.lastName,
    title: profile.title,
    company: profile.company,
    phone: profile.phone,
    publicEmail: profile.publicEmail,
    cityState: profile.cityState,
    linkedinUrl: profile.linkedinUrl,
    bookingUrl: profile.bookingUrl,
    shortBio: profile.shortBio,
  }));
  const set = (name: keyof typeof values) => (value: string) => setValues((current) => ({ ...current, [name]: value }));

  const fileInput = useRef<HTMLInputElement>(null);
  // The chosen photo, and the answer on screen when it was chosen: a save
  // that is refused empties the file box, so the photo must be chosen again.
  const [chosen, setChosen] = useState<{ url: string; during: typeof state } | null>(null);
  useEffect(
    () => () => {
      if (chosen) URL.revokeObjectURL(chosen.url);
    },
    [chosen],
  );

  function choosePhoto(file: File | undefined) {
    if (!file) return;
    setChosen({ url: URL.createObjectURL(file), during: state });
  }

  const waiting = chosen && chosen.during === state ? chosen.url : null;
  const photo = waiting ?? profile.photoUrl;
  const photoNote = waiting ? "Save this step to keep the photo." : chosen ? "Choose your photo again. It was not kept." : null;

  return (
    <form action={formAction} className="gs-form" noValidate>
      <StepMessage state={state} />

      <div className="gs-photo-row" style={{ marginTop: 14 }}>
        <div className="gs-photo">
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="Your photo" />
          ) : (
            <div className="gs-photo-empty">Your photo</div>
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <input ref={fileInput} type="file" name="photo" hidden accept="image/jpeg,image/png,image/webp" onChange={(event) => choosePhoto(event.target.files?.[0])} />
          <button type="button" className="btn" aria-describedby="gs-photo-help" onClick={() => fileInput.current?.click()}>
            Upload a photo
          </button>
          <p className="help" id="gs-photo-help">
            Square, at least 400 by 400 pixels. You can add it later.
          </p>
          <p role="status" className={errors.photo ? "form-error" : photoNote ? "help" : "sr-only"}>
            {errors.photo ?? photoNote ?? ""}
          </p>
        </div>
      </div>

      <div className="fields" style={{ marginTop: 16 }}>
        <TextField id="gs-first" name="firstName" label="First name" value={values.firstName} onChange={set("firstName")} autoComplete="given-name" error={errors.firstName} />
        <TextField id="gs-last" name="lastName" label="Last name" value={values.lastName} onChange={set("lastName")} autoComplete="family-name" error={errors.lastName} />
        <TextField id="gs-title" name="title" label="Title" value={values.title} onChange={set("title")} placeholder="Vistage Chair" error={errors.title} />
        <TextField id="gs-company" name="company" label="Company or practice name" value={values.company} onChange={set("company")} error={errors.company} />
        <TextField id="gs-phone" name="phone" label="Phone" type="tel" value={values.phone} onChange={set("phone")} autoComplete="tel" error={errors.phone} />
        <TextField
          id="gs-email"
          name="publicEmail"
          label="Email people can reach you at"
          type="email"
          value={values.publicEmail}
          onChange={set("publicEmail")}
          autoComplete="email"
          error={errors.publicEmail}
        />
        <TextField id="gs-city" name="cityState" label="City and state" value={values.cityState} onChange={set("cityState")} error={errors.cityState} />
        <TextField id="gs-linkedin" name="linkedinUrl" label="LinkedIn link" type="url" value={values.linkedinUrl} onChange={set("linkedinUrl")} error={errors.linkedinUrl} />
        <TextField
          id="gs-booking"
          name="bookingUrl"
          label="Booking link"
          type="url"
          value={values.bookingUrl}
          onChange={set("bookingUrl")}
          placeholder="Your scheduling link"
          wide
          help="Where people choose a time to talk with you, such as your Calendly link. Book a CEO Interview on your site sends them here."
          error={errors.bookingUrl}
        />
        <div className="wide">
          <label className="lbl" htmlFor="gs-bio">
            Short bio
          </label>
          <textarea
            id="gs-bio"
            name="shortBio"
            className="field"
            rows={4}
            style={{ resize: "vertical" }}
            placeholder="Two or three sentences about you and the leaders you work with"
            value={values.shortBio}
            onChange={(event) => set("shortBio")(event.target.value)}
            aria-invalid={errors.shortBio ? true : undefined}
            aria-describedby={errors.shortBio ? "gs-bio-error" : undefined}
          />
          {errors.shortBio ? (
            <p className="form-error" id="gs-bio-error">
              {errors.shortBio}
            </p>
          ) : null}
        </div>
      </div>

      <StepActions back={props.back} skip={props.skip} pending={pending} />
    </form>
  );
}
