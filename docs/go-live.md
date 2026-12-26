# Go live: Chair Dashboard, the main domain and your own addresses

This is the running order for the day you open the doors. Think of it as
opening a building floor by floor: Chair Dashboard first, on addresses nobody
uses yet, then the lobby (the general site on the main domain), then your own
suite. Every part can be undone, and you can stop after any of them.

Nothing here has been done yet. Each part needs the owner's go-ahead on the
day.

## Before the day

- [ ] The step branches are merged, in order, and `npm run check` and
      `npm run test:e2e` pass on the result.
- [ ] A fresh copy of the database is kept outside Replit (`pg_dump`), with
      `SECRETS_ENCRYPTION_KEY` beside it.
- [ ] `SENDGRID_API_KEY` is set, and mail from `noreply@` and
      `invitation@` reaches an inbox, not the spam folder.
- [ ] `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID` and
      `CLOUDFLARE_CNAME_TARGET` are set, and the Worker has its `*/*` route
      with the main domain and `www` left out (`worker/README.md`).
- [ ] You own chair-dashboard.com and chairdashboard.com, and can change
      their DNS records.
- [ ] You have read the landing page, the description for search engines and
      the invitation email, and changed what you want changed.
- [ ] The names you want under the main domain reach the app. With the
      wildcard record and Worker route in place (`worker/README.md`) every
      name does. Without them, add a proxied DNS record and a route for each
      name in part 5, such as `alpharetta` and `laird-carmichael`.

## 1. Publish

- [ ] Publish on Replit. It brings the database up to date by itself.
- [ ] Open `/api/health` on the app's address: `{"ok":true}`.
- [ ] Sign in and open Dashboards. Chair Dashboard is there, switched off.
- [ ] Open one chair site and the main site. Nothing about them has changed.

To undo: publish the version before. The new tables can stay.

## 2. Connect chair-dashboard.com

- [ ] On Dashboards, Name and addresses, choose Show records for
      chair-dashboard.com. This sets the address up at Cloudflare.
- [ ] Add the records where the domain's DNS is kept, then Check again until
      it says Connected.
- [ ] Open `https://chair-dashboard.com/api/edge-check`. It names Chair
      Dashboard and says the request came through the Worker.
- [ ] On Landing page, look at Preview, then Publish changes.
- [ ] Switch on "Show this dashboard to visitors", and open the page on a
      phone and on a computer.

To undo: switch the dashboard off. Its address is then not found.

## 3. One request, from end to end

Use an email address of your own that has no account on the platform.

- [ ] Send the form on chair-dashboard.com. The thank-you message shows.
- [ ] The notice arrives at the `SUPER_ADMIN_EMAILS` address, and in Slack if
      you connected a channel.
- [ ] The request is New on the Requests tab. Press Send invitation. It turns
      to Invited, and the email arrives with a working link.
- [ ] Follow the link, sign in, and the request turns to Joined.
- [ ] Remove the request. The chair site it made is a real one, and no screen
      takes a chair site away yet: keep it as your test site.
- [ ] Connect chairdashboard.com the same way as in part 2. Opening it lands
      on chair-dashboard.com, at the same page.
- [ ] When you are happy with the page, switch on "Let search engines list
      this page". Check `/robots.txt` and `/sitemap.xml` on
      chair-dashboard.com.

## 4. The general site on the main domain

ceo-advisory-group.com keeps the general CEO Advisory Group site. It names no
chair on its own pages, and it is the base address for every chair: a free
chair's page lives under it, and a full account takes names in front of it.
It does not move to your chair site.

- [ ] If the main domain and `www` still show the old website, take away the
      two Worker routes set to None (`worker/README.md`), so they reach the
      app. This is the one moment the public sees a different website on the
      main domain.
- [ ] Open ceo-advisory-group.com and its `www` form: the general site, with
      no chair named. Open `/api/edge-check` there: it names the main site.
- [ ] On All chair sites, under **Requests with no chair**, choose your own
      chair site as the home site.
- [ ] Send one CEO interview request on ceo-advisory-group.com. It asks your
      city and state, you are emailed, and it is on your site's Guests & leads
      board under **General site**, apart from your own people.

To undo: put the two Worker routes back, and set the home site to None.

## 5. Your own three addresses

Your chair site is `clarence-williams.ceo-advisory-group.com` today. This
part gives the group its own name and each chair theirs:

