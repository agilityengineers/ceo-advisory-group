import "server-only";
import { lastFour } from "@/server/crypto";
import { env } from "@/server/env";
import { fakeWorld } from "./fake-world";

/**
 * Slack, for the alerts a site posts when someone new arrives.
 *
 * A site posts through an incoming webhook: an address Slack makes for
 * one channel of one workspace. It arrives one of two ways. With the
 * platform's own Slack app set up (SLACK_CLIENT_ID and SLACK_CLIENT_SECRET),
 * "Connect Slack" goes through Slack's OAuth with the `incoming-webhook`
 * scope, where the chair chooses the channel on Slack's own screen, and
 * Slack hands back the address. Without it, the chair pastes an address
 * they made in Slack themselves.
 *
 * As documented by Slack in December 2026 (docs.slack.dev): the authorize
 * page is https://slack.com/oauth/v2/authorize; oauth.v2.access is a form
 * POST with the client's id and secret sent as HTTP Basic, and answers with
 * `incoming_webhook.url` and `incoming_webhook.channel`; a webhook takes a
 * JSON POST and answers 200 "ok", or a status and an error code such as
 * `channel_is_archived` or `no_service`; auth.revoke takes the token as a
 * Bearer header. Webhooks take about one post a second.
 *
 * The webhook address is a key: whoever has it can post in the channel.
 * Nothing here stores, returns or logs one.
 */

export type SlackMessage = { text: string; blocks: unknown[] };

export type SlackPostResult = { ok: true } | { ok: false; code: string; reason: string };

export type SlackInstall = {
  webhookUrl: string;
  /** "#new-guests", as Slack names it. */
  channel: string;
  channelId: string;
  team: string;
  /** The app's token for this workspace, kept only so a disconnect can revoke it. */
  token: string | null;
};

export interface SlackService {
  /** True when "Connect Slack" can go through Slack's own screen. */
  oauthReady(): boolean;
  authorizeUrl(input: { state: string; redirectUri: string }): string;
  /** Turns the code Slack sent back into a webhook. Throws SlackError with plain words. */
  exchangeCode(input: { code: string; redirectUri: string }): Promise<SlackInstall>;
  post(webhookUrl: string, message: SlackMessage): Promise<SlackPostResult>;
  /** Best effort: the connection is forgotten here whatever Slack answers. */
  revoke(token: string): Promise<void>;
}

/** Connect Slack did not work. `code` is Slack's own, or one of ours; the message is in plain words. */
export class SlackError extends Error {
  constructor(public code: string) {
    super(slackOauthError(code));
    this.name = "SlackError";
  }
}

const POST_TIMEOUT_MS = 5_000;

/**
 * A webhook address, rebuilt from its parts, or null when it is not one.
 * Only Slack's own host, over https, with the path Slack gives: so a typed
 * address can never send the app anywhere else.
 */
export function slackWebhookAddress(input: string | null | undefined): string | null {
  const path = webhookPath(input);
  return path ? `https://hooks.slack.com/services/${path}` : null;
}

