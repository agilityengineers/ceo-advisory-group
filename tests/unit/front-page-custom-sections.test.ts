import { describe, expect, it } from "vitest";
import { applyChange } from "@/features/front-page/edit";
import {
  CUSTOM_SECTION_KIND_LABEL,
  CUSTOM_SECTION_KIND_NOTE,
  CUSTOM_SECTION_KINDS,
  defaultSettings,
  MAX_CUSTOM_SECTIONS,
  readSettings,
  SECTION_IDS,
} from "@/features/front-page/settings";
import { facilitators } from "@/features/front-page/templates/wording";
import { buildView, previewLinks, PUBLIC_LINKS } from "@/features/front-page/view";

const editor = { coChairsOn: false, landingPagesOn: false };

describe("front-page custom sections and hero copy", () => {
  it("adds, toggles, reorders, updates and removes custom sections across all 4 kinds", () => {
    let draft = defaultSettings();
    expect(draft.customSections).toHaveLength(0);
    expect(draft.sections).toHaveLength(SECTION_IDS.length);

    for (const sectionKind of CUSTOM_SECTION_KINDS) {
      draft = applyChange(draft, { kind: "customSectionAdd", sectionKind }, editor);
    }

    expect(draft.customSections).toHaveLength(4);
    expect(draft.sections).toHaveLength(SECTION_IDS.length + 4);

    // Inserted before closing by default
    expect(draft.sections[draft.sections.length - 1].id).toBe("closing");

    const first = draft.customSections[0];
    // Toggle off
    draft = applyChange(draft, { kind: "section", id: first.id, on: false }, editor);
    expect(draft.sections.find((s) => s.id === first.id)?.on).toBe(false);

    // Move custom section to the top
    const reordered = [first.id, ...draft.sections.filter((s) => s.id !== first.id).map((s) => s.id)];
    draft = applyChange(draft, { kind: "order", ids: reordered }, editor);
    expect(draft.sections[0].id).toBe(first.id);

    // Update content and link
    if (first.kind === "text-image") {
      draft = applyChange(
        draft,
        {
          kind: "customSectionUpdate",
          section: {
            ...first,
            heading: "  Executive Leadership  ",
            body: "Line one.\n\n- Bullet one\n- Bullet two",
            buttonLabel: "Book now",
            buttonLink: "/interview",
          },
        },
        editor,
      );
      const updated = draft.customSections.find((s) => s.id === first.id);
      expect(updated?.heading).toBe("Executive Leadership");
      expect(updated?.kind === "text-image" && updated.buttonLink).toBe("/interview");
    }

    // Remove custom section
    draft = applyChange(draft, { kind: "customSectionRemove", id: first.id }, editor);
    expect(draft.customSections).toHaveLength(3);
    expect(draft.sections.some((s) => s.id === first.id)).toBe(false);
  });

  it("enforces MAX_CUSTOM_SECTIONS and drops orphaned custom ids in readSettings", () => {
    let draft = defaultSettings();
    for (let i = 0; i < MAX_CUSTOM_SECTIONS; i++) {
      draft = applyChange(draft, { kind: "customSectionAdd", sectionKind: "callout" }, editor);
    }
    expect(() =>
      applyChange(draft, { kind: "customSectionAdd", sectionKind: "callout" }, editor),
    ).toThrow(/custom sections/i);

    const cleaned = readSettings({
      sections: [
        { id: "custom:00000000-0000-4000-8000-000000000099", on: true },
        { id: "vistage", on: true },
      ],
      customSections: [],
    });
    expect(cleaned.sections.some((s) => s.id.startsWith("custom:"))).toBe(false);
    expect(cleaned.sections).toHaveLength(SECTION_IDS.length);
  });

  it("maps custom section /interview links to preview links and respects heroCopy overrides", () => {
    let draft = defaultSettings();
    draft = applyChange(draft, { kind: "customSectionAdd", sectionKind: "callout" }, editor);
    draft = applyChange(
      draft,
      {
        kind: "heroCopy",
        label: "Executive Peer Boards",
        heading: "Lead with clarity alongside fellow CEOs",
        intro: "Confidential peer advisory groups across the country.",
      },
      editor,
    );

    const view = buildView({
      siteName: "CEO Advisory Group",
      settings: draft,
      chairs: [],
      articles: [],
      links: previewLinks("main"),
      main: true,
    });

    const callout = draft.customSections[0];
    expect(view.sections).toContain(callout.id);
    const rendered = view.customSections[callout.id];
    expect(rendered.kind === "callout" && rendered.buttonLink).toBe("/preview/main/interview");

    const who = facilitators(view);
    expect(who.label).toBe("Executive Peer Boards");
    expect(who.customHeading).toBe("Lead with clarity alongside fellow CEOs");
    expect(who.bio).toBe("Confidential peer advisory groups across the country.");

    // Public links keep /interview
    const publicView = buildView({
      siteName: "CEO Advisory Group",
      settings: draft,
      chairs: [],
      articles: [],
      links: PUBLIC_LINKS,
      main: true,
    });
    const publicCallout = publicView.customSections[callout.id];
    expect(publicCallout.kind === "callout" && publicCallout.buttonLink).toBe("/interview");
  });

  it("names the four kinds in plain words", () => {
    expect(CUSTOM_SECTION_KIND_LABEL).toEqual({
      "text-image": "Text and image",
      callout: "Call to action",
      highlights: "Highlights",
      faq: "Questions and answers",
    });
    // As the screen prints them: "Highlights: one to four cards, ...". No shorthand, slashes or trade words.
    for (const kind of CUSTOM_SECTION_KINDS) {
      const line = `${CUSTOM_SECTION_KIND_LABEL[kind]}: ${CUSTOM_SECTION_KIND_NOTE[kind]}`;
      expect(line).not.toMatch(/CTA|FAQ|Q&A|\bstats?\b|responsive|grid|copy\b|[&/]/i);
      expect(line.endsWith(".")).toBe(true);
    }
  });
});