| Address | Shows |
| --- | --- |
| `alpharetta.ceo-advisory-group.com` | The whole site, as its main address |
| `clarence-williams.ceo-advisory-group.com` | Your own page |
| `laird-carmichael.ceo-advisory-group.com` | Laird's own page |

- [ ] On All chair sites, switch on **Group and chair addresses** for your
      site. Chair page must be on, and you and Laird each need a page saved
      as "A page on my own site".
- [ ] On Profile & integrations, **More addresses**: add the name
      `alpharetta`, then choose **Make main** beside it.
- [ ] Press **Add laird-carmichael.ceo-advisory-group.com for Laird
      Carmichael's page**.
- [ ] Beside `clarence-williams.ceo-advisory-group.com`, under What it shows,
      choose your own page.
- [ ] Open all three addresses. Each page names its own address as its real
      one. A link you shared before, such as a meeting page at
      `clarence-williams.`, leads on to the same page at `alpharetta.`.

To undo: set `clarence-williams.` back to The whole site, choose Make main
beside it, and remove the two names.

## 6. Account levels, free pages and areas

Nothing here has to happen on the day. Each is ready when you want it.

- [ ] **Levels.** Every chair already on the platform is Complimentary. A
      chair who joins from Chair Dashboard starts Free. Change a level under
      Account levels on All chair sites.
- [ ] **A free chair's page.** Make one test site with a Free account, give
      its chair a name and a group with a city and state, and open the
      address Chair page shows, such as
      `ceo-advisory-group.com/of/ga/alpharetta/chief-executive/jane-doe`.
      Send its form: the request is on that chair's board, and a copy is on
      yours under **Other chairs' pages**.
- [ ] **Area pages.** On Areas, add an area, put chairs on it in the order
      you want, and publish it. Then, if you want the main site's front page
      to link to your area pages, switch that on at the top of Areas.

## 7. Taking payment

Nothing here has to happen on the day. Until it is done, nothing can be
bought and levels are set by hand. Do it first with Stripe in **test
mode**, where no real money moves, then again in live mode.

- [ ] **Make the prices in Stripe.** Under Product catalogue, add a
      product for each plan (Growth Track, Authority Track) and for each
      add-on that is paid for by itself (Premium Leads), each with one
      recurring monthly price. Copy each price's id: it starts with
      `price_`.
- [ ] **Switch on the customer portal.** In Stripe, under Settings,
      Billing, Customer portal, save the settings once, and allow
      customers to cancel at the end of the billing period. Manage billing
      does not open until this is saved.
- [ ] **Add the webhook.** Under Developers, Webhooks, add an endpoint
      that sends to `https://<the app's address>/api/stripe/webhook`, with
      four events: `checkout.session.completed`,
      `customer.subscription.created`, `customer.subscription.updated`
      and `customer.subscription.deleted`. Copy its signing secret: it
      starts with `whsec_`.
- [ ] **Add the two keys to Replit Secrets**, never to a chat or an email:
      `STRIPE_SECRET_KEY` (Developers, API keys; it starts with `sk_`) and
      `STRIPE_WEBHOOK_SECRET`. Publish again. Plans & billing now says
      **Connected**.
- [ ] **Put the plans on offer.** On Plans & billing, add each plan by its
      price id. The amount shown should be the one you set in Stripe. Tick
      the add-ons Authority Track includes. Give Premium Leads its price.
- [ ] **Buy one, in test mode.** Make a test site with a Free account,
      sign in as its chair, choose a plan on Add-ons, and pay with
      Stripe's test card `4242 4242 4242 4242`. Back on Add-ons the plan
      shows and the menu is the full one. You should get the email that a
      chair enrolled.
- [ ] **Cancel it.** Use Manage billing to cancel. The screen says when
      the plan ends. In Stripe, cancel the subscription immediately: the
      account is Free again within a minute, and its pages are still in
      the dashboard when you set it back by hand.
- [ ] **Go live.** Switch Stripe to live mode and repeat the first four
      steps there: live prices, a live webhook, and the live keys in
      Replit Secrets. Remove the test plans from Plans & billing and add
      the live ones.

A chair who has already paid on Authority Desk's own checkout does not
pay twice. If the payment is in this Stripe account, attach their
subscription on Plans & billing. If it is not, set their level by hand
and include their add-ons there.

## 8. Chair Dashboard becomes the platform's home