/** "T…/B…/secret": the parts of a webhook address that differ from one to the next. */
function webhookPath(input: string | null | undefined): string | null {
  let url: URL;
  try {
    url = new URL((input ?? "").trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "hooks.slack.com" || url.port || url.username || url.password) return null;
  const match = /^\/(?:services\/)?(T[A-Z0-9]{2,20})\/(B[A-Z0-9]{2,20})\/([A-Za-z0-9]{8,64})\/?$/.exec(url.pathname);
  if (!match) return null;
  return `${match[1]}/${match[2]}/${match[3]}`;
}

/** What Slack's answer means, in the product's own plain words. */
export function slackReason(code: string): string {
  switch (code) {
    case "channel_not_found":
      return "Slack cannot find the channel. It may have been deleted.";
    case "channel_is_archived":
      return "The channel has been archived in Slack.";
    case "action_prohibited":
    case "posting_to_general_channel_denied":
      return "Slack does not allow posts in that channel.";
    case "team_disabled":
      return "The Slack workspace is no longer active.";
    case "no_service":
    case "no_service_id":
    case "no_active_hooks":
    case "no_team":
    case "invalid_token":
    case "token_revoked":
      return "Slack no longer accepts this connection. It may have been removed in Slack. Connect Slack again.";
    case "rate_limited":
      return "Slack asked for fewer posts. The next one should go through.";
    case "timeout":
      return "Slack did not answer in time.";
    case "unreachable":
      return "Slack could not be reached.";
    default:
      return "Slack did not take the message.";
  }
}

const refused = (code: string): SlackPostResult => ({ ok: false, code, reason: slackReason(code) });

/** What oauth.v2.access answers with. The two pages of Slack's docs show the team two ways, so both are read. */
type OauthAnswer = {
  ok?: boolean;
  error?: string;
  access_token?: string;
  team?: { name?: string } | null;
  team_name?: string;
  incoming_webhook?: { url?: string; channel?: string; channel_id?: string } | null;
};

const OAUTH_ERRORS: Record<string, string> = {
  access_denied: "Slack was not connected. The request was cancelled in Slack.",
  invalid_code: "Slack did not accept the sign-in. Try Connect Slack again.",
  code_expired: "That took too long and Slack's answer ran out. Try Connect Slack again.",
  code_already_used: "Slack's answer was already used. Try Connect Slack again.",
  bad_redirect_uri: "The platform's Slack app is not set up for this address. Ask your super admin.",
  invalid_client_id: "The platform's Slack app is not set up correctly. Ask your super admin.",
  bad_client_secret: "The platform's Slack app is not set up correctly. Ask your super admin.",
  no_channel: "Slack did not give a channel to post in. Try Connect Slack again.",
  unreachable: "Slack did not answer. Try Connect Slack again in a moment.",
};

export function slackOauthError(code: string): string {
  return OAUTH_ERRORS[code] ?? "Slack could not be connected. Try again in a moment.";
}

class LiveSlack implements SlackService {
  constructor(
    private clientId: string | undefined,
    private clientSecret: string | undefined,
  ) {}

  oauthReady() {
    return Boolean(this.clientId && this.clientSecret);
  }

  authorizeUrl(input: { state: string; redirectUri: string }) {
    const url = new URL("https://slack.com/oauth/v2/authorize");
    url.searchParams.set("client_id", this.clientId ?? "");
    url.searchParams.set("scope", "incoming-webhook");
    url.searchParams.set("redirect_uri", input.redirectUri);
    url.searchParams.set("state", input.state);
    return url.toString();
  }

  async exchangeCode(input: { code: string; redirectUri: string }): Promise<SlackInstall> {
    if (!this.oauthReady()) throw new SlackError("invalid_client_id");
    let answer: OauthAnswer | null;
    try {
      const response = await fetch("https://slack.com/api/oauth.v2.access", {
        method: "POST",
        headers: {
          Authorization: `Basic ${Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64")}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ code: input.code, redirect_uri: input.redirectUri }).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      answer = (await response.json().catch(() => null)) as OauthAnswer | null;
    } catch {
      throw new SlackError("unreachable");
    }
    if (!answer?.ok) throw new SlackError(/^[a-z_]{1,40}$/.test(answer?.error ?? "") ? answer!.error! : "failed");
    const webhookUrl = slackWebhookAddress(answer.incoming_webhook?.url);
    if (!webhookUrl) throw new SlackError("no_channel");
    return {
      webhookUrl,
      channel: answer.incoming_webhook?.channel ?? "",
      channelId: answer.incoming_webhook?.channel_id ?? "",
      team: answer.team?.name ?? answer.team_name ?? "",
      token: typeof answer.access_token === "string" ? answer.access_token : null,
    };
  }

  async post(webhookUrl: string, message: SlackMessage): Promise<SlackPostResult> {
    const path = webhookPath(webhookUrl);
    if (!path) return refused("no_service");
    let response: Response;
    try {
      response = await fetch(`https://hooks.slack.com/services/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(message),
        redirect: "error",
        signal: AbortSignal.timeout(POST_TIMEOUT_MS),
      });
    } catch (error) {
      return refused(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unreachable");
    }
    if (response.status === 200) return { ok: true };
    if (response.status === 429) return refused("rate_limited");
    const body = (await response.text().catch(() => "")).trim().slice(0, 60);
    return refused(/^[a-z_]+$/.test(body) ? body : "failed");
  }

  async revoke(token: string) {
    try {
      await fetch("https://slack.com/api/auth.revoke", {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5_000),
      });
    } catch {
      // Forgotten here all the same; the chair can remove the app in Slack.
    }
  }
}

/** The stand-in: see fake-world.ts for what it answers. */
class FakeSlack implements SlackService {
  oauthReady() {
    return true;
  }

  authorizeUrl(input: { state: string; redirectUri: string }) {
    // As if the chair had chosen a channel on Slack's screen and pressed Allow.
    const url = new URL(input.redirectUri);
    url.searchParams.set("code", "fake-slack-code");
    url.searchParams.set("state", input.state);
    return url.toString();
  }

  async exchangeCode(input: { code: string; redirectUri: string }): Promise<SlackInstall> {
    fakeWorld().calls.push("slack.exchangeCode");
    if (input.code.includes("denied")) throw new SlackError("invalid_code");
    const world = fakeWorld();
    const n = world.nextId++;
    return {
      // Put together from its parts, so no whole webhook-shaped address sits in the code.
      webhookUrl: ["https://hooks.slack.com/services", `TFAKE${n}`, `BFAKE${n}`, `fakeslacksecret${String(n).padStart(4, "0")}`].join("/"),
      channel: "#new-guests",
      channelId: `CFAKE${n}`,
      team: "Fake Workspace",
      token: `xoxb-fake-token-${n}`,
    };
  }

  async post(webhookUrl: string, message: SlackMessage): Promise<SlackPostResult> {
    const world = fakeWorld();
    world.calls.push(`slack.post key:${lastFour(webhookUrl)}`);
    if (!slackWebhookAddress(webhookUrl) || webhookUrl.includes("invalid")) return refused("no_service");
    if (world.slackRefuse) return refused(world.slackRefuse);
    world.slackPosts.push({ webhookLast4: lastFour(webhookUrl), text: message.text, blocks: message.blocks });
    return { ok: true };
  }

  async revoke(token: string) {
    fakeWorld().calls.push(`slack.revoke key:${lastFour(token)}`);
  }
}

export function slack(): SlackService {
  const settings = env();
  return settings.SERVICES_MODE === "fake" ? new FakeSlack() : new LiveSlack(settings.SLACK_CLIENT_ID, settings.SLACK_CLIENT_SECRET);
}
