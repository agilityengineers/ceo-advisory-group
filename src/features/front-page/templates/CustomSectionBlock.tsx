import type { CustomSection } from "../settings";
import "./custom-sections.css";

/* eslint-disable @next/next/no-img-element */

type BodyChunk =
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] };

/** Turns plain text into paragraphs and bullet lists (lines starting with "- " or "* "). */
function parseBody(raw: string): BodyChunk[] {
  const chunks: BodyChunk[] = [];
  const blocks = raw
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length > 0 && lines.every((line) => /^[-*]\s+/.test(line))) {
      chunks.push({ kind: "ul", items: lines.map((line) => line.replace(/^[-*]\s+/, "")) });
    } else {
      chunks.push({ kind: "p", text: lines.join(" ") });
    }
  }
  return chunks;
}

function BodyCopy({ text }: { text: string }) {
  const chunks = parseBody(text);
  if (chunks.length === 0) return null;
  return (
    <div className="cs-body">
      {chunks.map((chunk, i) =>
        chunk.kind === "ul" ? (
          <ul key={i} className="cs-list">
            {chunk.items.map((item, j) => (
              <li key={j}>{item}</li>
            ))}
          </ul>
        ) : (
          <p key={i}>{chunk.text}</p>
        ),
      )}
    </div>
  );
}

/**
 * Renders one custom front-page section in either the Classic or Modern/Midnight visual system.
 */
export function CustomSectionBlock({
  section,
  variant,
  defaultCtaHref,
}: {
  section: CustomSection;
  variant: "classic" | "modern";
  defaultCtaHref: string;
}) {
  const themeClass = variant === "classic" ? "cs cs-classic" : "cs cs-modern";

  switch (section.kind) {
    case "text-image": {
      const hasImage = Boolean(section.image);
      const href = section.buttonLink || (section.buttonLabel ? defaultCtaHref : "");
      return (
        <section className={`${themeClass} cs-text-image`} data-section={section.id}>
          <div className="cs-wrap">
            <div className={hasImage ? `cs-split ${section.imageSide === "left" ? "cs-split-left" : ""}` : "cs-single"}>
              <div className="cs-copy">
                {section.heading ? <h2 className="cs-h2">{section.heading}</h2> : null}
                <BodyCopy text={section.body} />
                {section.buttonLabel && href ? (
                  <p className="cs-actions">
                    <a className="cs-cta" href={href}>
                      {section.buttonLabel}
                    </a>
                  </p>
                ) : null}
              </div>
              {hasImage ? (
                <div className="cs-media">
                  <img src={section.image} alt={section.imageAlt || section.heading || ""} />
                </div>
              ) : null}
            </div>
          </div>
        </section>
      );
    }

    case "callout": {
      const href = section.buttonLink || (section.buttonLabel ? defaultCtaHref : "");
      return (
        <section className={`${themeClass} cs-callout`} data-section={section.id}>
          <div className="cs-wrap">
            <div className="cs-callout-box">
              <div className="cs-callout-text">
                {section.heading ? <h2 className="cs-callout-h2">{section.heading}</h2> : null}
                {section.body ? <p className="cs-callout-body">{section.body}</p> : null}
              </div>
              {section.buttonLabel && href ? (
                <a className="cs-cta" href={href}>
                  {section.buttonLabel}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      );
    }

    case "highlights": {
      const items = section.items.filter((i) => i.title.trim() || i.text.trim() || i.value.trim());
      return (
        <section className={`${themeClass} cs-highlights`} data-section={section.id}>
          <div className="cs-wrap">
            {section.heading ? <h2 className="cs-h2 cs-center">{section.heading}</h2> : null}
            {section.intro ? <p className="cs-intro cs-center">{section.intro}</p> : null}
            <div className="cs-grid" data-count={items.length}>
              {items.map((item, idx) => (
                <div key={idx} className="cs-card">
                  {item.value ? <div className="cs-stat">{item.value}</div> : null}
                  {item.title ? <h3 className="cs-card-title">{item.title}</h3> : null}
                  {item.text ? <p className="cs-card-text">{item.text}</p> : null}
                </div>
              ))}
            </div>
          </div>
        </section>
      );
    }

    case "faq": {
      const items = section.items.filter((i) => i.question.trim() || i.answer.trim());
      return (
        <section className={`${themeClass} cs-faq`} data-section={section.id}>
          <div className="cs-wrap cs-narrow">
            {section.heading ? <h2 className="cs-h2 cs-center">{section.heading}</h2> : null}
            {section.intro ? <p className="cs-intro cs-center">{section.intro}</p> : null}
            <div className="cs-faq-list">
              {items.map((item, idx) => (
                <details key={idx} className="cs-faq-item">
                  <summary className="cs-faq-q">{item.question}</summary>
                  <div className="cs-faq-a">
                    <BodyCopy text={item.answer} />
                  </div>
                </details>
              ))}
            </div>
          </div>
        </section>
      );
    }
  }
}
