/**
 * The browser's rules for every page: where scripts, styles, pictures and
 * frames may come from, and what the page may never do.
 *
 * Scripts run only with the nonce made for that one request (every page here
 * is rendered per request, so each gets its own), plus whatever those scripts
 * load in turn ('strict-dynamic'), which is how the sign-in service loads.
 * Styles allow inline: React writes style attributes, and the sign-in
 * service writes its own at run time.
 *
 * This file has no imports on purpose: the request proxy uses it too.
 */

/** The video sites a page may play from, once a visitor presses play (see VideoCard). */
export const VIDEO_FRAME_HOSTS = ["https://www.youtube-nocookie.com", "https://player.vimeo.com"];

/** Hosts the sign-in service needs on the app's own address (its documentation, "CSP headers"). */
function clerkSources(frontendApi: string) {
  const api = [`https://${frontendApi}`];
  return {
    script: [...api, "https://challenges.cloudflare.com", "https://*.protect.clerk.com"],
    connect: [...api, "https://*.protect.clerk.com:*", "https://clerk-telemetry.com"],
    frame: ["https://challenges.cloudflare.com", "https://*.protect.clerk.com"],
  };
}

/**
 * The sign-in service's own address, read from its publishable key
 * ("pk_live_" or "pk_test_" and the address, base64, ending in "$").
 */
export function clerkFrontendApi(publishableKey: string | undefined): string | null {
  const encoded = publishableKey?.match(/^pk_(?:live|test)_(.+)$/)?.[1];
  if (!encoded) return null;
  try {
    const decoded = atob(encoded);
    const host = decoded.endsWith("$") ? decoded.slice(0, -1) : "";
    return /^[a-z0-9.-]+$/i.test(host) ? host.toLowerCase() : null;
  } catch {
    return null;
  }
}

export type PolicyInput = {
  nonce: string;
  /** The app's own address (sign-in and dashboards), where the sign-in service loads. */
  appHost: boolean;
  /** Set when the sign-in service is in use, from its publishable key. */
  clerkFrontendApi: string | null;
  /** `next dev`: React needs eval for its error overlay. */
  development: boolean;
};

export function contentSecurityPolicy(input: PolicyInput): string {
  const clerk = input.appHost && input.clerkFrontendApi ? clerkSources(input.clerkFrontendApi) : null;
  const directives: [string, string[]][] = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${input.nonce}'`, "'strict-dynamic'", ...(input.development ? ["'unsafe-eval'"] : []), ...(clerk?.script ?? [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    // Article pictures come from each feed's own site.
    ["img-src", ["'self'", "data:", "blob:", "https:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(clerk?.connect ?? [])]],
    ["frame-src", [...VIDEO_FRAME_HOSTS, ...(clerk?.frame ?? [])]],
    ["worker-src", ["'self'", "blob:"]],
    ["media-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    // A form may hand over to a booking link on any secure site: Chrome
    // applies this to where the server sends the browser after a form is sent.
    ["form-action", ["'self'", "https:"]],
    [
      "frame-ancestors",
      input.development
        ? ["'self'", "https://replit.com", "https://*.replit.com", "https://*.replit.dev"]
        : ["'none'"],
    ],
  ];
  if (!input.development) directives.push(["upgrade-insecure-requests", []]);
  return directives.map(([name, sources]) => [name, ...sources].join(" ")).join("; ");
}

/** A fresh, unguessable nonce for one request. */
/** A request's nonce, from the policy the proxy gave it: every script tag on a page carries it. */
export function nonceOf(policy: string | null): string | undefined {
  return policy?.match(/'nonce-([^']+)'/)?.[1];
}

export function makeNonce(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}

/** What every response carries, pages and files alike (set in next.config.ts). */
export function staticSecurityHeaders(production: boolean): { key: string; value: string }[] {
  return [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ...(production ? [{ key: "X-Frame-Options", value: "DENY" }] : []),
    // Nothing here uses the camera, the microphone, the location or payments.
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
    // A chair's own domain may have other parts that are not on https, so
    // the rule stays with each address and is never preloaded.
    ...(production ? [{ key: "Strict-Transport-Security", value: "max-age=31536000" }] : []),
  ];
}