Chair Dashboard is the platform: where a chair signs in, the name on the
platform's email, and what a chair pays for. CEO Advisory Group stays the
general site and the family of addresses chairs' public pages live under.
Nothing a visitor sees moves.

Do the four parts in this order. Only part C has a moment when sign-in
does not work, and it lasts about as long as one publish.

### A. Search engines (no outage)

- [ ] Publish the app, then deploy the Worker again (`worker/README.md`).
      Open `/robots.txt` on `alpharetta.ceo-advisory-group.com`: it names
      that site's own sitemap. Before this it said `Disallow: /`, which
      told every search engine to stay away from every chair's site.
- [ ] On Dashboards, Search engines, upload a picture for shared links if
      you want your own, then switch on "Let search engines list this
      page". Open `https://chair-dashboard.com/sitemap.xml`: it lists the
      page, `/terms` and `/privacy`.
- [ ] On Dashboards, Name and addresses, add `www.chair-dashboard.com`,
      choose Show records, and add the record it lists in Cloudflare.
      Opening it then lands on chair-dashboard.com.
- [ ] `www.ceo-advisory-group.com` shows an error page today (525). In
      Cloudflare, Workers Routes, remove the route
      `www.ceo-advisory-group.com/*` that is set to None, so `www` reaches
      the app like every other name. It then shows the general site.
- [ ] In Google Search Console, add chair-dashboard.com,
      ceo-advisory-group.com and alpharetta.ceo-advisory-group.com, and
      submit each one's `/sitemap.xml`.

### B. Email from chair-dashboard.com (no outage)

chair-dashboard.com has no mail records today, so mail sent from it would
fail or land in spam. Do every step before changing the setting.

- [ ] In SendGrid, Settings, Sender Authentication, choose **Authenticate
      Your Domain** for `chair-dashboard.com`, with automated security on.
      Add the records it lists (three CNAMEs and one TXT) to the
      chair-dashboard.com zone in Cloudflare as **DNS only**, then press
      Verify in SendGrid.
- [ ] Give the domain somewhere to receive mail, so a reply reaches a
      person: add chair-dashboard.com to Google Workspace as a domain
      alias, or switch on Cloudflare Email Routing and forward
      `support@chair-dashboard.com` to your own inbox.
- [ ] In Replit Secrets, add `PLATFORM_EMAIL_DOMAIN` =
      `chair-dashboard.com` and `PLATFORM_CONTACT_EMAIL` =
      `support@chair-dashboard.com`. Publish.
- [ ] On Chair outreach, send a test to yourself. It comes from
      `invitation@chair-dashboard.com`. In Gmail, Show original: SPF,
      DKIM and DMARC all say PASS.
- [ ] Start small. A new domain has no history with Gmail or Outlook:
      send invitations one at a time for the first weeks before any
      larger outreach.
- [ ] Let SendGrid report back, so the super admin's Email screen says
      Delivered, Bounced and Marked as spam and not only Sent. In
      SendGrid, Settings, Mail Settings, Event Webhooks, add a webhook
      that posts to the address the Email screen shows
      (`https://<app address>/api/sendgrid/events`). Tick Delivered,
      Bounced, Dropped, Deferred and Spam Reports, switch on **Signed
      Event Webhook**, and save. Copy the public key it then shows into
      Replit Secrets as `SENDGRID_WEBHOOK_PUBLIC_KEY`, and publish. Send
      yourself a test from Chair outreach: within a minute or two its
      row on Email reads Delivered.
- [ ] Add `PLATFORM_POSTAL_ADDRESS` to Replit Secrets: the company's
      postal address on one line. It ends every Chair outreach message.
- [ ] Ask for DMARC reports. In Cloudflare, the `_dmarc` record for
      chair-dashboard.com is `v=DMARC1; p=none;` today, which sends no
      reports to anybody. Switch on Cloudflare's DMARC Management for the
      zone (as ceo-advisory-group.com has), or add an address of your own
      to the record, such as `rua=mailto:dmarc@chair-dashboard.com`.
      After a few weeks of clean reports, change `p=none` to
      `p=quarantine`.
- [ ] In the Chair Dashboard application in Clerk, Customization, add the
      logo and the brand colour (`#003f5e`), and a support email. The
      sign-in codes Clerk sends then look like the rest of the
      platform's email. The app does not change these: they are Clerk's.

To undo: remove `PLATFORM_EMAIL_DOMAIN` and publish. Mail comes from
ceo-advisory-group.com again.

### C. Sign-in at app.chair-dashboard.com (about one publish)

