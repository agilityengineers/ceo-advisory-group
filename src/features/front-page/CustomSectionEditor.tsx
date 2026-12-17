"use client";

import { useRef, useState } from "react";
import { uploadSectionImageAction, type FrontPageResult } from "./actions";
import { CUSTOM_SECTION_KIND_LABEL, type CustomSection } from "./settings";

/* eslint-disable @next/next/no-img-element */

export function CustomSectionEditor(props: {
  slug: string;
  section: CustomSection;
  onSave: (section: CustomSection) => Promise<boolean>;
  onRemove: () => void;
  onUploaded: (result: FrontPageResult) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<CustomSection>(props.section);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savedNote, setSavedNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Sync uploaded image path when parent updates the section's image
  const currentImage = props.section.kind === "text-image" ? props.section.image : "";
  const effectiveDraft =
    draft.kind === "text-image" && currentImage !== draft.image && props.section.kind === "text-image"
      ? { ...draft, image: currentImage }
      : draft;

  async function save() {
    setSaving(true);
    setSavedNote(null);
    const ok = await props.onSave(effectiveDraft);
    setSaving(false);
    if (ok) setSavedNote("Saved to your draft.");
  }

  return (
    <div className="fp-cs-editor" data-custom-editor={props.section.id}>
      <div className="fp-cs-editor-head">
        <strong>{CUSTOM_SECTION_KIND_LABEL[props.section.kind]} section</strong>
        <button type="button" className="btn btn-sm" onClick={props.onClose}>
          Close
        </button>
      </div>

      <div>
        <label className="lbl" htmlFor={`cs-h-${draft.id}`}>Heading</label>
        <input
          id={`cs-h-${draft.id}`}
          type="text"
          className="field"
          maxLength={160}
          value={effectiveDraft.heading}
          onChange={(e) => setDraft({ ...effectiveDraft, heading: e.target.value })}
        />
      </div>

      {effectiveDraft.kind === "text-image" ? (
        <>
          <div>
            <label className="lbl" htmlFor={`cs-b-${draft.id}`}>Text</label>
            <textarea
              id={`cs-b-${draft.id}`}
              className="field fp-cs-text"
              rows={5}
              maxLength={4000}
              value={effectiveDraft.body}
              onChange={(e) => setDraft({ ...effectiveDraft, body: e.target.value })}
            />
            <p className="help">Leave an empty line between paragraphs. Start a line with &ldquo;- &rdquo; to make a list.</p>
          </div>

          <div>
            <div className="lbl">Image (optional)</div>
            <div className="fp-cs-img-row">
              {effectiveDraft.image ? (
                <img className="fp-cs-thumb" src={effectiveDraft.image} alt={effectiveDraft.imageAlt || ""} />
              ) : null}
              <input
                ref={fileRef}
                type="file"
                hidden
                accept="image/jpeg,image/png,image/webp"
                aria-label="Upload section image"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file) return;
                  setUploading(true);
                  const form = new FormData();
                  form.append("file", file);
                  const result = await uploadSectionImageAction(props.slug, draft.id, form);
                  setUploading(false);
                  props.onUploaded(result);
                }}
              />
              <button type="button" className="btn btn-sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                {uploading ? "Uploading" : effectiveDraft.image ? "Replace image" : "Upload image"}
              </button>
              {effectiveDraft.image ? (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setDraft({ ...effectiveDraft, image: "", imageAlt: "" })}
                >
                  Remove image
                </button>
              ) : null}
            </div>
          </div>

          {effectiveDraft.image ? (
            <div className="fp-cs-two">
              <div>
                <label className="lbl" htmlFor={`cs-alt-${draft.id}`}>Describe the image, for people who cannot see it</label>
                <input
                  id={`cs-alt-${draft.id}`}
                  type="text"
                  className="field"
                  maxLength={200}
                  value={effectiveDraft.imageAlt}
                  onChange={(e) => setDraft({ ...effectiveDraft, imageAlt: e.target.value })}
                />
              </div>
              <div>
                <label className="lbl" htmlFor={`cs-side-${draft.id}`}>Where the image goes</label>
                <select
                  id={`cs-side-${draft.id}`}
                  className="field"
                  value={effectiveDraft.imageSide}
                  onChange={(e) =>
                    setDraft({ ...effectiveDraft, imageSide: e.target.value === "left" ? "left" : "right" })
                  }
                >
                  <option value="right">Right of the text</option>
                  <option value="left">Left of the text</option>
                </select>
              </div>
            </div>
          ) : null}

          <div className="fp-cs-two">
            <div>
              <label className="lbl" htmlFor={`cs-bl-${draft.id}`}>Words on the button (optional)</label>
              <input
                id={`cs-bl-${draft.id}`}
                type="text"
                className="field"
                maxLength={80}
                placeholder="Book a CEO Interview"
                value={effectiveDraft.buttonLabel}
                onChange={(e) => setDraft({ ...effectiveDraft, buttonLabel: e.target.value })}
              />
            </div>
            <div>
              <label className="lbl" htmlFor={`cs-bu-${draft.id}`}>Where the button goes</label>
              <input
                id={`cs-bu-${draft.id}`}
                type="text"
                className="field"
                maxLength={500}
                placeholder="/interview or https://example.com/page"
                value={effectiveDraft.buttonLink}
                onChange={(e) => setDraft({ ...effectiveDraft, buttonLink: e.target.value })}
              />
            </div>
          </div>
        </>
      ) : null}

      {effectiveDraft.kind === "callout" ? (
        <>
          <div>
            <label className="lbl" htmlFor={`cs-cb-${draft.id}`}>Text</label>
            <textarea
              id={`cs-cb-${draft.id}`}
              className="field fp-cs-text"
              rows={3}
              maxLength={1200}
              value={effectiveDraft.body}
              onChange={(e) => setDraft({ ...effectiveDraft, body: e.target.value })}
            />
          </div>
          <div className="fp-cs-two">
            <div>
              <label className="lbl" htmlFor={`cs-cbl-${draft.id}`}>Words on the button</label>
              <input
                id={`cs-cbl-${draft.id}`}
                type="text"
                className="field"
                maxLength={80}
                value={effectiveDraft.buttonLabel}
                onChange={(e) => setDraft({ ...effectiveDraft, buttonLabel: e.target.value })}
              />
            </div>
            <div>
              <label className="lbl" htmlFor={`cs-cbu-${draft.id}`}>Where the button goes</label>
              <input
                id={`cs-cbu-${draft.id}`}
                type="text"
                className="field"
                maxLength={500}
                placeholder="/interview or https://example.com/page"
                value={effectiveDraft.buttonLink}
                onChange={(e) => setDraft({ ...effectiveDraft, buttonLink: e.target.value })}
              />
            </div>
          </div>
        </>
      ) : null}

      {effectiveDraft.kind === "highlights" ? (
        <>
          <div>
            <label className="lbl" htmlFor={`cs-hi-${draft.id}`}>Opening line (optional)</label>
            <input
              id={`cs-hi-${draft.id}`}
              type="text"
              className="field"
              maxLength={600}
              value={effectiveDraft.intro}
              onChange={(e) => setDraft({ ...effectiveDraft, intro: e.target.value })}
            />
          </div>
          <div className="fp-cs-items">
            {effectiveDraft.items.map((item, idx) => (
              <div key={idx} className="fp-cs-item">
                <div className="fp-cs-item-head">
                  <span>Card {idx + 1}</span>
                  {effectiveDraft.items.length > 1 ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Remove card ${idx + 1}`}
                      onClick={() =>
                        setDraft({
                          ...effectiveDraft,
                          items: effectiveDraft.items.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <div className="fp-cs-two">
                  <div>
                    <label className="lbl" htmlFor={`cs-hv-${draft.id}-${idx}`}>Figure (optional)</label>
                    <input
                      id={`cs-hv-${draft.id}-${idx}`}
                      type="text"
                      className="field"
                      maxLength={40}
                      placeholder="12–16"
                      value={item.value}
                      onChange={(e) =>
                        setDraft({
                          ...effectiveDraft,
                          items: effectiveDraft.items.map((it, i) => (i === idx ? { ...it, value: e.target.value } : it)),
                        })
                      }
                    />
                  </div>
                  <div>
                    <label className="lbl" htmlFor={`cs-ht-${draft.id}-${idx}`}>Title</label>
                    <input
                      id={`cs-ht-${draft.id}-${idx}`}
                      type="text"
                      className="field"
                      maxLength={120}
                      value={item.title}
                      onChange={(e) =>
                        setDraft({
                          ...effectiveDraft,
                          items: effectiveDraft.items.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it)),
                        })
                      }
                    />
                  </div>
                </div>
                <div>
                  <label className="lbl" htmlFor={`cs-hx-${draft.id}-${idx}`}>Description</label>
                  <textarea
                    id={`cs-hx-${draft.id}-${idx}`}
                    className="field fp-cs-text"
                    rows={2}
                    maxLength={500}
                    value={item.text}
                    onChange={(e) =>
                      setDraft({
                        ...effectiveDraft,
                        items: effectiveDraft.items.map((it, i) => (i === idx ? { ...it, text: e.target.value } : it)),
                      })
                    }
                  />
                </div>
              </div>
            ))}
            {effectiveDraft.items.length < 4 ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setDraft({
                    ...effectiveDraft,
                    items: [...effectiveDraft.items, { value: "", title: "New highlight", text: "" }],
                  })
                }
              >
                Add a card
              </button>
            ) : null}
          </div>
        </>
      ) : null}

      {effectiveDraft.kind === "faq" ? (
        <>
          <div>
            <label className="lbl" htmlFor={`cs-fi-${draft.id}`}>Opening line (optional)</label>
            <input
              id={`cs-fi-${draft.id}`}
              type="text"
              className="field"
              maxLength={600}
              value={effectiveDraft.intro}
              onChange={(e) => setDraft({ ...effectiveDraft, intro: e.target.value })}
            />
          </div>
          <div className="fp-cs-items">
            {effectiveDraft.items.map((item, idx) => (
              <div key={idx} className="fp-cs-item">
                <div className="fp-cs-item-head">
                  <span>Question {idx + 1}</span>
                  {effectiveDraft.items.length > 1 ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      aria-label={`Remove question ${idx + 1}`}
                      onClick={() =>
                        setDraft({
                          ...effectiveDraft,
                          items: effectiveDraft.items.filter((_, i) => i !== idx),
                        })
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
                <div>
                  <label className="lbl" htmlFor={`cs-fq-${draft.id}-${idx}`}>Question</label>
                  <input
                    id={`cs-fq-${draft.id}-${idx}`}
                    type="text"
                    className="field"
                    maxLength={240}
                    value={item.question}
                    onChange={(e) =>
                      setDraft({
                        ...effectiveDraft,
                        items: effectiveDraft.items.map((it, i) => (i === idx ? { ...it, question: e.target.value } : it)),
                      })
                    }
                  />
                </div>
                <div>
                  <label className="lbl" htmlFor={`cs-fa-${draft.id}-${idx}`}>Answer</label>
                  <textarea
                    id={`cs-fa-${draft.id}-${idx}`}
                    className="field fp-cs-text"
                    rows={3}
                    maxLength={2000}
                    value={item.answer}
                    onChange={(e) =>
                      setDraft({
                        ...effectiveDraft,
                        items: effectiveDraft.items.map((it, i) => (i === idx ? { ...it, answer: e.target.value } : it)),
                      })
                    }
                  />
                </div>
              </div>
            ))}
            {effectiveDraft.items.length < 10 ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setDraft({
                    ...effectiveDraft,
                    items: [...effectiveDraft.items, { question: "New question", answer: "" }],
                  })
                }
              >
                Add a question
              </button>
            ) : null}
          </div>
        </>
      ) : null}

      <div className="fp-cs-actions">
        <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={save}>
          {saving ? "Saving" : "Save section"}
        </button>
        <button type="button" className="btn btn-sm fp-cs-danger" onClick={props.onRemove}>
          Delete section
        </button>
        {savedNote ? <span className="help">{savedNote}</span> : null}
      </div>
    </div>
  );
}
