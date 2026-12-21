import "server-only";
import { assertSiteAccess, NotAllowedError, type SiteContext } from "@/server/auth/guards";
import { randomToken, safeEqual } from "@/server/crypto";
import { logError } from "@/server/log";
import { slack, SlackError } from "@/server/services/slack";
import { connectSlackInstall, SLACK_SWITCH, slackRedirectUri } from "./store";

/**
 * Connect Slack through Slack's own screen, where the chair chooses the
 * channel. Two steps, each an address on the app's own host:
 *
 *   /integrations/slack/start?site=<slug>  checks who is asking and sends them to Slack
 *   /integrations/slack/callback           where Slack sends them back with a code
 *
 * A random value travels to Slack and back (`state`) and is kept between
 * the two in a cookie scripts cannot read, with the site it is for, so a
 * code Slack hands out can only finish the connection the same browser
 * started. The second step checks the person's access again: a cookie is
 * not a permission.
 */

export const SLACK_CONNECT_COOKIE = "cag_slack_connect";
const SLUG = /^[a-z0-9-]{1,63}$/;

export function slackConnectCookieOptions(production: boolean) {
  return { httpOnly: true, secure: production, sameSite: "lax" as const, path: "/integrations/slack", maxAge: 10 * 60 };
}

/** Only a chair, a co-chair or the super admin connects a service, and only while its switch is on. */
async function mayConnect(slug: string): Promise<SiteContext> {
  const context = await assertSiteAccess(slug, "site.settings");
  if (!context.actsAsChair) throw new NotAllowedError("Only a chair can connect a service.");
  if (!context.features.isOn(SLACK_SWITCH)) throw new NotAllowedError("Slack is not switched on for your site.");
  return context;
}

/** Step one. Returns where to send the browser, and the cookie to set on the way. */
export async function beginSlackConnect(slug: string): Promise<{ to: string; cookie: string }> {
  const context = await mayConnect(SLUG.test(slug) ? slug : "");
  const service = slack();
  if (!service.oauthReady()) throw new NotAllowedError("Connect Slack by pasting a webhook address.");
  const state = randomToken(24);
  return { to: service.authorizeUrl({ state, redirectUri: slackRedirectUri() }), cookie: `${state}.${context.site.slug}` };
}

/**
 * Step two. Returns the screen to go back to, with how it ended. Without
 * the cookie, or with one that does not match, nothing is connected.
 */
export async function finishSlackConnect(input: {
  cookie: string | undefined;
  state: string | null;
  code: string | null;
  error: string | null;
}): Promise<string> {
  const [state, slug] = (input.cookie ?? "").split(".");
  if (!state || !slug || !SLUG.test(slug)) return "/dashboard";
  const context = await mayConnect(slug);
  const back = (outcome: string) => `/dashboard/${context.site.slug}/profile?slack=${outcome}#integrations`;
  if (!input.state || !safeEqual(input.state, state)) return back("expired");
  if (input.error) return back(input.error === "access_denied" ? "oauth.access_denied" : "oauth.failed");
  if (!input.code) return back("expired");
  try {
    const install = await slack().exchangeCode({ code: input.code.slice(0, 200), redirectUri: slackRedirectUri() });
    return back(await connectSlackInstall({ siteId: context.site.id, install, actorUserId: context.viewer.userId }));
  } catch (error) {
    if (error instanceof SlackError) return back(`oauth.${error.code}`);
    logError("Connect Slack failed", error);
    return back("oauth.failed");
  }
}
