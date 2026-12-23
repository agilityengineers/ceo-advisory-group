/**
 * The feature list and what a new site starts with.
 *
 * Names and descriptions are the wording drawn on the super admin's
 * Feature access table. Defaults are the launch-default table in the brief.
 * Integrations are not listed here: they come from the `integrations`
 * table so the super admin can add one without a code change, and each
 * uses the switch key `integration:<key>`.
 */

export type FeatureDefault = "always_on" | "on" | "off";

export type FeatureDef = {
  key: string;
  name: string;
  description: string;
  startsWith: FeatureDefault;
  /** The switch stays locked until the Trusted Advisor group is verified. */
  needsVerifiedTaGroup?: boolean;
};

export const FEATURES = [
  {
    key: "front_page",
    name: "Front page and templates",
    description: "The site itself: front page, templates, logo, videos and articles.",
    startsWith: "always_on",
  },
  {
    key: "meetings",
    name: "Group meeting pages",
    description: "A page for each upcoming meeting, with the guest request form.",
    startsWith: "on",
  },
  {
    key: "leads",
    name: "Guests & leads",
    description: "The board where guest and CEO interview requests land.",
    startsWith: "on",
  },
  {
    key: "chair_page",
    name: "Chair page",
    description: "A chair page on the site, or a link to the Vistage page.",
    startsWith: "on",
  },
  {
    key: "speakers",
    name: "Speaker pages",
    description: "A page for each speaker, attached to meetings and events.",
    startsWith: "on",
  },
  {
    key: "co_chairs",
    name: "Co-chairs",
    description: "A second chair across the whole site, with their own sign-in.",
    startsWith: "on",
  },
  {
    key: "events",
    name: "Events",
    description: "Event pages with sign-up, seats and a waitlist.",
    startsWith: "off",
  },
  {
    key: "event_partners",
    name: "Event partners and sponsors",
    description:
      "Lists partners or sponsors on an event. Promotion only: nothing is sold through the platform.",
    startsWith: "off",
  },
  {
    key: "speaker_prework",
    name: "Speaker pre-work",
    description: "A Before the meeting section on speaker pages.",
    startsWith: "off",
  },
  {
    key: "ai_landing_pages",
    name: "AI landing pages",
    description: "Industry landing pages written with the chair's own AI key.",
    startsWith: "off",
  },
  {
    key: "trusted_advisors",
    name: "Trusted Advisors page",
    description: "The /trusted-advisors page and advisor sign-ins. Needs a verified group, below.",
    startsWith: "off",
    needsVerifiedTaGroup: true,
  },
  // Not in the drawings: the owner's addition, so it takes the last line of its own.
  {
    key: "onboarding",
    name: "Get started",
    description: "A guided first set-up for a new chair: their profile, groups, first meeting page and website.",
    startsWith: "on",
  },
  // From the brief for more than one domain. Not in the drawings.
  {
    key: "more_domains",
    name: "More than one domain",
    description: "The chair can add a second and third domain.",
    startsWith: "off",
  },
  {
    key: "domain_pages",
    name: "Different pages per domain",
    description: "The chair can choose what each domain shows: the whole site, or one chair's own page.",
    startsWith: "off",
  },
  // From the plan for account levels. Not in the drawings.
  {
    key: "site_names",
    name: "Group and chair addresses",
    description: "The chair can add a name under the main domain for a group or a city, and one for each chair's own page.",
    startsWith: "off",
  },
] as const satisfies readonly FeatureDef[];

export type FeatureKey = (typeof FEATURES)[number]["key"];

/**
 * What the platform's own site uses besides its front page: the board its
 * requests land on. It has no chair, so every other feature starts off
 * for it (see ensureMainSite) and it is left out of All chair sites.
 */
export const MAIN_SITE_FEATURES: readonly string[] = ["leads"];

/**
 * Switches that belong to the platform's own site and to no chair's. They
 * are not drawn on All chair sites and have no control anywhere in the
 * dashboard: each is off until it is switched on for the main site with
 * `setSiteFeature`, and while it is off nothing of it shows and the server
 * refuses it.
 */
export const MAIN_SITE_SWITCHES = [
  {
    key: "send_to_chair",
    name: "Send to a chair",
    description: "On the main site's board, the super admin can pass a person on to the board of a chair on this platform.",
    startsWith: "off",
  },
  {
    key: "area_links",
    name: "Areas on the front page",
    description: "The main site's front page links to the area pages the super admin has published.",
    startsWith: "off",
  },
] as const satisfies readonly FeatureDef[];

export function isMainSiteSwitch(key: string): boolean {
  return MAIN_SITE_SWITCHES.some((feature) => feature.key === key);
}

export const INTEGRATION_PREFIX = "integration:";

export function integrationFeatureKey(integrationKey: string): string {
  return `${INTEGRATION_PREFIX}${integrationKey}`;
}

export function isIntegrationFeatureKey(key: string): boolean {
  return key.startsWith(INTEGRATION_PREFIX);
}

export function findFeature(key: string): FeatureDef | undefined {
  return FEATURES.find((f) => f.key === key) ?? MAIN_SITE_SWITCHES.find((f) => f.key === key);
}

/** The integrations the platform offers. All start off. */
export const LAUNCH_INTEGRATIONS = [
  {
    key: "sendgrid",
    name: "SendGrid",
    switchName: "Connect SendGrid",
    switchDescription:
      "Integration. The chair can connect their own SendGrid account and send email from their own domain.",
    chairDescription: "Sends your email from your own domain.",
    credentialLabel: "SendGrid API key",
    credentialHelp: "Create a key in your own SendGrid account and paste it here.",
    availability: "available",
    isAddon: false,
    sort: 10,
  },
  {
    key: "cloudflare",
    name: "Cloudflare",
    switchName: "Connect Cloudflare",
    switchDescription:
      "Integration. The chair can connect their own Cloudflare account so their domain records are added for them.",
    chairDescription: "Adds the records your domain needs, so you do not have to.",
    credentialLabel: "Cloudflare API token",
    credentialHelp:
      "Create a token in your own Cloudflare account that covers your domain and paste it here.",
    availability: "available",
    isAddon: false,
    sort: 20,
  },
  // Not in the drawings: the owner's addition, a second way to hear about somebody new.
  {
    key: "slack",
    name: "Slack",
    switchName: "Connect Slack",
    switchDescription:
      "Integration. The chair can connect a Slack channel that is told when someone new arrives on Guests & leads.",
    chairDescription: "Posts new people on your Guests & leads board to a Slack channel.",
    credentialLabel: "Slack webhook address",
    credentialHelp:
      "In Slack, add an incoming webhook for the channel you want, then paste its address here. It starts with https://hooks.slack.com/.",
    availability: "available",
    isAddon: false,
    sort: 25,
  },
  {
    key: "call_flow_tracker",
    name: "Call Flow Tracker",
    switchName: "Connect Call Flow Tracker",
    switchDescription:
      "Add-on integration. The chair can connect a Call Flow Tracker account to their site.",
    chairDescription: "Add-on. Tracks the phone calls your site brings in.",
    credentialLabel: null,
    credentialHelp: null,
    // Wired up later: the switch and the two states exist, the connection does not.
    availability: "coming_soon",
    isAddon: true,
    sort: 30,
  },
] as const;
