import type { FrontPageView } from "../view";

/**
 * Wording the templates share. The Vistage sentences are fixed, exactly
 * as drawn; names, titles and phone numbers come from the chairs' profiles.
 */

export const QUOTE = "Imagine if you had a peer group of CEOs helping you deal with your most pressing issues.";

export const CO_CHAIRS_BIO =
  "As Vistage Chairs, we bring together and facilitate high-impact peer advisory groups of successful CEOs, executives, and business owners to unlock their full potential. With proven track records in executive coaching and strategic leadership, we're passionate about helping CEOs empower leadership within their organizations.";

export const PLATFORM_HEADING = "How the Vistage Platform Works | CEO Coaching & Peer Advisory for Business Growth";
export const PLATFORM_TEXT =
  "Vistage is the world's largest CEO coaching and peer advisory organization. We've cultivated the most effective platform for CEOs and owners of small and midsize businesses to achieve their greatest goals. Each aspect of the Vistage platform helps them become better leaders who make better decisions that drive better outcomes. It all starts with your CEO peer advisory group.";

export const MEMBERS_HEADING = "See What Our Members Have To Say...";
export const MEETING_HEADING = "What happens at a group meeting?";
export const MEETING_TEXT =
  "Vistage has been around for 60 years; we are about CEOs stepping away from their day-to-day duties and connecting with other leaders to gain outside perspectives.";
export const MEETING_RESULT =
  "As a Result, CEOs, Executives, Business Leaders, Owners and Operators become Better Leaders, make Better Decisions, and deliver Better Results.";

export const VISTAGE_LOGO_ALT = "Vistage. Private advisory boards for CEOs, executives and business owners.";
export const BOOK = "Book a CEO Interview";

/**
 * The platform's own site, on the main domain, names no chair and links
 * to none. It speaks for all of them, in the words two chairs already
 * share. A visitor who wants a chair asks, and the super admin makes the
 * introduction.
 */
export const MAIN_LABEL = "Group Facilitators";
export const MAIN_TITLE = "Vistage Chairs";
/** Where "More Information About Vistage" leads when no one chair's page is meant. */
export const VISTAGE_HOME = "https://www.vistage.com/";

export type Facilitators = {
  /** "Group Facilitator" or "Group Facilitators". */
  label: string;
  /** "Clarence Williams" or "Clarence Williams & Dana Lee". Empty on the platform's own site. */
  names: string;
  /** "Vistage Chair" or "Vistage Co-Chairs". */
  title: string;
  /** Optional custom hero headline that replaces the default name/title line when set. */
  customHeading: string;
  /** The words under the headline: the chair's own bio, or the shared one for two chairs. */
  bio: string;
  /** The number printed across the page: the first chair's. */
  phone: string;
};

export function facilitators(view: FrontPageView): Facilitators {
  const copy = view.heroCopy ?? { label: "", heading: "", intro: "" };
  const applyOverrides = (base: Omit<Facilitators, "customHeading">): Facilitators => ({
    ...base,
    label: copy.label.trim() || base.label,
    customHeading: copy.heading.trim(),
    bio: copy.intro.trim() || base.bio,
  });

  // No name and no phone number: neither belongs to the platform's own site.
  if (view.main) {
    return applyOverrides({ label: MAIN_LABEL, names: "", title: MAIN_TITLE, bio: CO_CHAIRS_BIO, phone: "" });
  }
  const [first, second] = view.chairs;
  if (view.co && first && second) {
    return applyOverrides({
      label: "Group Facilitators",
      names: `${first.name} & ${second.name}`,
      title: "Vistage Co-Chairs",
      bio: CO_CHAIRS_BIO,
      phone: first.phone || second.phone,
    });
  }
  return applyOverrides({
    label: "Group Facilitator",
    names: first?.name ?? "",
    title: first?.title ?? "",
    bio: first?.bio ?? "",
    phone: first?.phone ?? "",
  });
}

/** "© 2026 CEO Advisory Group | an Agility Engineers, LLC Brand All Rights Reserved. <address>. " */
export function footerLine(view: FrontPageView): string {
  const business = view.footer.businessLine.trim();
  const address = view.footer.address.trim().replace(/\.$/, "");
  return `© ${view.year} ${view.siteName}${business ? ` | ${business}` : ""} All Rights Reserved. ${address ? `${address}. ` : ""}`;
}

/** Sections drawn together: the banner sits inside the testimonials section when it comes straight after it. */
export type Block = { id: FrontPageView["sections"][number]; withBanner?: boolean };

export function blocks(view: FrontPageView): Block[] {
  const out: Block[] = [];
  for (let index = 0; index < view.sections.length; index += 1) {
    const id = view.sections[index];
    if (id === "testimonials" && view.sections[index + 1] === "banner") {
      out.push({ id, withBanner: true });
      index += 1;
    } else {
      out.push({ id });
    }
  }
  return out;
}
