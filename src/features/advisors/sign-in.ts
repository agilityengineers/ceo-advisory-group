import "server-only";
import { advisorPanel, type AuthPanel } from "@/features/auth/AuthFrame";
import { publicOrigin } from "@/features/front-page/metadata";
import { groupChairsOf } from "@/features/groups/public";
import { loadChairs } from "@/features/settings/queries";
import { getSiteFeatures } from "@/server/features";
import { findSiteBySlug } from "@/server/tenancy/sites";
import { joinNames } from "./rules";
import { signInFacts } from "./store";

const SLUG = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/**
 * The advisor sign-in panel. It names the group and its chairs when the
 * link came from the group's page or invitation, and the page is on;
 * otherwise it speaks of a Trusted Advisor group in general.
 */
export async function advisorPanelFor(slug: string | undefined): Promise<AuthPanel> {
  if (!slug || !SLUG.test(slug)) return advisorPanel(null);
  const site = await findSiteBySlug(slug);
  if (!site || site.status !== "active" || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return advisorPanel(null);
  const [facts, chairs] = await Promise.all([signInFacts(site.id), loadChairs(site.id)]);
  return advisorPanel({
    // The group's public name only; empty until the chair gives one.
    groupName: facts.group?.named ? facts.group.name : "",
    chairNames: joinNames(
      groupChairsOf(chairs, facts.group).map((chair) => chair.name),
      "and",
    ),
    vistage: facts.vistage,
    brandName: site.name,
    brandHref: facts.published ? `${await publicOrigin(site)}/trusted-advisors` : undefined,
  });
}
