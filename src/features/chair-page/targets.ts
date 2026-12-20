import "server-only";
import { publishedPagePath } from "@/features/advisors/store";
import { meetingPath } from "@/features/meetings/rules";
import { upcomingMeetings } from "@/features/meetings/store";
import { siteGroups } from "@/features/groups/store";
import { siteDb } from "@/server/db/client";
import type { SiteFeatures } from "@/server/features";
import type { SiteRecord } from "@/server/tenancy/sites";
import { GROUP_LINK_LABEL, MAIN_BUTTON_LABEL, type LinkTarget, type MainButton } from "./rules";

/**
 * Where a chair page's links lead.
 *
 * A group's card links to its next meeting page or to the Trusted
 * Advisors page, and "See my next meeting" links to the chair's next
 * meeting. Each link shows only once its target exists and its feature is
 * on. The two functions at the bottom ask the meeting pages and the
 * Trusted Advisors page.
 */

export type GroupForTarget = { id: string; programId: string | null; linksTo: LinkTarget };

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
export async function loadTargets(site: Pick<SiteRecord, "id" | "timeZone">, features: Pick<SiteFeatures, "isOn">): Promise<Targets> {
  const [meetings, advisorsPage] = await Promise.all([
    features.isOn("meetings") ? nextMeetingPages(site) : null,
    features.isOn("trusted_advisors") ? trustedAdvisorsPage(site.id) : null,
  ]);
  return {
    nextMeetingForGroup: meetings?.forGroup ?? NO_TARGETS.nextMeetingForGroup,
    nextMeetingForChair: meetings?.forChair ?? NO_TARGETS.nextMeetingForChair,
    advisorsPage,
  };
}

/**
 * Group meeting pages supply this: for the site, the address of the next
 * published meeting page of a group, and of a chair.
 *
 * A group's next meeting is the soonest published meeting of the group
 * that has not happened yet; a meeting page that belongs to no group
 * counts for every group of its program. A chair's is the soonest such
 * meeting of any group they lead; a chair who leads no group gets the
 * site's next meeting.
 */
async function nextMeetingPages(site: Pick<SiteRecord, "id" | "timeZone">): Promise<{
  forGroup: Targets["nextMeetingForGroup"];
  forChair: Targets["nextMeetingForChair"];
} | null> {
  const upcoming = await upcomingMeetings(site);
  if (upcoming.length === 0) return null;
  const groups = await siteDb(site.id, (tx) => siteGroups(tx));
  const isFor = (meeting: (typeof upcoming)[number], group: Pick<GroupForTarget, "id" | "programId">) =>
    meeting.groupId ? meeting.groupId === group.id : group.programId !== null && meeting.programId === group.programId;
  return {
    forGroup: (group) => {
      const next = upcoming.find((meeting) => isFor(meeting, group));
      return next ? meetingPath(next.slug) : null;
    },
    forChair: (memberId) => {
      const own = groups.filter((group) => group.chairMemberIds.includes(memberId));
      const next = own.length === 0 ? upcoming[0] : upcoming.find((meeting) => own.some((group) => isFor(meeting, group)));
      return next ? meetingPath(next.slug) : null;
    },
  };
}

/**
 * Trusted Advisors supplies this: "/trusted-advisors" once the site's
 * page is published, else null. The caller has checked the switch.
 */
async function trustedAdvisorsPage(siteId: string): Promise<string | null> {
  return publishedPagePath(siteId);
}
