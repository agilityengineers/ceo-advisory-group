import "server-only";
import type { SiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { GROUP_LINK_LABEL, MAIN_BUTTON_LABEL, type LinkTarget, type MainButton } from "./rules";

/**
 * Where a chair page's links lead.
 *
 * A group's card links to its next meeting page or to the Trusted
 * Advisors page, and "See my next meeting" links to the chair's next
 * meeting. Those pages are built in later steps, so each link shows only
 * once its target exists and its feature is on. The two functions at the
 * bottom of this file are the only things those steps need to fill in.
 */

export type GroupForTarget = { id: string; memberId: string; programId: string | null; linksTo: LinkTarget };

export type Targets = {
  /** The address of a group's next meeting page, or null when it has none visitors can open. */
  nextMeetingForGroup(group: GroupForTarget): string | null;
  /** The address of the chair's own next meeting page, or null. */
  nextMeetingForChair(memberId: string): string | null;
  /** The address of the Trusted Advisors page, or null when there is none visitors can open. */
  advisorsPage: string | null;
};

export const NO_TARGETS: Targets = {
  nextMeetingForGroup: () => null,
  nextMeetingForChair: () => null,
  advisorsPage: null,
};

/** A group card's link, or null when its target does not exist yet. */
export function groupLink(group: GroupForTarget, targets: Targets): { href: string; label: string } | null {
  const href = group.linksTo === "advisors" ? targets.advisorsPage : targets.nextMeetingForGroup(group);
  return href ? { href, label: GROUP_LINK_LABEL[group.linksTo] } : null;
}

export type MainButtonView = {
  label: string;
  /** Where the buttons in the header and the hero go. */
  top: string;
  /** Where the button in the closing section goes. */
  bottom: string;
};

/**
 * The button at the top and bottom of the page. "See my next meeting"
 * falls back to booking a CEO interview until the chair has a meeting
 * page to send people to.
 */
export function mainButton(
  choice: MainButton,
  memberId: string,
  targets: Targets,
  links: { interview: string },
): MainButtonView {
  const meeting = choice === "meeting" ? targets.nextMeetingForChair(memberId) : null;
  if (meeting) return { label: MAIN_BUTTON_LABEL.meeting, top: meeting, bottom: meeting };
  // As drawn: the top buttons bring the closing section into view, and its button books the interview.
  return { label: MAIN_BUTTON_LABEL.interview, top: "#next", bottom: links.interview };
}

/** The targets for one site: nothing from a feature that is switched off. */
export async function loadTargets(site: Pick<SiteRecord, "id">, features: Pick<SiteFeatures, "isOn">): Promise<Targets> {
  const [meetings, advisorsPage] = await Promise.all([
    features.isOn("meetings") ? nextMeetingPages(site.id) : null,
    features.isOn("trusted_advisors") ? trustedAdvisorsPage(site.id) : null,
  ]);
  return {
    nextMeetingForGroup: meetings?.forGroup ?? NO_TARGETS.nextMeetingForGroup,
    nextMeetingForChair: meetings?.forChair ?? NO_TARGETS.nextMeetingForChair,
    advisorsPage,
  };
}

/**
 * Group meeting pages (step 6) supply this: for the site, the address of
 * the next published meeting page of a group, and of a chair.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function nextMeetingPages(siteId: string): Promise<{
  forGroup: Targets["nextMeetingForGroup"];
  forChair: Targets["nextMeetingForChair"];
} | null> {
  return null;
}

/**
 * Trusted Advisors (step 9) supplies this: "/trusted-advisors" once the
 * site's page is published, else null.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function trustedAdvisorsPage(siteId: string): Promise<string | null> {
  return null;
}
