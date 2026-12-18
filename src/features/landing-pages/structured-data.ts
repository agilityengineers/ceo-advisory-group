import type { LandingView } from "./view";

/**
 * What a landing page tells search engines about itself, in the
 * schema.org vocabulary: the page, the peer group as a service with the
 * towns it serves and who leads it, and the questions and answers.
 *
 * It says only what the page itself shows. A section the chair switched
 * off is left out here too, and the meeting is not described: its day and
 * its speaker change, and a private meeting is not a public event.
 *
 * No server imports here: the tests read it.
 */
export function landingStructuredData(view: LandingView, origin: string): Record<string, unknown> {
  const { doc, front, program } = view;
  const { copy, sections } = doc;
  const url = `${origin}/for/${view.slug}`;
  // The chairs the page features, in its own order, and only while their section shows.
  const chairs = sections.chair ? view.chairs : [];
  const provider =
    chairs.length > 0
      ? chairs.map((chair) => ({
          "@type": "Person",
          name: chair.name,
          ...(chair.title ? { jobTitle: chair.title } : {}),
          ...(chair.linkedinUrl ? { sameAs: [chair.linkedinUrl] } : {}),
        }))
      : [{ "@type": "Organization", name: front.siteName, url: origin }];

  const graph: Record<string, unknown>[] = [
    {
      "@type": "WebPage",
      "@id": url,
      url,
      name: copy.seoTitle || copy.headline,
      ...(copy.seoDescription ? { description: copy.seoDescription } : {}),
      isPartOf: { "@type": "WebSite", name: front.siteName, url: origin },
      about: { "@id": `${url}#group` },
    },
    {
      "@type": "Service",
      "@id": `${url}#group`,
      name: `Vistage ${program.name}${copy.areaName ? ` in ${copy.areaName}` : ""}`,
      serviceType: "CEO peer advisory group",
      ...(copy.intro ? { description: copy.intro } : {}),
      provider,
      ...(copy.towns.length > 0 ? { areaServed: copy.towns.map((town) => ({ "@type": "City", name: town })) } : {}),
      ...(copy.audience ? { audience: { "@type": "BusinessAudience", audienceType: copy.audience } } : {}),
    },
  ];
  if (sections.faq && copy.faqs.length > 0) {
    graph.push({
      "@type": "FAQPage",
      "@id": `${url}#questions`,
      mainEntity: copy.faqs.map((faq) => ({ "@type": "Question", name: faq.question, acceptedAnswer: { "@type": "Answer", text: faq.answer } })),
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

/**
 * The record as text for a `<script type="application/ld+json">` tag. The
 * "<" is written as its code so nothing in the wording can end the tag.
 */
export function structuredDataText(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
