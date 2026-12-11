import { redirect } from "next/navigation";
import { joinNames } from "@/features/advisors/rules";
import { signInFacts } from "@/features/advisors/store";
import { advisorPanel, AuthFrame } from "@/features/auth/AuthFrame";
import { ClerkSignIn } from "@/features/auth/ClerkSignIn";
import { TestSignIn } from "@/features/auth/TestSignIn";
import { publicOrigin } from "@/features/front-page/metadata";
import { loadChairs } from "@/features/settings/queries";
import { getViewer } from "@/server/auth/viewer";
import { env } from "@/server/env";
import { getSiteFeatures } from "@/server/features";
import { findSiteBySlug } from "@/server/tenancy/sites";

export const metadata = { title: "Trusted Advisor sign-in" };

const SLUG = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/** The panel names the group when the link came from its page (`?site=`), and the page is on. */
async function panelFor(slug: string | undefined) {
  if (!slug || !SLUG.test(slug)) return advisorPanel(null);
  const site = await findSiteBySlug(slug);
  if (!site || site.status !== "active" || !(await getSiteFeatures(site.id)).isOn("trusted_advisors")) return advisorPanel(null);
  const [facts, chairs] = await Promise.all([signInFacts(site.id), loadChairs(site.id)]);
  return advisorPanel({
    groupName: facts.groupName,
    chairNames: joinNames(
      chairs.map((chair) => chair.name),
      "and",
    ),
    vistage: facts.vistage,
    brandName: site.name,
    brandHref: facts.published ? `${await publicOrigin(site)}/trusted-advisors` : undefined,
  });
}

/**
 * Trusted Advisor sign-in. Design file: AdvisorSignIn.dc.html. The same
 * sign-in as the chairs', with the advisor's own panel and wording, and
 * it lands on the advisor's own screen. "Keep me signed in" is left out:
 * Clerk sets one session length for everyone.
 */
export default async function AdvisorSignInPage(props: { searchParams: Promise<{ site?: string; invited?: string }> }) {
  if (await getViewer()) redirect("/advisor");
  const { site, invited } = await props.searchParams;
  return (
    <AuthFrame panel={await panelFor(typeof site === "string" ? site : undefined)}>
      {env().AUTH_PROVIDER === "test" ? <TestSignIn invited={invited} advisor /> : <ClerkSignIn advisor />}
    </AuthFrame>
  );
}
