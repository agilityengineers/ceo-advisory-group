# The Cloudflare Worker

One small program that sits in front of the app. Whatever address a visitor
uses, the Worker forwards the request to the single app on Replit and passes
along the address they used, together with a shared secret so the app knows
the message really came from the Worker.

## Why it exists

Replit links domains one at a time, by hand, and asks for Cloudflare's proxy
to be off. A platform with a starter address per chair, plus chairs' own
domains, needs many addresses on one app with Cloudflare in front. The Worker
gives that on Cloudflare's Free plan.

## Settings

| Name | Where | What |
| --- | --- | --- |
| `ORIGIN_URL` | `wrangler.jsonc` | The app's address on Replit, such as `https://your-app.replit.app` |
| `EDGE_SHARED_SECRET` | Worker secret | A long random value. The same value goes in the app's secrets on Replit |

## Order of work (step 0 of the build)

1. Publish the app on Replit and note its `replit.app` address.
2. Put that address in `ORIGIN_URL`. Create `EDGE_SHARED_SECRET` and add it to
   both the Worker and the app.
3. Add a proxied DNS record for `app` and deploy the Worker with the single
   route in `wrangler.jsonc`.
4. Open `https://app.ceo-advisory-group.com/api/edge-check`. It should report
   `"hostSeen": "app.ceo-advisory-group.com"` and `"cameThroughWorker": true`.
5. Add one test starter address (a proxied DNS record and a route for it) and
   check that `/api/edge-check` on it names the right site.

## What the Worker changes on the way

Almost nothing: it passes each request on as it came. Two exceptions.

- **A robots file.** Replit answers `/robots.txt` itself on the app's
  `replit.app` address, with a file that tells every search engine to stay
  away. The Worker asks the app for `/robots-file` instead, which the app
  reads as `/robots.txt`, so each address gets its own.
- **A page asked for without https** is sent to the same page with it, for
  good (301). A form sent without https is passed on as it is.

After a change to `worker/src/index.ts`, publish the app first, then deploy
the Worker (`npx wrangler deploy` from `worker/`), then open `/robots.txt`
on a chair's site: it should name that site's own sitemap, not say
`Disallow: /`. A deploy from `wrangler.jsonc` declares only the routes
written there, so check the routes in Cloudflare afterwards.

## Do not route these yet

`ceo-advisory-group.com` and `www.ceo-advisory-group.com` still serve the
current live site. A wildcard route (`*.ceo-advisory-group.com/*`) would
capture `www`, so it waits until launch day. Names already used by other
services (`agreements`, `email`, `ga`, `va-training` and the SendGrid records)
are not proxied by Cloudflare and are unaffected either way.

## Chairs' own domains (Cloudflare for SaaS)

A chair's own domain reaches the same Worker through Cloudflare for SaaS
"custom hostnames" on the platform's zone. The app creates and checks them
itself (Profile & integrations, part 2). It needs this set up once, by hand.
None of it has been run against the live zone yet.

1. In the zone, add an originless, proxied record for the fallback origin:
   `fallback` `AAAA` `100::`. Under SSL/TLS, Custom Hostnames, set it as the
   Fallback Origin.
2. Add the name chairs point their domain at: a proxied `CNAME` named
   `customers` to `fallback.ceo-advisory-group.com`.
3. Give the Worker the route `*/*` on the zone, so every custom hostname
   reaches it. That route also matches the main domain and `www`: until
   launch day, add `ceo-advisory-group.com/*` and
   `www.ceo-advisory-group.com/*` as routes with the Worker set to None.
   Once they reach the app, the main domain and `www` show the main site,
   which names no chair; each chair's site is on its starter address.
4. Create an API token with one permission, Zone, SSL and Certificates,
   Edit, for this zone only. Put it in the app's secrets with the zone ID:

| Name | What |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | The token from step 4 |
| `CLOUDFLARE_ZONE_ID` | The zone ID from the zone's Overview page |
| `CLOUDFLARE_CNAME_TARGET` | `customers.ceo-advisory-group.com` |

Without all three, chairs cannot connect a domain: the app says so instead
of handing out records that would never connect.

### The bare domain (`@`)

Cloudflare's Free, Pro and Business plans do not include apex proxying, so a
chair's bare domain (`yourdomain.com`) cannot be pointed here with an `A`
record. It works only where the chair's domain host allows a `CNAME` at the
top of the domain (Cloudflare does, by flattening it; some hosts call it
ALIAS or ANAME). Where it does not, the chair connects `www` and forwards
the bare domain to it at their domain host. The app shows both records, each
with its own status, and says this when `www` is connected and `@` is not.
