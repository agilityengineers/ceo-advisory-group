<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Project rules: CEO Advisory Group platform

Read `README.md` first. The design files in `design/` are the source of truth
for every screen; the build brief holds the rules the screens cannot show.
`python3 -I scripts/design-outline.py design <folder>` writes a readable
outline of every design file.

### Rules that hold everywhere

- **Match the design.** Keep layout, wording, colours and type as drawn. Text in
  square brackets is placeholder data. `Main.dc.html` (Template 1) is an exact
  replica of the current site: reproduce it, do not restyle it.
- **One site never sees another site's data.** Site-owned tables carry
  `site_id` and get `SELECT app_enable_site_rls('<table>')` in the migration
  that creates them. Feature code uses `siteDb(siteId, tx => ...)`.
  `platformDb()` is for `src/server` and `src/features/admin` only.
- **Enforce roles on the server.** Pages start with `requireSiteAccess`,
  actions with `assertSiteAccess` (or the super admin equivalents).
- **Every feature has a switch.** Off means no sidebar link, no page, no
  working address, and the server refuses the write.
- **An account level is a ceiling over the switches.** A chair site is
  Free, Paid or Complimentary (`sites.account_level`). What a level allows
  is said only in `src/features/access/levels.ts`; `getSiteFeatures` and
  the guards apply it, so keep asking `features.isOn(...)` and
  `context.can(...)` and never the level itself for a feature or a screen.
  For what is neither (an address or a domain of its own) ask
  `levelAllows`. A level changes only through `setAccountLevel`
  (`src/server/account-levels.ts`), and moving a chair down deletes
  nothing. The super admin's own table reads `features.switched`.
- **Chairs are chairs.** Never call a chair a partner. "Partner" only means an
  event partner or sponsor.
- No paid events. Partners are listed only. A chair pays for a plan or an
  add-on, and for nothing else, on Stripe's own page (the billing rules
  below). The platform never states a price of its own: every amount
  shown is the one Stripe gave for a price id. A free chair can also ask
  about upgrading by email, and the super admin can still set any level
  by hand.
- Keys and tokens: encrypt at rest (`src/server/crypto.ts`), test before
  saving, show only the last four characters, never log, record who connected
  or disconnected and when.
- Private Trusted Advisor contact details must never reach the browser.
- Always show a meeting's date. Show its location only on an event, or when
  the chair chooses to.
- Every public and dashboard page must work on a phone and meet WCAG AA.
- Time rules (Not a fit after N days, resources after the meeting, event
  ended) are worked out when a page is read. There are no background timers.
- Check each service's current documentation before building against it
  (Clerk, SendGrid, Cloudflare, Replit, and Next.js in
  `node_modules/next/dist/docs/`).
- Plain wording in the product: short sentences, no jargon, no arrows or
  emoji, sentence case.
- An assistant's screens are their own: check `context.can(...)`, never the
  role. Use `context.actsAsChair` for what only a chair, co-chair, the super
  admin or an assistant with Full access may do (keys, other people's
  access). `context.isChair` is for what belongs to a chair as a person:
  Get started, leading a group, being named on a page.
- Full access (`site_members.full_access`) is an assistant the super admin
  trusts with everything a chair does on the site: every screen, now and
  later (`capabilitiesFor`), keys and other assistants' access. They stay
  an assistant: never in a group, never named or pictured on a page, never
  sent to Get started. Only the super admin switches it, signed in as
  themselves (`setFullAccess`, `canGrantFullAccess`), on Team & access or
  People. Use it instead of making an assistant a co-chair.
- Email a site sends in its chair's name (invitations, confirmations,
  notices) goes through `sendSiteEmail`, which decides the sender and the
  reply address. `sendEmail` is for the platform's own messages.
- A message is written once, as plain text. Its HTML part is made from
  those words by `src/server/services/email-layout.ts`, under the
  platform's name for `sendEmail` and the site's name for `sendSiteEmail`:
  never write a message's HTML by hand, and never put the platform's name
  on a site's email. Name the main link's button with `button`; the link
  is the first line of the text that is a web address and nothing else.
  Outreach is `plain`: a note from one person to another.
- No message is sent from an address somebody is expected to read. A
  reply goes where the message names, else to the platform's team
  (`sendEmail`); for a site, where its chair chose, else a chair's public
  email address, else the platform's team (`replyAddressFor`).
- A visitor who sends a public form is told it arrived through
  `confirmRequest` (`src/features/leads/confirm.ts`), after `createLead`
  and `notifyNewLead`. It says a meeting's date and never its place, names
  only the chairs the form named, and sends back nothing the person typed
  but their first name (`greetingName`). A new public form calls it.
- A person whose invitation has become a way in is welcomed by
  `sendWelcomes` (`src/server/welcome.ts`), after the membership is kept:
  the platform's own message for a chair, co-chair or assistant, the
  site's for a Trusted Advisor. Never while the super admin is viewing as
  them.
- A speaker's email address (`speakers.contact_email`) is the chair's
  private note of how to reach them: shown on the chair's screen only,
  never part of a page, never in the audit log. A speaker's access code
  is never in an email (`src/features/speakers/notify.ts`).
- What became of a message after SendGrid took it (`email_log.delivery`)
  is written only by `recordDelivery` (`src/server/email-events.ts`), and
  believed only when SendGrid signed it (`signedBySendgrid`, on the
  request exactly as it arrived). The Email screen
  (`src/features/admin/email/`) is the super admin's alone and checks for
  the super admin itself. A new kind of message gets its plain name in
  `KIND_LABEL` there.
- Every outside service sits behind an interface with a stand-in. Tests run
  with `SERVICES_MODE=fake` and never call a real service.
- What visitors see changes only on Publish. Front page settings are a draft
  until then (`src/features/front-page/store.ts`); public pages read the
  published copy, and the preview at `/preview/<site>` reads the draft.
- An address somebody typed is fetched only through `fetchOutside`
  (`src/server/services/outside-fetch.ts`). Text from outside (feeds, video
  titles) is printed as plain text, and pasted embed code is never put on a
  page: keep the id, rebuild the address.

- A chair page has no draft: Save on Dashboard, Chair page is live. Name,
  city, photo and Vistage link are `chair_profiles` fields, shared with
  Profile & integrations; never copy them into another table.
- A chair page's About section prints the chair's story (`story`) under
  "About <first name>" and their `approach` once, under its own "How I
  run my group" heading; an empty one leaves no heading. Beside them,
  under Experience, `about_media` shows nothing, a picture cropped to fill
  the space, or the page's own video, whole, at its own shape, which then
  leaves the video section further down. Nothing rewrites a chair's words:
  `npm run chair-pages:report` lists stories that repeat the group's
  format (`storyRepeats`) with a suggested shorter one (`trimmedStory`).
- A chair page's photo is square or round (`chair_pages.photo_shape`,
  Square to start). The square is 280 pixels wide beside the name; the
  round photo is 190 pixels, the largest round photo on the site, with a
  gold ring (white on Classic), and on a phone it sits above the name at
  120 pixels.