Chair Dashboard has a Clerk application of its own, beside the one made
for CEO Advisory Group, which is left exactly as it is. Think of a second
front door built and fitted with its own lock before anybody is asked to
use it: the switch is the moment the sign is moved, and the first door is
still there if it has to be moved back.

Already done, with nothing live changed:

- The Clerk application **Chair Dashboard**, with its production side on
  `chair-dashboard.com`. Its records are in the chair-dashboard.com zone
  in Cloudflare, and Clerk has checked them.
- Its settings match the first one: only invited people can sign in, the
  same password rules, lock-out and session length, and its Terms and
  Privacy links are `https://chair-dashboard.com/terms` and `/privacy`.
- The five people who had accounts are in it, with no password. Each
  signs in once with a code sent to their email, or with Google,
  Microsoft or LinkedIn, and can set a password afterwards.
- `app.chair-dashboard.com` reaches the app through Cloudflare and
  answers "not found" until the switch.

The app knows a person by their email address, so somebody who signs in
through the new application finds their sites and their access as they
left them. Nothing in the database is moved.

Before the switch:

- [ ] **Steps 39 to 41 are merged and published.** The switch needs the
      code that sends the old sign-in address on to the new one.
- [ ] **Sign-in with Google, Microsoft and LinkedIn.** In each of the
      three consoles (Google Cloud, Microsoft Entra, LinkedIn Developers)
      make a new sign-in app named Chair Dashboard. In Clerk, open the
      Chair Dashboard application, SSO connections, add each provider
      with "use custom credentials", and copy the redirect address Clerk
      shows there into that provider's app. Type the client id and secret
      into Clerk yourself, never into a chat or an email. Use
      `https://chair-dashboard.com/terms` and `/privacy` wherever a
      console asks for them. Until one is added, that button is not shown
      and people sign in with their email.
- [ ] **Check your Clerk plan.** If it is charged for each application,
      this one needs its own until the first is removed.

The switch, in one go:

- [ ] In Replit Secrets, set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and
      `CLERK_SECRET_KEY` to the Chair Dashboard application's production
      keys (Clerk, API keys). Keep the two old values somewhere safe.
- [ ] Set `APP_HOSTS` to
      `app.chair-dashboard.com,app.ceo-advisory-group.com` (the new one
      first). It is in `.replit`, under `[userenv.production]`.
- [ ] Publish. Sign-in is unavailable only while the publish runs.
- [ ] **Check.** `https://app.chair-dashboard.com/sign-in` shows Chair
      Dashboard. Sign in with your email and a code: your sites are
      there. `https://app.ceo-advisory-group.com/sign-in` lands on the
      new address, and so does an invitation link from an email sent last
      week.
- [ ] Tell the other four people to sign in at the new address with
      their email. An invitation to co-host an event sent to somebody new
      before the switch has to be sent again; every other link works.
- [ ] **In your Slack app**, add the redirect address
      `https://app.chair-dashboard.com/integrations/slack/callback`.

Keep `app.ceo-advisory-group.com` in `APP_HOSTS`, second, for at least a
year. Invitation links last 30 days and outreach links 60, and people
keep bookmarks far longer. Keep its DNS record and Worker route too.

To undo: put the two earlier keys and the earlier `APP_HOSTS` back, and
publish. The first Clerk application was never changed, so everybody's
earlier password works again.

Once you are sure, and not before: remove the first Clerk application,
and its five records (`clerk`, `accounts`, `clkmail`, `clk._domainkey`,
`clk2._domainkey`) from the ceo-advisory-group.com zone.

### D. Stripe, last

- [ ] Do part 7 with the webhook at
      `https://app.chair-dashboard.com/api/stripe/webhook`.
- [ ] In Stripe, Settings, set the public business name, the statement
      descriptor, the support address and the website to Chair Dashboard
      and chair-dashboard.com, with the Terms and Privacy links
      `https://chair-dashboard.com/terms` and `/privacy`. This is what a
      chair sees on the page where they pay and on their card statement.

## After the day

- [ ] Submit the page lists (`/sitemap.xml`) of chair-dashboard.com,
      ceo-advisory-group.com and alpharetta.ceo-advisory-group.com in Google
      Search Console.
- [ ] Read the Chair Dashboard landing page once more. It says a chair's site
      is live at `your-name.ceo-advisory-group.com`, which is now true of a
      full account only: a free chair starts with one page.
