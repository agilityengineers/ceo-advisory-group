/**
 * The front desk.
 *
 * Every address the platform answers on (the app address, each chair's
 * starter address, each chair's own domain) arrives at Cloudflare. This
 * Worker forwards the request to the one app on Replit and tells it, in a
 * way that cannot be forged, which address the visitor used.
 *
 * The app believes `x-site-host` only when `x-edge-secret` matches the
 * secret it shares with this Worker. Both headers are always overwritten
 * here, so a visitor who sends their own gets nowhere.
 */

/**
 * Replit answers /robots.txt itself on the app's replit.app address, with
 * a file that tells every search engine to stay away. The app never sees
 * that request, so each site's own robots file is asked for under this
 * name, which the app reads as /robots.txt. Keep it the same as
 * ROBOTS_ALIAS in src/server/tenancy/host.ts.
 */
export const ROBOTS_ALIAS = "/robots-file";

export interface Env {
  /** Where the app lives, for example https://your-app.replit.app */
  ORIGIN_URL: string;
  /** The same value as EDGE_SHARED_SECRET in the app's secrets. */
  EDGE_SHARED_SECRET: string;
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!env.ORIGIN_URL || !env.EDGE_SHARED_SECRET) {
      return new Response("The Worker is missing ORIGIN_URL or EDGE_SHARED_SECRET.", { status: 500 });
    }

    const incoming = new URL(request.url);
    const reading = request.method === "GET" || request.method === "HEAD";
    // A page asked for without https: the same page with it, for good.
    if (incoming.protocol === "http:" && reading) {
      return Response.redirect(`https://${incoming.host}${incoming.pathname}${incoming.search}`, 301);
    }
    const path = incoming.pathname === "/robots.txt" && reading ? ROBOTS_ALIAS : incoming.pathname;
    const target = new URL(path + incoming.search, env.ORIGIN_URL);

    const headers = new Headers(request.headers);
    headers.set("x-site-host", incoming.host);
    headers.set("x-edge-secret", env.EDGE_SHARED_SECRET);
    // Sign-in and form posts compare the browser's address with these.
    headers.set("x-forwarded-host", incoming.host);
    headers.set("x-forwarded-proto", "https");
    const visitor = request.headers.get("cf-connecting-ip");
    if (visitor) headers.set("x-forwarded-for", visitor);

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    return fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      // Pass redirects back to the browser instead of following them here.
      redirect: "manual",
    });
  },
};

export default worker;
