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

## Do not route these yet

`ceo-advisory-group.com` and `www.ceo-advisory-group.com` still serve the
current live site. A wildcard route (`*.ceo-advisory-group.com/*`) would
capture `www`, so it waits until launch day. Names already used by other
services (`agreements`, `email`, `ga`, `va-training` and the SendGrid records)
are not proxied by Cloudflare and are unaffected either way.