- Wherever a page names a chair, print the name with `ChairNameLink`
  (`src/features/chair-page/ChairNameLink.tsx`), fed by `chairLink`
  (`links.ts`): the chair's own page, their Vistage page in a new tab, or
  plain text when neither exists or the feature is off. Do not build the
  link by hand.
- A link to a page from a later step shows only once that page exists and
  its feature is on. For the chair page, `src/features/chair-page/targets.ts`
  is the one place that knows: `nextMeetingPages` gives the next published
  meeting of a group's program, and Trusted Advisors fills in
  `trustedAdvisorsPage`.
- A group is the site's own record (`groups`), led by the chairs and
  co-chairs ticked on it (`group_chairs`); a new group, and a chair who
  joins later, start with every chair ticked. Its store is
  `src/features/groups/`. Its internal name is Vistage's name or number
  ("TA 01533"): private, for the dashboard and the super admin only. A
  group reaches a visitor, a public action's answer, an advisor or a
  co-host only through `toPublicGroup` (`public.ts`), which leaves the
  internal name out; with no public name, pages use `groupPublicName`'s
  generic wording ("our Trusted Advisor group"). Never print a group by
  any other field.
- A page that belongs to a group names that group's chairs, with
  `groupChairsOf` over `view.everyChair`. Where a page keeps its own
  list of who gets its requests (a meeting page's "Send requests to"),
  that list starts with the group's chairs and the assistants who get
  the board's email (`startingRecipients`); elsewhere (introductions,
  landing pages) requests go to the group's chairs (`chairMemberIds`).
  The site-wide Single chair / Co-chairs setting is for the front page
  hero and closing band only.
- A meeting page belongs to a group (`groupId`, kept in both copies like
  the rest of the page); a page saved before it had one belongs to the
  first group of its type. The Trusted Advisors page belongs to a
  Trusted Advisor group (`advisor_pages.group_id`, `choosePageGroup`),
  and verification is per group (`group_verifications`): the page's
  switch unlocks once one of the site's groups is verified.
