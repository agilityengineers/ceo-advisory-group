import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { chairPageSchema } from "@/features/chair-page/rules";
import {
  DESIGN_CHOICES,
  designOptions,
  PAGE_DESIGNS,
  pageDesign,
  readDesignChoice,
  SAME_AS_FRONT_PAGE,
} from "@/features/designs/registry";
import { TEMPLATE_LABEL, TEMPLATES } from "@/features/front-page/settings";
import { readDoc } from "@/features/landing-pages/rules";

describe("the page designs", () => {
  it("offers every front page template as a page design, by the same name", () => {
    for (const template of TEMPLATES) {
      expect(pageDesign(template, template).key).toBe(template);
      expect(TEMPLATE_LABEL[template]).toBe(pageDesign(template, template).label);
    }
  });

  it("has a snapshot of each design on disk, for the front page and for a page", () => {
    for (const design of PAGE_DESIGNS) {
      for (const file of [design.snapshots.frontPage, design.snapshots.page]) {
        expect(existsSync(path.join("public", file)), file).toBe(true);
      }
    }
  });

  it("follows the front page until a page chooses its own design", () => {
    expect(pageDesign(SAME_AS_FRONT_PAGE, "midnight").key).toBe("midnight");
    expect(pageDesign(null, "classic").key).toBe("classic");
    expect(pageDesign("classic", "midnight").key).toBe("classic");
    // A design no longer offered, or a template the registry does not know, falls back to a light page.
    expect(pageDesign("gone", "unknown").key).toBe("modern");
    expect(readDesignChoice("gone")).toBe(SAME_AS_FRONT_PAGE);
    expect(readDesignChoice(undefined)).toBe(SAME_AS_FRONT_PAGE);
    expect(readDesignChoice("midnight")).toBe("midnight");
  });

  it("starts the choices with the front page's own design, named as it is now", () => {
    const options = designOptions("midnight");
    expect(options.map((option) => option.value)).toEqual([...DESIGN_CHOICES]);
    expect(options[0]).toMatchObject({ title: "Same as my front page", snapshot: "/designs/midnight-page.png" });
    expect(options[0].note).toContain("Midnight now");
  });

  it("is accepted only from the list, and a page made before the choice follows its front page", () => {
    const base = chairPageSchema.shape.design;
    expect(base.parse(undefined)).toBe(SAME_AS_FRONT_PAGE);
    expect(base.parse("classic")).toBe("classic");
    expect(base.safeParse("purple").success).toBe(false);
    expect(readDoc({}).design).toBe(SAME_AS_FRONT_PAGE);
    expect(readDoc({ design: "classic" }).design).toBe("classic");
    expect(readDoc({ design: "<script>" }).design).toBe(SAME_AS_FRONT_PAGE);
  });
});
