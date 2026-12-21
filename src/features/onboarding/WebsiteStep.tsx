"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { MODE_INFO, MODES, type Mode } from "@/features/chair-page/rules";
import { DesignPicker } from "@/features/designs/DesignPicker";
import { pageDesign } from "@/features/designs/registry";
import { TEMPLATE_LABEL, TEMPLATES, type Template } from "@/features/front-page/settings";
import { Choices } from "@/ui/Choices";
import { saveWebsiteAction } from "./actions";
import { IDLE, StepActions, StepMessage, TextField } from "./parts";
import type { WebsiteView } from "./store";

/**
 * "Your website": the front page's template and footer, and where the
 * chair's own page lives. The template and footer go into the front
 * page's draft; the chair page, like its own screen, is live on Save.
 */
export function WebsiteStep(props: { slug: string; website: WebsiteView; previewHref: string; back: string | null; skip: string | null }) {
  const { website } = props;
  const [state, formAction, pending] = useActionState(saveWebsiteAction.bind(null, props.slug), IDLE);
  const errors = state.errors ?? {};
  const [template, setTemplate] = useState<Template>(website.template);
  const [businessLine, setBusinessLine] = useState(website.businessLine);
  const [address, setAddress] = useState(website.address);
  const [mode, setMode] = useState<Mode>(website.chairPage?.mode ?? "own");
  const [vistageUrl, setVistageUrl] = useState(website.chairPage?.vistageUrl ?? "");

  const data = JSON.stringify({ template, businessLine, address, chairPageMode: mode, vistageUrl });

  const designs = useRef<HTMLDivElement>(null);
  // Once a save has been answered the browser puts the three radios back as
  // they were first drawn, though the step still holds the design chosen.
  // After a refused save this shows that choice again.
  useEffect(() => {
    designs.current?.querySelectorAll<HTMLInputElement>('input[type="radio"]').forEach((radio) => {
      const chosen = radio.value === template;
      if (radio.checked !== chosen) radio.checked = chosen;
    });
  });

  return (
    <form action={formAction} className="gs-form" noValidate>
      <StepMessage state={state} />
      <input type="hidden" name="data" value={data} />

      {/* The snapshots are the owner's addition: a small picture of each design, from the design registry. */}
      <div ref={designs}>
        <DesignPicker
          legend="Front page design"
          name="template"
          className="gs-templates"
          optionClassName="gs-template"
          value={template}
          onChange={(value) => setTemplate(value as Template)}
          options={TEMPLATES.map((value) => ({ value, title: TEMPLATE_LABEL[value], snapshot: pageDesign(value, value).snapshots.frontPage }))}
        />
      </div>
      <p className="help">
        The three designs show your site in a different look. After you save this step,{" "}
        <a href={props.previewHref} target="_blank" rel="noreferrer">
          preview your front page
        </a>{" "}
        to see your choice. It opens in a new tab.
      </p>

      <section className="gs-part" aria-labelledby="gs-footer-h">
        <h3 className="gs-h3" id="gs-footer-h">
          The foot of every page
        </h3>
        <p className="help">The line at the bottom of every page. Both are the same two boxes as on Front page, under Footer and legal pages.</p>
        <div className="fields">
          <TextField
            id="gs-business"
            label="Business name line"
            value={businessLine}
            onChange={setBusinessLine}
            maxLength={200}
            placeholder="an Example Company, LLC Brand"
            help="Printed after your site name. Leave it empty if you have none."
            error={errors.businessLine}
          />
          <TextField id="gs-address" label="Address" value={address} onChange={setAddress} maxLength={300} error={errors.address} />
        </div>
      </section>

      {website.chairPage ? (
        <section className="gs-part" aria-labelledby="gs-chair-h">
          <h3 className="gs-h3" id="gs-chair-h">
            Where your chair page lives
          </h3>
          <p className="help">Wherever your site names you, your name leads here. Unlike the design above, this is live as soon as you save this step.</p>
          <Choices
            labelledBy="gs-chair-h"
            name="chairPageMode"
            value={mode}
            onChange={setMode}
            options={MODES.map((value) => ({ value, title: MODE_INFO[value].title, note: MODE_INFO[value].note }))}
          />
          {errors.chairPageMode ? <p className="form-error">{errors.chairPageMode}</p> : null}
          <div className="fields" style={{ marginTop: 14 }}>
            <TextField
              id="gs-vistage"
              label="Link to the page Vistage provides for you"
              type="url"
              value={vistageUrl}
              onChange={setVistageUrl}
              placeholder="https://www.vistage.com/..."
              wide
              help={mode === "own" ? "Not needed for a page on your own site. Add it and your page can link to it." : "Needed: this is where your name leads."}
              error={errors.vistageUrl}
            />
          </div>
        </section>
      ) : null}

      <StepActions back={props.back} skip={props.skip} pending={pending} />
    </form>
  );
}