- Public wording a chair saves (Trusted Advisors, meeting and landing
  pages, page addresses, a group's public name and description) is
  refused when it names a group by its internal name
  (`internalNameErrors`). `npm run groups:report` lists what a site still
  shows that does.

- Group meeting pages follow the front page: Save writes the draft,
  Publish page copies it over the published copy, visitors read only the
  published copy (`src/features/meetings/store.ts`). The preview lives at
  `/preview/<site>/meetings/<id>`.
- A group meeting page's "Send requests to" and an event's hosts (with
  its `alsoSendTo` assistants) are the page's list, and the list alone
  decides who is emailed its requests (`newLeadRecipients` with
  `sendTo`). The form names the chairs on that list
  (`PublicMeeting.requestsGoTo`), never an assistant and never the site's
  chair list. Only assistants who can use Guests & leads can be on it
  (`src/features/recipients/team.ts`). A page whose list has nobody still
  on the team is not published.
- A chair or co-chair who takes their role after a page was published is
  never added to it by itself: Group meeting pages and Events ask
  (`src/features/recipients/`), worked out as the screen is read, and
  only the chair's answer changes the published page. The groups the
  person leads decide which pages are asked about (`pageIsTheirs`).
- A person reaches the Guests & leads board through `createLead`
  (`src/features/leads/store.ts`) and nothing else, and the team is told
  with `notifyNewLead` (`notify.ts`). Do not insert into `leads` by hand.
- The home site (`sites.is_home`, one at most, named only through
  `setHomeSite`) is the chair site whose board takes requests that belong
  to no chair. Ask `findHomeSite`; never look for it by slug or name. A
  request on the platform's own site lands there as `came_through =
  'general'`, and a request on a free chair's page leaves a copy there as
  `'other_chair'` (`submitInterviewRequest`): the chair still gets their
  own, the copy is never emailed or posted about, and the form says who is
  given the request. This copy is the one place a site holds what was
  asked of another site: do not add a second. The board shows the three
  kinds on tabs of their own (`Card.cameThrough`), so a new list or count
  of people says which kind it means.
- Stages belong to the site and can be renamed: find the "not a fit" stage
  by `lead_stages.is_not_a_fit`, never by its name. New people start in
  `firstStage(...)`.
- A form anyone can send keeps its work in a plain server module
  (`requests.ts`) that takes the visitor's host and address, so it can be
  tested without a request; the server action only reads the headers. It
  takes the site from the host, never from a field, and uses
  `honeypotTripped` and `allowPublicForm` from `src/features/leads/protect.ts`.
- Dates and times on a site's pages and dashboard are shown in the site's
  time zone (`site.timeZone`) with `src/features/time/zones.ts`. A
  meeting's date and times are stored as typed, not as a moment.
- Where an interview request came from travels as `/interview?from=...`.
  `interviewSource` (`src/features/interview/rules.ts`) is the one place
  that reads it; a new source is added there and looked up on the server.
- "Meet the speaker" on a meeting page is fed by `loadMeetingSpeaker`
  (`src/features/meetings/speaker.ts`), which speaker pages fill in.
- Work on one event goes through an `EventDoor` (`src/features/events/door.ts`):
  the site's door for its own people, `eventDb` for a co-host from another
  group. Event pages and actions start with `requireEventAccess` /
  `assertEventAccess`. Never give a co-host the site's door, a site
  membership, or anything outside `src/features/events/` and `/co-host`.

- A Trusted Advisor is not one of a site's team: `makeSiteContext` leaves
  their membership out, so no dashboard address opens to them. Their own
  screen uses `requireAdvisorAccess` / `assertAdvisorAccess`
  (`src/server/auth/advisor-access.ts`) and their own database door,
  `advisorDb`. Do not give the advisor's screen the site's door.
- An advisor's contact details reach a visitor only through
  `toPublicAdvisor` / `publicContact` (`src/features/advisors/`). Never
  send a stored profile to a public page or a public action's answer.
- The Trusted Advisors page's settings are a draft until Publish
  (`advisor_pages`); the advisors and their two controls are live.

- An AI landing page's wording is the AI's draft as the chair reviewed
  it. The AI writes only `LandingCopy` (`src/features/landing-pages/rules.ts`),
  and what it sends back passes `checkAiCopy` before anything is saved;
  program facts, chairs, videos, the meeting card, the meeting's speaker
  and the buttons come from the site's own data, never from the AI.
  Calls go through `aiWriter` (`src/server/services/ai-writers.ts`) with
  the key from `aiKeyFor` (`keys.ts`): never return, show or log a key,
  or any part of it.
- What a landing page says about its meeting is read as the page is
  read. `loadPromoted` (`src/features/landing-pages/meeting.ts`) is the
  one place that works out which meeting a page promotes and which
  speaker it has: never keep a meeting's date, place, seats or speaker
  with a landing page, and never let the AI state them. With no speaker
  the page shows none.
- The meeting wording (`copy.meetingNote`) belongs to the meeting it was
  written for (`noteFor`). Show it only while `noteIsCurrent`, and tie
  it to a meeting only through `noteForAfterEdit`: wording the chair
  rewrote or chose to keep. Old wording is never shown beside a new
  meeting or a new speaker, and nothing rewrites it in the background.
- What the AI is told is facts from the site and from the chair
  (`prompt.ts`), never instructions. The questions asked before a draft
  and the chair's answers are kept with the page for the AI and are
  never printed on it.
- A landing page keeps only which chairs it shows, who comes first and
  how two are shown (`chairs`, read with `arrangeChairs`). Never copy a
  chair's name, photo, bio or link into a landing page: they are read
  from the profiles as the page is read. A photo or an "About" link that
  leads to a chair uses `ChairAboutLink`, fed by `chairLink` like the name.
- A landing page's articles are off until its chair switches them on. A
  feed address somebody typed is tried with `findFeed`
  (`src/features/front-page/articles.ts`) before any page keeps it, and
  what a feed says is printed as plain text.
- A site's sitemap lists only pages a visitor can open, on that site's
  own address (`src/features/front-page/sitemap.ts`). A page's
  description for search engines says only what the page shows
  (`structured-data.ts`), and its tag carries the request's nonce.
- The hosting service answers `/robots.txt` itself on its own address and
  tells every search engine to stay away. So the Worker asks the app for a
  robots file as `ROBOTS_ALIAS` (`/robots-file`), and the proxy reads that
  as `/robots.txt`: keep the name the same in `worker/src/index.ts` and
  `src/server/tenancy/host.ts`. A robots file lets a page be read even
  when it is not to be listed; the page says that for itself.
- What an address answers with must not differ at one path from address
  to address when the path ends like a picture or a file (`.png`, `.ico`,
  `.txt`): Cloudflare may keep one address's copy and hand it to another.
  Give each its own path.

- Page addresses (meeting pages, events, landing pages) follow
  `src/features/addresses/rules.ts`. A suggestion is the group's public
  name, or the meeting type, then the month and year, and never holds an
  internal Vistage group name or number (`publicPageName`); an address
  that does is refused (`internalNameProblem`). A page's `slugTyped` says
  the chair chose its address: only then, or once published, does it
  stop following. Publish keeps a moved page's old address in
  `previous_slugs`, and only the proxy answers it, with a 301
  (`moved.ts`). Never rename a page that visitors have seen on your own.

- A new server action starts with its guard, and a new page behind sign-in
  with its `require...` guard: `tests/unit/guards-scan.test.ts` reads them
  all. A form anyone can send is listed there and only hands over to its
  `requests.ts`.
- A new page goes into the inventory in `tests/e2e/every-page.spec.ts`,
  with its main states; that walk checks it on a phone and at WCAG 2.2 AA.
  Targets are at least 24 by 24 pixels (44 where drawn), and focus is
  always visible.
- Pages get their Content-Security-Policy from the proxy
  (`src/server/security-headers.ts`). No inline script; anything new loaded
  or framed from another site is added there, on purpose.
- A stored file is sent only through `fileResponse` (`src/server/files.ts`),
  and its type comes from its bytes (`sniffContentType`).
- The log is written only through `src/server/log.ts` (`logError`,
  `logWarning`, `logInfo`); lint refuses `console`. Error pages show plain
  words.
- A limit per address reads the address with `visitorAddress`
  (`src/features/leads/protect.ts`), which the proxy works out; never read
  `X-Forwarded-For` yourself.

- Add-ons and Chair outreach are the platform's own data. Their tables
  have no `site_id` and are granted to no role but the owner (never
  `app_site`, `app_event` or `app_advisor`). The super admin's side lives
  in `src/features/admin/outreach/`; a chair's Add-ons page reads only
  through `src/server/add-ons.ts`, which returns add-on cards and nothing
  about any chair. Every outreach function checks for the super admin
  itself, whatever the page or action already checked.
- A chair site is made by `createChairSite` (`src/server/chair-sites.ts`),
  from All chair sites or a chair's own join link: never insert into
  `sites` by hand.
- Outreach email goes through `sendEmail` with the `chairInvite` sender,
  one message per chair, each ending with its unsubscribe link and the
  `List-Unsubscribe` headers. The server skips unsubscribed chairs
  whatever the form says. The links in a message (`/outreach/...`, app
  host only) carry a random token kept only as a hash, for 60 days.
- An add-on with no price is listed only. One the super admin gave a
  price (`add_on_prices`) can be bought from the chair's Add-ons screen. A
  new add-on needs no screen change.

- Billing is the platform's own data (`plans`, `plan_add_ons`,
  `add_on_prices`, `site_subscriptions`, `site_add_on_choices`,
  `payment_events`): no `site_id` (a row names its chair site as
  `owner_site_id`), granted to no role but the owner. The super admin's
  side is `src/features/admin/billing/`, where every function checks for
  the super admin itself; everything else asks `src/server/billing.ts`.
- Stripe sits behind `payments()` (`src/server/services/payments.ts`) with
  a stand-in, like every outside service. No card number ever reaches the
  platform: a chair pays on Stripe's page (`startCheckout`) and changes
  their card or cancels on Stripe's page (`billingPage`). Only a chair,
  co-chair or assistant with Full access starts either, as themselves:
  never while the super admin is viewing as them.
- A price is never typed in. The super admin makes it in Stripe and pastes
  its id; `checkedPrice` asks Stripe what it is before a plan or an add-on
  keeps it. To charge a different amount, add a new price.
- What Stripe says is believed only when Stripe signed it
  (`signedByStripe`, on the request exactly as it arrived), and then only
  for the id it names: `handleStripeEvent` asks Stripe for the
  subscription as it is now, and acts on each event once
  (`payment_events`). `site_subscriptions` is a copy of Stripe, written
  only by `syncSubscription`.
- What a chair site has is worked out as it is read (`holdingsOf`,
  `src/features/billing/rules.ts`): the super admin's own word on an
  add-on first (`site_add_on_choices`), then what is paid for, then what
  the plan includes. Ask `holdingsFor` or `siteHasAddOn`; never store the
  answer.
- A payment changes a level only through `settleLevel`: a live plan that
  gives a full account makes a Free account Paid, and when none is left
  the account goes back to Free only if a payment made it Paid
  (`sites.account_level_by`). A level the super admin set by hand, and
  every Complimentary account, is never taken away by a payment. Moving
  down deletes nothing, as ever.
- An add-on a chair site has is always listed on its Add-ons screen, even
  one hidden from other chairs (`addOnsForSite` with `has`).

- Dashboards and their addresses are the platform's own data
  (`dashboards`, `dashboard_addresses`): no `site_id`, granted to no role
  but the owner. The super admin's side is `src/features/admin/dashboards/`,
  where every function checks for the super admin itself. Everything else
  asks `src/server/dashboards.ts`. A dashboard with no `role` is held for
  later and cannot be switched on.
- A connected address has one owner, a site or a dashboard.
  `hostname_claims` holds the database to it and is written by its triggers
  only: never insert into it. A new kind of address gets the same trigger
  on its table.
- A dashboard's landing page is a draft until Publish, like the front
  page: `landing_draft` and `landing_published` on its own row, read only
  through `readLandingSettings` (`src/features/dashboard-landing/settings.ts`).
  Visitors get it from `publishedLanding`, the preview from `draftLanding`
  (`src/server/dashboard-landing.ts`). The database refuses to switch on a
  dashboard that has never been published.
- Whether a dashboard is listed by search engines is asked through
  `dashboardListing` (`src/server/dashboard-landing.ts`): the switch, the
  dashboard being on, and its main address being connected, all three. Its
  canonical address, page list and robots file name the main address only.
  A robots file never forbids reading an unlisted page: the page itself
  says not to list it.
- The platform is Chair Dashboard: the product a chair signs in to. Its
  name, team, company, logos and icons are said in one place,
  `src/features/platform/identity.ts` (`PLATFORM`), and every screen of
  the platform's own reads them from there: sign-in, the dashboards' page
  titles, the join and outreach pages, error pages, the platform's emails
  and its Terms and Privacy. Never type the name. CEO Advisory Group is
  what a visitor sees (the general site and the chairs' sites): those
  names come from `sites.name`. `tests/unit/platform-identity.test.ts`
  reads the platform's own files and refuses the other name in them.
- The platform's own screens, and the starting wording of its emails, do
  not name Vistage: a chair meets them before they have a site. A chair's
  public pages keep naming Vistage as they do, and so does a screen that
  speaks for one chair's group (a Trusted Advisor sign-in link that names
  the site). A field that holds a chair's Vistage link or group number
  keeps its name.
- The platform's Terms and Privacy answer at two addresses: the
  dashboard's own (`/dashboard-pages/chair/terms`, reached as
  chair-dashboard.com/terms) and the one sign-in lives at. `legalMetadata`
  (`src/server/platform-pages.ts`) names the dashboard's as the real one
  once its landing page is listed. `platformContact` says where to write.
- The standard legal text is given to each new site as its own, so most
  sites hold a copy. When it changes, add the mark of the text it
  replaces to `EARLIER_STANDARD_LEGAL` (`legal-defaults.ts`), with a copy
  in `tests/unit/fixtures/`, or those sites keep the old text. A chair's
  own words are never replaced. The wording is the owner's to approve.
- The app lives at the first address in `APP_HOSTS`. An address after
  it is one it used to live at, and `earlierAppHostUrl`
  (`src/server/tenancy/host.ts`) sends a page asked for there to the
  first, for good, in production only. `/api/`, `/files/` and `/__clerk/`
  stay. Never build a link to the app from anything but `appOrigin()`.
- `PLATFORM_ROOT_DOMAIN` is the family of addresses chairs' sites live
  under, and does not move with the platform's name. The platform's email
  comes from `PLATFORM_EMAIL_DOMAIN` (`platformSenders`), and a platform
  message that names nobody to answer is answered to
  `platformContactEmail()`.
- Platform email with no sender named carries the platform's name
  (`sendEmail`). An example address a page prints (the landing page's
  dashboard address and starter address) is read from the settings
  (`LandingView.addresses`), never typed.
- The landing page never names Vistage. A product's name, words and link in
  the suite are read from Add-ons as the page is read: never keep a copy
  with the page. A dashboard held for later has no landing page, and none
  ever starts as a copy of another's.
- A dashboard's invitation form asks what is saved at once: it has no
  draft. A visitor gets it as `PublicQuestion`s through `loadPublicForm`
  (`src/server/dashboard-invitations.ts`); the super admin's changes go
  through `changeInvitation`. Group types are read from `programs` with the
  super admin's changes laid over them (`groupTypes`): never copy the
  meeting types into a list of their own, and never send a visitor a
  program's own name. A request keeps each question as it was worded
  (`RequestAnswer`); what the platform reads an answer for is its
  `purpose`, never its wording. A request is not a lead: it reaches no
  site's board.
- Where a request stands is worked out as the list is read (`requestStage`,
  `src/features/dashboard-landing/request-rules.ts`): never store a stage.
  The invitation goes through `inviteWhoAsked`
  (`src/features/admin/outreach/store.ts`), which is the one message that
  may reach an unsubscribed person, once, because they asked after they
  unsubscribed. A new request is announced by `announceRequest`
  (`src/server/dashboard-notices.ts`): the email, then the dashboard's own
  Slack channel (`dashboard_slack`, a key like any other). A Slack post
  never holds a phone number, an email address or an answer.
- `/dashboard-pages/<key>` is internal, like `/sites/<host>`: only the
  proxy leads there, from a dashboard's main address.
- Which address is a dashboard's is asked through `findDashboardByHost`,
  and a spare address is sent on only by the proxy (`spareAddressTarget`).
  Call `forgetDashboardCache` after any change to a dashboard or its
  addresses.
- A chair's addresses are `site_addresses`: the starter address (position
  0, made by the database with the site) and up to three domains. Each
  `site_domains` row names the address it is a form of. `is_primary` still
  decides the site's main address, and `src/server/domains.ts` keeps
  `site_addresses.is_main` in step. Domains change only through that file.
- A second and third domain, the main one, and what an address shows are
  changed only through `src/server/more-domains.ts`, which asks the two
  switches (`more_domains`, `domain_pages`) itself. The main address always
  shows the whole site: the database holds to it. A switch that goes off
  leaves the domains answering, with the whole site.
- A name under the root domain (`site_addresses.label`, places 4 to 9) is
  an address like the starter one, with nothing to connect. `findSiteByHost`
  knows it and `nameAddress` writes it. It belongs to the first site that
  takes it, is never equal to a site's slug or another name (database
  triggers), and changes hands only through `moveSiteName`, which checks
  for the super admin itself. Names are added, removed and made the main
  address only through `src/server/more-domains.ts`, behind `site_names`.
  A name the chair made the main address stays the main one: nothing that
  settles domains takes it away.
- Which address shows a chair's own page is asked through `ownPageAt` and
  `ownPageOf` (`src/server/tenancy/own-pages.ts`). Only the paths listed
  there stay on such an address; the proxy sends the rest to the main one
  with a 307. A new page that must stay is added to that list.
- A free account's one page is on the main domain, at
  `/of/<state>/<city>/<group type>/<name>` (`src/features/free-pages/rules.ts`).
  Its address is kept in `free_page_addresses` and written only by
  `settleFreeAddress` (`src/server/free-pages.ts`), which every save of a
  chair's name or groups, and every change of level, calls. An earlier
  address is never deleted or given to another site: it leads on to the
  current one. Ask `findFreePage` which page an address is, `freePathOf`
  for a site's address, and `dashboardAddress` for what a chair's screen
  names at its top.
- Only the platform's own site answers under `/of/`. The page there is the
  chair page (`PublicChairPageScreen` with `links`), and everything on it
  leads to its own form or to the main site. Its form is the interview
  form: `submitInterviewRequest` takes the page the form was sent from as
  the proxy saw it (`PATH_HEADER`), never from a field, and the request is
  that chair's. A free account's own addresses lead to its page through
  the proxy (`freeTargetFor`); call `forgetFreePages` after a change.
- Nothing on the main site's own pages names or links to a free chair's
  page. Its page list for search engines does.
- `leads.arrived_on` is the address a person sent a public form from. A new
  public form passes it to `createLead`.

- The main domain belongs to the platform's own site (`sites.kind = 'main'`,
  one at most), not to a chair. Its pages name no chair: no name, bio,
  phone number, booking link, LinkedIn or chair page. Ask `view.main`, and
  on the server `isMainSite(site)`; never look for it by slug or name. It
  is made once by `ensureMainSite`, and is left out of everything that
  lists chair sites.
- The main domain stays with the platform's own site. The owner's chair
  site does not take it over: that plan was dropped (`docs/go-live.md`).
  The main site is still found with `isMainSite`, never by its address.
- The main site's own pages (its front page, its form, Contact Us and
  the legal pages) name no chair. Chairs appear under `/of/` only: a free
  chair's own page, and the area pages the super admin makes. Do not add
  any automatic matching of a person to a chair, or a page that lists
  chairs by itself: the owner has said no to each.
- Area pages (`area_pages`, `area_page_chairs`) are the platform's own
  data: no `site_id`, granted to no role but the owner. The super admin's
  side is `src/features/admin/areas/`, where every function checks for
  the super admin itself; everything else asks `src/server/area-pages.ts`.
  A chair is on a page only because the super admin put them there, in
  the order they chose: never add, suggest onto, or reorder a page in
  code. `chairsWithPlaces` is the one place that says who can be shown
  and where their own page is. The front page's links to area pages are
  the main site's alone (`view.areas`, behind `area_links`).
- A person who asks on the main site has no chair. The form there asks
  their city and state (`mainInterviewSchema`; a chair's form does not),
  they land on the main site's board, and the super admin is told. The
  super admin follows them up by hand, often outside the platform. The
  website sends nobody to a chair.
- Only the super admin moves a person from one site's board to another,
  through `sendToChair` (`src/features/admin/main-site/`), which checks
  for the super admin itself and puts the person on the chair's board
  with `createLead` and `notifyNewLead`. It is switched off
  (`send_to_chair`, one of `MAIN_SITE_SWITCHES`): leave it off, and give
  it no control in the dashboard, until the owner asks for it.

- "View as" is the super admin using the platform as another person. It
  lives in the sign-in layer (`src/server/auth/impersonation.ts`):
  `getViewer` answers with the person being viewed as, with
  `impersonatedBy` saying who is really there, so every guard checks that
  person's access. Never give a page or an action the super admin's
  access while it lasts: ask `getViewer` and the guards, as always. Only
  the bar and the action that ends it ask who is really signed in
  (`getSignedInViewer`, `assertSuperAdminSelf`), and
  `tests/unit/guards-scan.test.ts` refuses any other caller.
- It starts and stops through `startViewingAs` and `stopViewingAs`
  (`src/features/admin/people/store.ts`), which check for the super admin
  themselves. Nobody is viewed as a super admin. The token is kept only as
  a hash, in a cookie scripts cannot read: never return, show or log it.
  `impersonations` is the platform's own table: no `site_id`, granted to
  no role but the owner.
- `recordAudit` adds the super admin's id (`impersonator_user_id`) by
  itself. Record what a person does with `recordAudit` and the viewer's
  own id; never insert into `audit_log` by hand.
- What only the person can agree to stays theirs. While the super admin
  is viewing as them, `assertSignedIn` refuses and `claimInvitations`
  leaves their invitations waiting: a new action of that kind starts
  with `assertSignedIn`. A control that
  opens the sign-in service's own account window (email, password) is
  left out while `viewer.impersonatedBy` is set: it would open the super
  admin's own account.

- Get started (`src/features/onboarding/`) keeps nothing twice. A step
  saves through the store function its own screen uses (`saveProfile`,
  `saveMeeting`, `changeFrontPage`, `saveChairPage`, and
  `saveChairGroups`, which is the groups half of the Chair page screen's
  Save); `chair_onboarding` holds only a chair's progress and the answers
  no other table has a place for. A new question goes on the screen that
  owns its answer first, and the step then saves through that screen's
  function.
- It is a chair's or co-chair's own (`onboardingAccess`): never the main
  site's, an assistant's, or the super admin's on a site they do not
  chair. It starts from the mark `createInvitation` puts on a chair's
  invitation; a chair with no row is never sent there. Only `landingPath`
  sends anyone to it: do not redirect from a layout or from the proxy.
- Publishing from Get started is the ordinary Publish: `finishOnboarding`
  calls `publish` and `publishMeeting` only for what the last step listed
  and sent back with the button, and is still there to publish
  (`loadPublishPlan`): meeting pages Get started itself made, and the
  front page only while the design and footer chosen there are all that
  is waiting. It never moves or republishes a page visitors already see.
- Its first three steps follow the set-up a Vistage Chair answers in
  Insta Newsletter, and three of their choices (how often, which week,
  which day) are stored with the very same values. `newsletter.ts` in
  that folder is the one place that says this platform's data in that
  questionnaire's keys, and translates what differs (the group types),
  held to a pinned copy of the questionnaire in
  `tests/unit/newsletter.test.ts`. Change a shared choice in both
  products, or not at all.

- Designs live in one registry, `src/features/designs/registry.ts`
  (`PAGE_DESIGNS`): each has a name, a note, light or dark, its colours
  and two snapshots. The front page, a chair page and each landing page
  choose from it; a chair page (`chair_pages.design`) and a landing page
  (`LandingDoc.design`, so it waits for Publish) start on "Same as my
  front page" (`SAME_AS_FRONT_PAGE`) and are drawn with `pageDesign`. A
  stored key the registry no longer has follows the front page. Every
  place a design is chosen uses `DesignPicker`, with its snapshot. Keep
  it modular: a new design is one entry in `PAGE_DESIGNS`, its two
  snapshots in `public/designs/` (400 by 450, a front page and a chair
  page of a sample site with a made-up chair, never a real one), and,
  only where colours are not enough, rules under `data-design="<key>"`
  in `chair-page.css` and `landing-page.css`. No table or screen change.
  The front page offers only designs with a template of its own
  (`TEMPLATES`). Meeting pages, events, Trusted Advisors and speaker
  pages still follow the front page; giving them their own choice takes
  the same steps.
- A dashboard screen is built from the shared parts in
  `src/ui/dashboard.css`. A field is a `label.lbl` above an `input.field`
  (or `textarea.field`, `select.field`): never put `field` on a wrapper
  or leave a box bare, which draws a box 21 pixels tall and fails the
  walk.
- "Your landing pages" is the chair's one list of every landing page
  they have made (`src/features/landing-pages/LandingList.tsx`): above
  the form, at the screen's full width. Its place, Find a page, Show,
  Arrange by, the headings and Copy link are the owner's additions; the
  drawn heading, sentence and six columns stay as drawn. How the list is
  counted, found, shown and arranged lives in `list.ts`, which has no
  server imports: a new way to arrange goes there, with its label.
  Something new to say about a page goes into `LandingListItem` and a row
  of this list, never into a second list. Where the six columns have no
  room the table is drawn as one card a page (a container query in
  `landing-list.css`): keep the roles spelled out on its rows and cells,
  so it is still read as a table.
- Hero wording and custom sections on Front page are the owner's
  additions and are not in the drawings. The drawn wording on that screen
  stays as drawn; what is added gets its own line. On a public page, a
  link drawn as a button sets its own colour with a selector stronger
  than the template's link rule (`.cl a`, `.mo a`), as `.cs a.cs-cta`
  does. The walk reads one custom section of each kind in all three
  templates (`tests/e2e/every-page-world.ts`).
- Member videos are dealt, never listed: wherever a page shows a row of
  member videos, the videos come from `dealVideos`
  (`src/features/front-page/videos.ts`), three or six a visit, picked at
  random when there are more. A landing page's come through
  `landingVideos` (`src/features/landing-pages/rules.ts`): the videos the
  chair ticked for that page, or the front page's Testimonials videos
  when none is ticked. Do the picking on the server as the page is
  built, and pass a fixed `random` in a test. Videos live in one place,
  the front page's Videos list; a landing page keeps only their ids.
  The "Landing pages" place is offered, and accepted by the server, only
  where AI landing pages is switched on. The walk reads two rows of
  videos in all three templates and on a landing page.

- A meeting type's guest form starts from `programs.guest_form`, which
  the super admin sets (`readGuestForm`); a chair still ticks fields per
  page, and a page already made keeps its own. A field added to the form
  goes into `ASK_FIELDS` with its label in `askLabels`, and a page saved
  before it existed reads it as off (`DRAWN_ASK`).
- Profession on a guest form offers the site's Trusted Advisors
  professions (`siteProfessions`: published for visitors, the draft on the
  chair's screens). Industries come from the one platform list, read only
  through `src/server/industries.ts` and changed only by the super admin;
  never keep a second list of industries. What a person chose is kept as
  the words they chose.
- Slack is a second way to tell the team about somebody new, never the
  first: `notifyNewLead` emails, then calls `postNewLeadToSlack`
  (`src/features/slack/store.ts`), which never throws. A post carries
  only what `slackArrivalMessage` (`rules.ts`) puts in it: name, company,
  the page they came from, the group and the card's link. Never a phone
  number, an email address or a message. Text from a visitor goes
  through `slackEscape`.
- The Slack webhook address is a key: it lives in `site_integrations`
  (key `slack`), is tested by posting before it is kept, and only Slack's
  own address (`slackWebhookAddress`) is ever posted to. With
  `integration:slack` off, no Slack shows anywhere in the site's dashboard.

### Decisions made by the owner

| Topic | Decision |
| --- | --- |
| Starter address | A subdomain per chair site: `<slug>.<root domain>`. Reserved names in `src/server/tenancy/slugs.ts`. A Paid or Complimentary account's site answers there. A Free account's name is kept for it and leads to its one page on the main domain |
| Main domain | Shows a generic CEO Advisory Group site, and stays there: it does not move to the owner's chair site. Its own pages name no chair. It is also the base address for every chair: a free chair's one page lives under it at `/of/...`, and a full account takes names in front of it. Chairs are listed only on the area pages the owner makes |
| Requests on the main site | The form asks the person's city and state (a list of US states). Once the super admin has named a home site, they land on that site's Guests & leads board, on its General site tab, and its team is emailed; until then, on the main site's own board, with the super admin emailed. The owner gets in touch personally and introduces the person to a chair in their area, or submits them on Vistage's own site. Nothing is matched automatically by the website |
| The home site's board | The owner's own chair site is the master dashboard: what people ask on the general site, where no chair is named, lands on its Guests & leads board, and so does a copy of each request sent from a free chair's page. Each kind has a tab of its own (Our group, General site, Other chairs' pages), so the owner's own area is never confused with the rest. The super admin names the home site; none is named until then. The build's own until the owner says otherwise: copies are a list to read and nobody is emailed about them; the form on a free chair's page says the request also goes to CEO Advisory Group; people already on the main site's board stay there. Asked for by the owner; not in the drawings |
| Area pages | Pages on the main site that list the chairs in one place, such as `/of/ga/alpharetta`, with a narrower one per group type. Only the super admin makes one, chooses which chairs are on it and their order, and publishes it: nothing is added by itself, and the website still matches nobody to a chair. This replaces "no list of chairs anywhere": lists exist where the owner makes them. The main site's front page can link to them, with a switch that starts off. The build's own until the owner says otherwise: a chair needs a page of their own to be shown; a chair who leaves drops off by themselves; a page with nobody on it is not shown. Asked for by the owner; not in the drawings |
| Send to a chair | Liked, but not ready: built, switched off by default, and not shown in the super admin's dashboard. Not every lead goes to a chair on the platform |
| The owner's chair site | `clarence-williams.<root domain>` today, chaired by Clarence Williams and Laird Carmichael. Meant to become `alpharetta.<root domain>` for the group, with `clarence-williams.` and `laird-carmichael.` each showing that chair's own page (`docs/go-live.md`, part 5). It is the home site: the master dashboard for requests that belong to no chair. The owner is a Vistage chair there: his public email and the reply address are his Vistage address |
| Many domains on one app | Cloudflare for SaaS plus the Worker in `worker/`. Sign-in and dashboards live on the app host only; chair domains are public only |
| The platform's name | Chair Dashboard is the platform: where a chair signs in, the name on the platform's emails and on its Terms and Privacy, and what a chair pays for. CEO Advisory Group stays the name of the general site on the main domain and the family of addresses chairs' public pages live under: nothing a visitor sees was renamed. The platform's own screens and starting emails do not name Vistage; chairs' public sites still do. Sign-in is to live at `app.chair-dashboard.com` (`docs/go-live.md`, part 8). Asked for by the owner before setting up Stripe. The build's own until the owner says otherwise: the company line reads "an Agility Engineers, LLC Platform"; the landing page says "Free to start, no credit card" where the drawing said "No pricing page"; the payments wording in the Terms and the Stripe lines in the Privacy Policy are a draft for the owner to approve; a question about the platform goes to `PLATFORM_CONTACT_EMAIL` when set, and to the general site's Contact Us page until then |
| Dashboards | Asked for as the platform under names of its own, each with its own addresses. Chair Dashboard is the only one made; others are added with "Add a dashboard" when wanted. Each tab of the Dashboards screen is built with the step it controls. No live address changes hands until the go-live step (`docs/go-live.md`), on the owner's go-ahead |
| A dashboard's landing page | The suite's descriptions are the ones on Add-ons, so they are written once. Smart Scheduler is on Add-ons and starts hidden from chairs. The page starts with the drawn wording. The "Trusted Advisors" card keeps its name. One picture switch per dark section. Terms and Privacy are the platform's own pages. The build's own until the owner says otherwise: the addresses the page names are ones a chair can really have (`your-domain.com` and `your-name.<root domain>`, not the drawn `app.your-domain.com`, which the platform does not give); the on switch sits under Name and addresses and needs a published page; the request form's questions are live on Save |
| Requests for an invitation | Answered by hand, one at a time: nothing is sent until the super admin presses Send invitation. The build's own until the owner says otherwise: the invitation's wording thanks them for asking and does not name Vistage; an unsubscribed person who asks gets that one email; the Slack channel is the dashboard's own, connected by pasting a webhook address on the Requests tab |
| Account levels | Free, Paid and Complimentary, chosen by the super admin for each chair site. Free is one page with its request form and a short dashboard: Get started, Profile & integrations, Chair page, Guests & leads, Add-ons and "Ask about upgrading". Paid and Complimentary have everything switched on, an address of their own and their own domains. A chair who joins by themselves starts Free; chairs already on the platform are Complimentary. A Free chair becomes Paid by enrolling in a plan (the row below), or by the super admin's hand. Asked for by the owner; not in the drawings |
| Plans and payment | Stripe checkout inside Chair Dashboard, chosen by the owner over paying on Authority Desk's own checkout. The dashboard and its add-ons belong with Authority Desk, and pricing is kept simple: the plans are Authority Desk's packages at the same prices (Growth Track and Authority Track when this was built). Both plans give a full account. Neither includes add-ons by itself: the super admin ticks which add-ons each plan includes (the larger one: Call Flow Tracker, Insta Newsletter and Smart Scheduler), and Premium Leads and later add-ons are paid for separately. For any one chair the super admin can include an add-on at no cost or hold one back, and can tie a chair who paid another way to their Stripe subscription or customer so the account follows it. The build's own until the owner says otherwise: prices are made in Stripe and added here by their id; a cancelled plan runs to the end of the time paid for, then the account is Free with everything kept; a failed payment takes nothing away while Stripe is still trying; a chair who pays is never left on Free; the super admin is emailed when a chair enrols; "has an add-on" is recorded and shown, and does not yet switch anything on inside the add-on's own product. Asked for by the owner; not in the drawings |
| A free chair's page | On the main domain, at `/of/<state>/<city>/<group type>/<name>`: the state first, as area pages are usually written, and the name last, so nobody owns an area by themselves. The page is the chair's own page with its own request form, and requests land on that chair's board. The build's own until the owner says otherwise: the address follows the chair's name and the first group they lead that has a city and state; group types are named as on the Chair Dashboard form, never by Vistage's names; an address already shared leads on to the new one for good; the same name in the same place gets a number |
| Domains per chair | Up to three, behind two switches that start off (More than one domain, Different pages per domain). There is no drawing. The build's own until the owner says otherwise: the main domain always shows the whole site; a chair's page has one address, so other pages on that domain lead to the main one and the CEO interview form stays; a switch that goes off keeps the domains answering with the whole site |
| Names under the main domain | A paid or complimentary chair can have names in front of the main domain: up to three for a group or a city (such as `alpharetta.`), and one for each chair's own page (such as `laird-carmichael.`). A name belongs to the first site that takes it, and only the super admin moves it. A person's name is offered first; if another site holds it, the name with their city. Behind the switch "Group and chair addresses", which starts off. The owner's own site is meant to be `alpharetta.` for the group, with each chair's name for their own page. Asked for by the owner; not in the drawings |
| Database and files | PostgreSQL; any S3-compatible store (AWS S3 or Cloudflare R2). A file may also be kept as a link, such as a Google Drive link |
| Call Flow Tracker | Switch plus the Not available and Coming soon states only. No connection yet |
| After sign-in | Get started while a chair's first set-up is open: until they finish it or choose Finish later. Otherwise as before: Front page once the chair's profile has a first and last name; before that, Profile & integrations |
| Get started | A chair or co-chair who accepts an invitation goes through a guided first set-up of about fifteen minutes: About you, Your groups, When and where you meet, Your website, Review and publish. Asked for as "an onboarding process". There is no drawing. The limits are the build's own until the owner says otherwise: only the chair's name is needed to finish; each step can be skipped; nothing reaches visitors until Publish and finish, apart from what is live on Save on its own screen too (profile, groups, chair page, time zone); the front page is published from there only while the design and footer chosen there are all that is waiting; an assistant has none; chairs who were already here are not sent to it; it has a switch of its own on All chair sites, on for a new site |
| Insta Newsletter | The two products ask a chair the same set-up questions in the same order and are meant to share one set of answers, so nobody types them twice. Built here: the questions, and the translation of the answers into the newsletter's own keys. Not built: passing the answers between the products, which needs an addition to Insta Newsletter. Make no change in the Insta Newsletter repository until asked |
| Assistants | The chair chooses, per assistant, which screens the assistant can use. Group meeting pages and Guests & leads are on by default. Any screen can be granted, including Profile & integrations and Team & access. Keys stay hidden from assistants, apart from one with Full access. Only a chair, co-chair, the super admin or an assistant with Full access can change what an assistant may use |
| Co-chair profiles | Each chair and co-chair has their own profile; domain, email and integrations are shared by the site |
| Groups | Each group is a record of the site: type, Vistage name or number (private), the name visitors see, city and state, the chairs who lead it, and Trusted Advisor verification. A new group is led by every chair; a chair unticks anyone who does not lead it. A chair or co-chair who joins later leads every group. While Co-chairs is off, only a chair can lead a group. Groups are edited in "Groups you chair" on the Chair page screen; the Trusted Advisors screen edits its group's public name. With three or more chairs, a page names them all and shows the first two photos. Existing sites were moved over with one group per type in use, every chair ticked, and no public name. Assistants still get every request they are ticked for, whatever the group |
| Removing a chair | Only the super admin can remove a chair or co-chair. Chairs can remove assistants and Trusted Advisors |
| Full access for assistants | An assistant who works on every chair's behalf gets Full access instead of being made a co-chair: everything a chair does on the site, keys included (only the last four characters are ever shown), with no public presence and no group. Only the super admin gives it or takes it away, on Team & access or People. People also lets the super admin turn a co-chair back into an assistant, which takes them off every group. Asked for after an assistant was made a co-chair in production to get full access and could not be turned back |
| Not a fit | People leave the board after the set number of days and stay in the records (hidden, not deleted) |
| Speaker codes | Five wrong tries lock the link for 15 minutes. A code stops working 30 days after the speaker's last attached meeting or event, or when the chair changes it. Codes are stored hashed |
| Vistage name and logo | The owner has permission. The Vistage brand switch on Trusted Advisor pages starts on. The disclaimer is the chair's own editable text, starting from the design's example |
| Ask about this | Emails the super admin with the chair's name, site and add-on, and is logged |
| Book a CEO Interview | A short form framed as an information exchange, whose goal is a 15-minute call to decide whether a full CEO interview makes sense. It creates a lead, then hands off to the chair's booking link |
| Event co-hosts | A chair from another group gets access to that one event only |
| Footer and legal pages | Per site and editable: business name, address, Contact Us, Terms of Service, Privacy Policy |
| Program PDFs | The super admin uploads the default per program; a chair can replace one for their own site |
| New-person email | Sent from the platform's no-reply address to everyone ticked under "Email when someone new arrives". A group meeting page's own "Send requests to" decides which chairs get that page's requests |
| Who gets a page's requests | The page's own list, chairs and assistants alike; the public form names the chairs on it and never an assistant. Asked for after a co-chair who joined late was named on a form that did not send them its requests. A chair or co-chair who joins after a page was published is offered to the chair with one click on Group meeting pages and Events, not added silently, because what visitors see changes only on Publish. Until the groups a chair leads are assigned, every upcoming page is theirs |
| Meeting pages over time | A draft is "not found" for visitors. A page whose date has passed stays up without its form |
| Your landing pages | The list of a chair's landing pages has a place of its own: the top of Landing pages, at the screen's full width, above the form (the drawing has it under the form, where its table was cut off). Asked for by the owner once chairs had several pages, "organized in a logical and intuitive way". The rest is the build's own until the owner says otherwise: the pages start under their group type; Arrange by also offers industry, local area, newest first, most visits and most interview clicks; Show offers every page, published, drafts and changes not published; Find a page takes any word; Copy link is on published pages only; "New landing page" leads down to the form. The list is for the chair: nothing on a public site lists landing pages |
| Keep me signed in | Left off the sign-in screen: Clerk sets one session length for everyone |
| Hero wording and custom sections | Kept. They are the owner's additions to Front page and are not in the drawings. Hero wording has Small heading, Headline and Opening paragraph. A custom section is one of four kinds: Text and image, Call to action, Highlights, Questions and answers. Their labels follow the plain-wording rule like the rest of the product: no "eyebrow", "CTA", "stats" or "FAQ" |
| Landing pages and the meeting | A landing page considers the meeting it promotes. When that meeting has a speaker, the page shows the latest from the speaker's page; with no speaker it shows none and says nothing about one. A chair can change any of the page's wording after it is generated. The Next meeting section, the meeting wording and "Ask me a few questions first" are the owner's additions and are not in the drawings |
| Page designs | Classic, Modern and Midnight are offered for the front page, the chair page and each landing page, each choice with a small snapshot of what it looks like, in Get started too. A page starts on "Same as my front page". Classic on the chair page and landing pages is a new look in the original site's style (photo bands, shadow dividers, framed pictures, gold buttons with dark words), approved from a mockup. Asked for by the owner to be as versatile as the chair wants and modular, so designs can be added or improved over time: one registry, one entry per design. Not built yet: a super admin screen to switch designs on or off; adding a design is still a change in the code. Not in the drawings |
| Chair page About section | The chair's story under "About <first name>", and how they run their group once, under its own heading, so the monthly meetings and one-to-ones are not said twice. Lines are about 70 characters long. The space under Experience can hold a picture, cropped to fill it, or the chair's video, shown whole and once. Asked for by the owner after a chair's page repeated itself; not in the drawings. Stories that already say how the group runs are found by `npm run chair-pages:report`, which suggests a shorter story and changes nothing |
| Chair page photo | Smaller and tighter than drawn: a square photo 280 pixels wide close beside the name, with less space above and below. A chair can choose a round photo instead, about half the square's size and larger than the round photos on the front page and landing pages; on a phone it sits above the name. Pages start square. Asked for by the owner and approved from mockups; not in the drawings |
| Chairs on a landing page | Each chair shows in a round photo that leads to their own page. Two co-chairs show together, their photos overlapping, or side by side: the chair chooses, per page, along with which chairs show and who comes first ("Switch positions"). Asked for by the owner and approved from example pictures; not in the drawings. One chair keeps the card as drawn |
| Articles on a landing page | An articles section at the bottom, off by default. The chair switches it on per page and chooses the front page's feed or another RSS feed address |
| Whose AI key | Still the chair's own key, per site. A platform key was suggested and has not been decided |
| Landing pages in search | Each site has a sitemap and a robots file, and landing pages describe themselves to search engines. Nothing on a site links to its landing pages yet: that has not been decided |
| Member videos | A chair chooses, per page, which videos the page may show and whether it shows three or six: one row of three, or two rows of three, never four or five. Each visit shows a different set, picked at random. On a landing page the chair ticks the videos on its review screen; on the front page the set is the Testimonials videos. Six needs six: with fewer, one row shows. A landing page with nothing ticked uses the front page's Testimonials videos. A video can be shown in "Landing pages" only, which keeps it off the front page. Not in the drawings: the owner's addition |
| View as | The super admin can use the platform as any other person (asked for as "impersonate"): People in the sidebar, then View as. Full use, not look-only. Built in the app, with nothing done in Clerk. The limits are the build's own until the owner says otherwise: it ends after an hour, on Stop or on sign-out; nobody is viewed as a super admin; the person is not told; their waiting invitations and their sign-in email and password are left to them |
| Guest forms by meeting type | Each meeting type has its own default guest form fields, kept by the super admin; the chair still switches fields per page. Trusted Advisor pages ask for firm, title or role, profession (the site's Trusted Advisor list, plus Other), industries served (the shared list, plus Other), ideal client and who referred them; employees and revenue start off and the chair can turn them on. Every other type keeps the drawn fields. Asked for by the owner; not in the drawings |
| Industry list | One list for meeting forms, landing pages and Trusted Advisor profiles, editable by the super admin |
| System email | Done in two stages, each on a branch of its own. Stage 1, built: the platform's own communication with a chair, co-chair, assistant, Trusted Advisor, speaker and visitor, and what the super admin needs to give out invitations. Stage 2, not built: chairs sending their own outreach, which usually means attaching their own domain. The owner's SendGrid addresses are `invitation@`, `noreply@` and `support@chair-dashboard.com`: invitations, notices, and where replies go. Email to a visitor, a speaker or an advisor is signed by the chair and carries the site's name; email about an account carries Chair Dashboard's. The build's own until the owner says otherwise: the wording of each new message; a speaker's link is emailed only when the chair presses "Email the link", and the code never is; a visitor's confirmation says the meeting's date and not its place; somebody who marks outreach as spam is unsubscribed; Chair outreach shares `invitation@` until `EMAIL_CHAIR_INVITE_FROM` names another address. Asked for by the owner; not in the drawings |
| Slack alerts | A second, optional alert channel beside email, switched on per chair site by the super admin ("Connect Slack", off by default). One channel per site, chosen on Slack's own screen (the platform's Slack app, OAuth) or by pasting an incoming webhook address. "Also post to Slack" on Guests & leads ticks the kinds posted: guest requests, CEO interview requests, event sign-ups, introduction requests. The build's own until the owner says otherwise: all four start ticked; a post follows the email, so an introduction sent to the advisor alone is not posted; the boxes belong to whoever works the board |
| Clerk | Make no changes in the owner's Clerk account until asked. Build against the existing sign-in layer; tests use `AUTH_PROVIDER=test`. Chair Dashboard has a Clerk application of its own on `chair-dashboard.com`, made beside the first one (on `ceo-advisory-group.com`), which is left as it is until the owner removes it. The owner chose this over changing the first one's domain: nothing live is touched until the keys are swapped, and swapping them back undoes it. The app uses one application at a time, whichever its two keys name. People are matched by email address (`provision`), so nobody's record moves |

### How work is organised

- One branch per step of the build order, named `claude/step-<n>-<topic>`,
  each starting from the step before it.
- A step is done when `npm run check` and `npm run test:e2e` pass, its screens
  are compared with their design files, and the work is committed and pushed.
- Each step adds its own tables in a new migration (`npm run db:generate`),
  its own folder under `src/features/`, and its own tests.
