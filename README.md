# CEO Advisory Group platform

One web platform that runs many Vistage chair websites. Each chair gets their
own site, on their own domain if they want one, managed from one dashboard.

The design in [`design/`](design/) is the source of truth for every screen.
The build brief holds the rules the screens cannot show.

## Where the build stands

| Step | What | State |
| --- | --- | --- |
| 0 | Prove the plumbing: Worker, site lookup by address, upload limit | Built and tested here. The live proof needs the app published on Replit |
| 1 | Foundations: database, sign-in, roles, feature switches, uploads, email, dashboard shell | Done |
| 2 | Super admin: All chair sites | Done |
| 3 | Profile & integrations, Team & access, domain and email | Done. Own domains need the Cloudflare for SaaS set-up in [`worker/README.md`](worker/README.md) |
| 4 | Front page: three templates, settings with draft, preview and publish, footer and legal pages | Done. The first site's articles need a real RSS feed address: its newsletter address is a web page, not a feed |
| 5 | Chair page: a page on the chair's own site or a link to their Vistage page, one per chair | Done. Group cards and "See my next meeting" link once meeting pages (step 6) and the Trusted Advisors page (step 9) exist |
| 6 | Group meeting pages, Guests & leads and the CEO interview form | Done |
| 7 | Speaker pages, the Speakers page, and the speaker's own page | Done |
| 8 | Events: event pages with sign-up, seats and a waitlist, partners, and co-hosts from other groups | Done |
| 9 | Trusted Advisors: the page, each advisor's profile, introductions, and the advisor's own sign-in and screen | Done |
| 10 | AI landing pages: a page for one industry in the chair's area, drafted with the chair's own AI key | Done. Tested with stand-ins only: the first real draft needs a chair's own Anthropic or OpenAI key |
| 11 | Add-ons and Chair outreach: the add-ons on every chair's dashboard, and the super admin's outreach to other chairs | Done. Tested with stand-ins only |
| 12 | Launch: every page on a phone and at WCAG AA, the security pass, ready to publish | Done. Follow "Before you publish" below |
| 13 | The main site: a front page on the main domain that names no chair, and requests, with the person's city and state, that the super admin follows up by hand | Done. Send to a chair is built and switched off |
| 14 | People and View as: the super admin's list of everyone who has signed in, and using the platform as one of them | Done. There is no drawing for the People screen: it is built from the parts All chair sites is drawn with |
| 15 | Landing pages that know their meeting: the meeting's speaker read from the speaker pages, wording written for the meeting, questions for the chair before a draft, and a sitemap and page description for search engines | Done. Tested with stand-ins only. Not built yet: promoting an event, choosing which chair a page shows, and the Classic look |
| 16 | Chairs and articles on landing pages: each chair in a round photo that leads to their own page, two co-chairs together or side by side in the order they choose, and an articles section at the bottom that starts switched off | Done. Tested with stand-ins only |
| 17 | Get started: a guided first set-up for a new chair, asked in the same order as Insta Newsletter's own set-up | Done. There is no drawing for it: it is built from the dashboard's shared parts. The answers can be said in Insta Newsletter's words; passing them between the two products is the next step (see "Working with Insta Newsletter") |
| 18 | Guest forms by meeting type: each type's own starting fields, kept by the super admin; a Trusted Advisor form that asks for a firm, a profession and the industries served; and one industry list for meeting forms, landing pages and Trusted Advisor profiles | Done. There is no drawing for it: the new fields and the super admin's two sections are built from the shared parts. Trusted Advisor pages made before this keep the fields they had |
| 19 | Slack alerts: a second, optional way to hear about somebody new on Guests & leads, switched on per site by the super admin | Done. Tested with stand-ins only. Connect Slack on Slack's own screen needs the platform's Slack app (see "Slack alerts"); until then chairs paste a webhook address |
| 20 | Groups as the site's own records: each with its chairs, a private Vistage name or number, the name visitors see and its own Trusted Advisor verification. Pages name, and send requests to, only their group's chairs | Done. After deploying, run `npm run groups:report` and give each group its public name |
| 21 | Chair pages and designs: the About section split into the chair's story and "How I run my group", with an optional picture or video beside it; Classic, Modern and Midnight for the front page, the chair page and each landing page, each shown with a snapshot, from one registry of designs; and Full access for an assistant who works on every chair's behalf, in place of making them a co-chair | Done. After deploying, run `npm run chair-pages:report` to see which chairs' stories repeat their group's format, with a suggested shorter story for each. To add a design, see "Designs" in AGENTS.md |
| 22 | Dashboards, the plan: the platform under names of its own, starting with Chair Dashboard. Five design files, the brief in [`docs/chair-dashboard-brief.md`](docs/chair-dashboard-brief.md), and these steps | Designs in the repo. Plan approved by the owner |
| 23 | Dashboards and their addresses: the dashboard record, its addresses with one marked main, the proxy knowing a dashboard's address from a site's, and spare addresses sent on to the main one. The super admin's Dashboards screen, with the list, Add a dashboard, and Name and addresses. Also the records that let a chair's account hold up to three domains, with no screen yet, and the address each request came in on. Chair Dashboard is made, switched off | Done. Tested with stand-ins only. Nothing is public until step 24 |
| 24 | The dashboard's landing page, its tab on the Dashboards screen and the switch that turns a dashboard on: draft, preview and publish, the five sections with their switches and order, wording for the top of the page, background pictures, and the suite read from Add-ons, with Smart Scheduler added there | Done. The request form waits for step 26: until then the page says it opens soon. Nothing is published |
| 25 | Search engines for a dashboard: one listed address, page title, description, picture for shared links, page list and robots file, and a switch that starts off | Done. The description is the build's wording, for the owner to approve. Not checked with a real search engine |
| 26 | The invitation form and its tab: four fixed questions, each dashboard's own questions, group types that start from the meeting types, and the public form | Done |
| 27 | Requests and their tab: the list and its stages, Send invitation through Chair outreach, the email and Slack notices, and the thank-you message | Done |
| 28 | The Dashboards screens together: a last check of every tab against its drawing, on a phone and at WCAG AA. The tabs themselves are built with the step each one controls | Done. The page now promises only addresses the platform gives: the drawing's "app.your-domain.com" was taken out |
| 29 | More than one domain for a chair: up to three, with two switches that start off, and the chair's own screen | Done, for the owner's review. There is no drawing: the More domains card is built from the Domain card's parts. Both switches start off, so no chair sees it yet |
| 30 | Go live, first plan: the running order for the day, with a command to move the main domain to the owner's chair site | Replaced by step 37. The owner decided the main domain keeps the general site, so the move and its command were taken out |
| 31 | Account levels and addresses, the plan: Free, Paid and Complimentary accounts; a free chair's page at a path on the main domain; names of their own for paid chairs; the home site's board; area pages. The main domain keeps the general site | Proposed in [`docs/account-levels-plan.md`](docs/account-levels-plan.md), with steps 32 to 38. Approved by the owner |
| 32 | Account levels: Free, Paid and Complimentary on each chair site, set by the super admin; one place that says what a level allows; the short dashboard of a free account; "Ask about upgrading" | Done. There is no drawing: the Account levels card and the chair's "Your account" card are built from the shared parts. No price is shown and nothing is charged. |
| 33 | A free chair's page on the main domain: its address from the state, city, group type and name; the page and its own request form; its details for search engines; and where old links lead when a chair's name, group or level changes | Done. There is no drawing: the page is the chair page, and the address card is built from the shared parts |
| 34 | Names under the main domain for paid and complimentary chairs: one for a group or a city, one for each chair's own page, which one is the main address, and the super admin's list for moving a name | Done, for the owner's review. There is no drawing: the names are on the More addresses card, built from the Domain card's parts. The switch starts off, so no chair sees it yet |
| 35 | The home site's board: the chair site the super admin names takes what people ask on the general site, and a copy of each request sent from a free chair's page, on tabs of their own | Done. There is no drawing: the tabs and the "Requests with no chair" card are built from the shared parts. No home site is named until the owner chooses one |
| 36 | Area pages: pages on the main site that list the chairs in one place, which only the super admin makes, fills and publishes; the Areas screen; and optional links to them from the main site's front page | Done. There is no drawing: the Areas screen and the area page are built from the shared parts. No area page exists until the owner makes one, and the front page links start off |
| 37 | Go live, revised: Chair Dashboard's two domains, the general site on the main domain with the home site named, and the owner's own three addresses | Prepared, not done. The running order is [`docs/go-live.md`](docs/go-live.md). Each part needs the owner's go-ahead on the day, and no live address has been touched |
| 38 | Taking payment with Stripe: plans and add-ons the super admin puts on offer, a chair paying on Stripe's own page, the account following what Stripe says, and the super admin's controls for any one chair | Built and tested against a stand-in for Stripe. Not yet tried with a real Stripe account: that needs the two keys in Replit Secrets and a webhook, in [`docs/go-live.md`](docs/go-live.md), part 7. There is no drawing: Plans & billing and the "Your account" card are built from the shared parts |
| 39 | Search engines can read every site: each address gets its own robots file through the Worker, a page asked for without https is sent to the one with it, and a free chair's welcome email no longer says a site is live at a name | Built and tested. The Worker has to be deployed again after the app is published, or nothing changes for visitors (`worker/README.md`) |
| 40 | The platform is named Chair Dashboard: one place says its name, and sign-in, the dashboards' titles, the join pages, the platform's emails, its icons and its Terms and Privacy all read it. Terms and Privacy on chair-dashboard.com itself, the page described to search engines, a picture for shared links, and legal wording that covers plans and payment | Built and tested. The legal wording is a draft for the owner to approve. There is no drawing for the new pages: they are built from the parts the site pages are drawn with |
| 41 | Sign-in and email can move to chair-dashboard.com: an address the app used to live at leads to the one it lives at now, the platform's email can come from a domain of its own, and replies reach the platform's team | Built and tested. Nothing has moved: the switch-over is settings and account changes, in order, in [`docs/go-live.md`](docs/go-live.md), part 8. `app.chair-dashboard.com` already reaches the app and answers "not found" until then |
| 42 | System email, stage 1: every message the platform sends has one look (the platform's own under its name, a site's under the site's name), comes from `invitation@` or `noreply@`, and names where a reply goes. A visitor who asks for a guest seat, a CEO interview or an introduction gets a confirmation. A person whose invitation is accepted gets a welcome that says where to sign in. A Trusted Advisor hears what became of their changes, and a chair can email a speaker their link. The super admin's Email screen lists every message and what became of it, once SendGrid reports back | Built and tested. To switch on what is new: [`docs/go-live.md`](docs/go-live.md), part 8B. Chairs sending their own outreach from their own domain is stage 2, on a branch of its own |

## How it is put together

```
design/        the 33 design files and assets, kept as reference
drizzle/       database changes, as SQL files applied in order
src/app/       pages: (app) is sign-in and dashboards, (site) is what visitors see
src/features/  one folder per feature: its data, rules, actions and screens
src/server/    database, sign-in and roles, site lookup, feature switches, services
src/ui/        colours, type and shared parts taken from the design
worker/        the Cloudflare Worker in front of the app
tests/         unit and integration tests, and browser tests
```

Three rules shape the code:

- **One site never sees another site's data.** Every site-owned table carries
  a `site_id`. Feature code reaches the database through `siteDb(siteId, ...)`,
  which the database itself locks to that one site (row-level security). A
  lint rule refuses the unlocked door outside the server core and the super
  admin screens.
- **Roles are enforced on the server.** Every page and every action starts
  with a check from `src/server/auth/guards.ts`. Hiding a link is not access
  control.
- **Every feature has a switch.** `src/features/access/registry.ts` lists the
  features and what a new site starts with. A feature that is off has no
  sidebar link, no page and no working address.

## Run it on your own machine

You need Node.js 22 and PostgreSQL 16.

```bash
npm install
```

```bash
cp .env.example .env.local
```

Fill in `.env.local`. For a quick start without Clerk, set `AUTH_PROVIDER=test`
and `AUTH_TEST_SECRET` to any value: the sign-in page then accepts any email
address. This mode refuses to run in production.

```bash
npm run db:migrate
```

```bash
npm run dev
```

Sign-in and the dashboards are at `http://localhost:3000`. A chair site is at
its starter address, for example `http://clarence-williams.localhost:3000`
when `PLATFORM_ROOT_DOMAIN=localhost`, and the main site is at
`http://main.localhost:3000`.

## Tests

```bash
npm run check
```

runs type checking, linting and the unit and integration tests. They need a
database named `cag_test` (set `TEST_DATABASE_URL` to use another).

```bash
npm run test:e2e
```

runs the browser tests against a real copy of the app with its own database,
`cag_e2e`. They cover who can reach what, the super admin screen, WCAG AA,
phone layout, and a measurement of each built screen against its design file.
SendGrid, Cloudflare, RSS feeds and video look-ups are replaced by stand-ins
(`SERVICES_MODE=fake`), so no test calls a real service.

`tests/e2e/every-page.spec.ts` walks every page the app has, in its main
states, at 390 and at 1440 pixels wide: an accessibility scan (WCAG 2.2 A
and AA), no sideways scroll on a phone, every target at least 24 by 24
pixels, a visible focus on everything the keyboard reaches, one main
heading and a page title. A new page under `src/app` fails it until it is
added to the list there. It walks four sites of its own, zulu, yankee,
xray and whiskey (`tests/e2e/every-page-world.ts`), which between them
show the front page's custom sections, and two rows of member videos, in
all three templates. `keyboard.spec.ts` works every kind of
dialog, the Move to control and the switches from the keyboard, and checks
that motion stops for people who ask for less; `security.spec.ts` reads
the headers on a public page, a dashboard page and a file.

No spec file depends on another having run first: each builds what it
shows, and a file whose tests build on each other runs them in order.

The type is Open Sans (and Roboto for video titles), kept in `src/ui/fonts`:
the files Google Fonts serves to Chrome on Windows and Linux. The design
server hands the drawings the same files, so a screen and its drawing are
measured with the same letters on any machine.

## Security

- **Every way in starts with its check.** `tests/unit/guards-scan.test.ts`
  reads every server action and every page behind sign-in, and fails when
  the first thing one waits on is not its guard. Public forms only read the
  request and hand over to their `requests.ts`.
- **The browser's rules.** The proxy (`src/proxy.ts`) gives each page a
  Content-Security-Policy with a nonce made for that request
  (`src/server/security-headers.ts`): scripts only with the nonce, frames
  only from YouTube and Vimeo (and the sign-in service on the app's own
  address), no plugins, no framing by other sites. Every response also
  carries `nosniff`, `X-Frame-Options`, a `Permissions-Policy`, and in
  production `Strict-Transport-Security`.
- **Uploads.** What a file is comes from its bytes, never its name: only
  PDF, JPEG, PNG, WebP and Office files are kept, so SVG and HTML never
  are. Files are sent with their own type, `nosniff`, and as a download
  unless they are a picture or a PDF (`fileResponse` in `src/server/files.ts`).
  A private file is only reached through a route that checks who is asking.
- **Limits per address.** The visitor's address is worked out by the proxy,
  so a typed `X-Forwarded-For` cannot dodge the limits on public forms,
  codes and links.
- **View as.** Only the super admin can use the platform as another
  person, for an hour at most, with a bar on every page and both names in
  the record. See "People and View as" below.
- **The log.** Every line goes through `src/server/log.ts`, which leaves out
  emails, phone numbers, keys, codes and the values of a failed query. A
  lint rule refuses `console` anywhere else. Error pages show plain words.

## Two names: Chair Dashboard and CEO Advisory Group

The platform has two names, for two different readers.

| Name | Who meets it | Where |
| --- | --- | --- |
| **Chair Dashboard** | A chair, and the people who work for one | chair-dashboard.com (the landing page), the sign-in screens, every dashboard's page title, the join and outreach pages, the platform's emails, its Terms and Privacy, and its bills |
| **CEO Advisory Group** | A visitor | ceo-advisory-group.com (the general site), and the addresses in front of it and under it where each chair's public pages live |

Think of a franchise. Chair Dashboard is head office, where an owner signs
in, gets their post and pays. CEO Advisory Group is the high street, where
each shopfront faces the public. A shopper never sees head office, and
head office never puts its own name over a shop door.

**One place says the platform's name**: `src/features/platform/identity.ts`
(`PLATFORM`). It holds the name, "The Chair Dashboard team", the company
that keeps it, the two logos, the icons and the picture for shared links.
Nothing else types the name: a test (`tests/unit/platform-identity.test.ts`)
reads the platform's own files and fails if one of them says "CEO Advisory
Group". A chair's site, and the general site, take their names from
`sites.name` as before.

**The icons** have paths of their own (`/brand/dashboard-icon.png` and its
two companions), because one address must not answer with two different
pictures at the same path: Cloudflare may keep one copy and hand it to
every address.

**Vistage** is not named on the platform's own screens or in the starting
wording of its emails. A chair meets those before they have a site, and
the landing page never names it. Each chair's public pages name Vistage
exactly as before.

**Terms and Privacy** are read at chair-dashboard.com/terms and /privacy,
beside the landing page, and at the same paths on the address sign-in
lives at. Both copies name the dashboard's address as the real one once
the landing page is listed, so a search engine counts them as one page.
Where to write is `PLATFORM_CONTACT_EMAIL` when it is set, and the general
site's Contact Us page until then.

**Where the platform lives** is a setting, `APP_HOSTS`. The first address
in it is where sign-in and the dashboards live, and where every link in an
email leads. Any address after it is one the app used to live at: a page
asked for there is sent to the same page at the first address, for good
(`earlierAppHostUrl`). The app's own endpoints (`/api/...`) stay, because
a payment or Slack message cannot follow a redirect. So moving sign-in to
`app.chair-dashboard.com` is `APP_HOSTS=app.chair-dashboard.com,app.ceo-advisory-group.com`,
after the sign-in service has been moved to the new domain.

**Where the platform's email comes from** is a setting too,
`PLATFORM_EMAIL_DOMAIN`: `invitation@` for every invitation and
`noreply@` for notices, once the domain is authenticated in SendGrid.
(`EMAIL_CHAIR_INVITE_FROM` gives the super admin's invitations to chairs
an address of their own, so outreach can be kept apart from the rest.) A
message that names nobody to answer is answered to
`PLATFORM_CONTACT_EMAIL`, such as `support@`, and a site's email with no
reply address of its own is answered to its chair's public email address,
so a reply never goes to an address nobody reads. Every system message
has the same look (`src/server/services/email-layout.ts`): the platform's
own under the platform's name, a site's under the site's name. Chair
outreach stays a plain note, and ends with the platform's postal address
once `PLATFORM_POSTAL_ADDRESS` is set. `PLATFORM_ROOT_DOMAIN` does not change: it is
the family of addresses chairs' sites live under, and moving it would
take every chair's address away.

**The standard legal text** (`src/features/front-page/legal-defaults.ts`)
now says how payment works (section 7 of the Terms), names Stripe in the
Privacy Policy, calls the application Chair Dashboard, and names Agility
Engineers, LLC as the operator. Each new site is given the standard text
as its own, so most sites hold a copy of the earlier one. A site that
still holds it word for word is shown today's; a chair who changed even
one word keeps their own. The wording is a draft: read it, or have your
lawyer read it, before it goes live.

**For search engines**, the landing page describes itself in the
schema.org vocabulary (the site, who keeps it, and the product), and a
shared link always has a picture: the one chosen on the Search engines
card, or the platform's own.

## The main site

The platform has one site of its own, on the main domain
(`ceo-advisory-group.com` and its `www` form), and it stays there: the
main domain does not move to a chair's site. Its own pages name no chair.
Chairs appear under `/of/` only: a free chair's own page, and the area
pages the super admin makes (see "Account levels"). Where a chair's site prints the chair's name, bio, phone
number and links, it prints "Group Facilitators, Vistage Chairs" and the
words two chairs share, and "More Information About Vistage" leads to
vistage.com. It is a row in `sites` like any other, marked
`kind = 'main'` (there can be only one), so its front page is edited,
previewed and published on the same Front page screen. It is not a chair
site: All chair sites leaves it out, and only its front page and its
Guests & leads board are switched on. The super admin reaches it from
Main site in the sidebar.

Each chair with a full account keeps a site of their own on its starter
address, such as `clarence-williams.ceo-advisory-group.com`, and can take
more names in front of the main domain. A free chair has one page on the
main domain itself.

"Book a CEO Interview" on the main site is the same short form with two
more questions: the city the person is in, and their state, from a list
of the fifty states and the District of Columbia. Both are needed. A
chair's own form asks for neither. Nobody's calendar comes next: the
person is told CEO Advisory Group will be in touch to introduce them to a
Vistage Chair in their area. Once the super admin has named a home site
(see "The home site's board"), the person lands on that site's Guests &
leads board, on its General site tab, and its team is emailed. Until
then they land on the main site's own board with their city and state,
and the `SUPER_ADMIN_EMAILS` addresses are emailed.

From there the super admin works by hand. They get in touch with the
person and introduce them to a chair in their area, who may not be on
this platform at all, or take the person's details to Vistage's own site.
The website sends nobody to a chair and tells no chair anything. The main
board starts with stages for those steps (New request, Contacted,
Introduced to a chair, Submitted to Vistage, Not a fit), which can be
renamed and reordered like any board's, and people can be found by city
or state.

Send to a chair (`src/features/admin/main-site/`) is built and switched
off. It lets the super admin pass a person from the main board to the
board of a chair on this platform: the person arrives there as anyone new
does (`createLead`, then `notifyNewLead`), with where they are and a note
of who sent them, and stays on the main board under Sent to a chair. It
never happens on its own. Its switch, `send_to_chair`, belongs to the main
site alone (`MAIN_SITE_SWITCHES` in `src/features/access/registry.ts`),
starts off, and has no control in the dashboard: while it is off the
board shows nothing of it and the server refuses it. To switch it on:

```sql
insert into site_features (site_id, feature_key, enabled)
select id, 'send_to_chair', true from sites where kind = 'main'
on conflict (site_id, feature_key) do update set enabled = true;
```

The first publish makes the main site (`ensureMainSite` in
`src/server/bootstrap.ts`) and nothing there runs again, so a later edit
is never undone. An earlier version showed the first chair site on the
main domain; the main domain and `www` are moved to the main site, and
everything else of the chair site stays where it was. Links to that
chair's meeting, event, speaker, landing and chair pages that were shared
with the main domain in them are sent on to the same page on the chair's
own address.

## The front page

Each site has one set of front page settings, kept twice: the draft a chair
is working on and the published copy visitors see
(`src/features/front-page/`). Every control on Front page settings saves into
the draft; Preview shows the draft at `/preview/<site>` on the app's own
address, behind sign-in; Publish changes copies the draft over the published
copy. The three templates are `templates/Classic.tsx` (the original page,
kept exactly as drawn) and `templates/Modern.tsx` (Modern and Midnight are
one design with two sets of colours).

Two parts of the Front page screen are the owner's additions and are not
in the drawings. **Hero wording** lets a chair replace three things at the
top of the page (the small heading, the headline and the opening
paragraph); a box left empty keeps the page's usual wording. **Custom
sections** are sections a chair adds to the page, up to twelve, of four
kinds: Text and image, Call to action, Highlights, and Questions and
answers. They sit in the Sections list with the drawn ones, so they are
switched on and off and moved the same way, and like everything else
there they stay in the draft until Publish. Their labels follow the
plain-wording rule.

**Member videos** are the owner's addition too. Member testimonials
shows one row of three videos, or two rows of three when the chair asks
for six on the Videos card. With more Testimonials videos than that, each
visit is dealt its own set at random (`dealVideos` in `videos.ts`, called
as the page is built, since pages are built on every visit). Rows are
always full: six show only when there are six to show, and otherwise
three. With no more videos than the number shown, they keep the order of
the Videos list, so a site with three shows exactly what it always did.
Where the site has landing pages, "Shown in" offers one more place,
"Landing pages", for a video that stays off the front page.

Videos load nothing from YouTube or Vimeo until a visitor presses play.
Articles come from the site's RSS feeds, kept in the database and asked for
again when a page is read more than half an hour later. Any address a chair
types is fetched through `src/server/services/outside-fetch.ts`, which
refuses anything but a public https address.

## The chair page

Each chair and co-chair chooses, on Dashboard, Chair page, where "About the
chair" goes: a page built here at `/chair/<page name>` on the site's own
address, or the page Vistage provides, opened in a new tab
(`src/features/chair-page/`). There is no draft: Save is live. With the
Chair page feature off, or the Vistage page chosen, nothing answers at
`/chair/<page name>`.

The chair's name, city, photo and Vistage link are their profile's own
fields, so this screen and Profile & integrations always agree. The groups
a chair leads are kept in `groups`, one row each, ready for meeting pages
to attach to.

Wherever a site names a chair, the name is printed with `ChairNameLink`,
which asks `chairLink` (`links.ts`) where it leads: later pages ("Your
host" on meeting pages, events, speaker pages, landing pages, Trusted
Advisors) use the same two. A group card's link, and "See my next meeting",
show only once the page they lead to exists: `targets.ts` holds the two
functions the meeting pages and Trusted Advisors steps fill in.

## Group meeting pages

A chair makes a page for each meeting on Dashboard, Group meeting pages
(`src/features/meetings/`): the meeting type, the details, which sections
show, who gets the requests and what guests are asked. Like the front
page, a page is kept twice: the draft and the published copy. Save draft
and Preview page change only the draft, shown at
`/preview/<site>/meetings/<id>` behind sign-in; Publish page makes it what
visitors see at `/meetings/<page name>`. A page that has never been
published is "not found" for visitors. A page whose date has passed stays
up without its form.

The date always shows. The venue or Zoom link shows only while the chair
has Location switched on. Meeting times are written in the site's time
zone (`sites.time_zone`, set on the Group meeting pages screen), and
`src/features/time/zones.ts` prints every date on these screens in it.

Each program has one overview PDF: the super admin's default, or the
site's own where the chair replaced it (`src/server/program-pdfs.ts`).

### Page addresses

Meeting pages, events and landing pages follow the same rules for their
addresses (`src/features/addresses/`):

- A new meeting page is given an address made from the group's public
  name, or the meeting type when no group has it, and the month and year:
  `ceo-peer-group-january-2027`. It follows the type, the date and the
  people the page sends requests to (which decide the group) until the
  chair types an address or publishes the page, and it keeps following
  after Save draft (`slugTyped` in the page). An event's address follows
  its name and the month it starts in the same way.
- No address carries an internal Vistage group name or number, such as
  "CE 1234": a suggestion leaves it out, and one typed is pointed out on
  the screen and refused on Save.
- Changing the address of a published page warns that links already
  shared will change. Publish keeps the old address with the page
  (`previous_slugs`), and the request proxy answers it with a permanent
  (301) redirect to the page's address today, query string included
  (`moved.ts`). Next.js's own `permanentRedirect` answers 308, which is
  why this happens in the proxy. An old address leads nowhere while the
  page is taken down or its feature is off, and no other page may take
  it. Nothing renames a page on its own.

### Guest form fields by meeting type

Each meeting type has its own guest form to start from
(`programs.guest_form`, read with `readGuestForm` in
`src/features/meetings/rules.ts`). The super admin sets it under Guest
form fields on All chair sites: which fields a new page starts with
ticked, and whether the form calls the company a firm ("Firm", "Title or
role"). A chair still ticks each field on or off for their own page under
"Ask guests for". Changing a type's fields never changes a page already
made. Annual revenue is asked only on types that allow it (Chief
Executive, Small Business and Trusted Advisor).

Every type keeps the six drawn fields, except Trusted Advisor, whose
groups are for leaders of professional service firms. Its form asks for
full name, email, mobile phone, firm, title or role, profession, the
industries they serve, their ideal client and who referred them
(both optional), and a short message (optional). Number of employees and
annual revenue start off; the chair can switch them back on.

- **Profession** is one choice from the professions the site's Trusted
  Advisors page filters by: the published list on the public form, as the
  chair keeps it on their own screens, and the six it starts with before
  there is a page. "Other" opens a box for their own.
- **Industries you serve** are boxes from the platform's one industry
  list, and "Other" opens a box for more. The "Other" boxes are shown by
  the style sheet, so the form still works with scripts off.

The answers are kept on the person (`leads.profession`, `industries`,
`ideal_client`, `referred_by`) as they were chosen, and a form that
called the company a firm marks the person so (`details.firm`).

### The industry list

One list for the whole platform (`industries`), kept by the super admin
under Industries on All chair sites, one per line. It is offered by
group meeting forms, by landing pages (as suggestions for a page's
industry, and as the industries a Trusted Advisor page's readers serve)
and on Trusted Advisor profiles ("Industries you serve"). It is the
platform's own data: feature code reads it only through
`src/server/industries.ts`. Renaming or removing an industry changes what
is offered from then on; what people already chose stays as they chose it.

## Speaker pages

A chair gives each speaker one page on Dashboard, Speakers
(`src/features/speakers/`): who they are, the talks they give, an
optional video, the resources they share, and the meetings they speak
at. Like meeting pages, a page is kept twice: Save draft keeps the work,
Preview page shows it at `/preview/<site>/speakers/<id>`, and Publish
makes it what visitors see at `/speakers/<page name>`. The meetings a
speaker is attached to ("Attached to"), speaker access and the members'
link change as soon as they are changed: they are links, not page
content. A meeting has one speaker; the next date on the list decides
what the page says, and a meeting page shows "Meet the speaker" with
the talk chosen for it once the speaker's page is published.

Before the meeting the page invites guests to the talk; once the
meeting's day is over (in the site's time zone, worked out when the
page is read) it becomes a record with the chair's recap and photos,
and its form books a CEO interview. A chair who does not keep the page
up after the meeting takes it down by then. `/speakers` lists the
published speakers set to show, coming up and, unless the chair hides
them, past. "Before the meeting" shows only while the Speaker pre-work
feature is on.

Resources are kept privately, whether a file or a link, and are only
ever reached through `/speakers/<page name>/resources/<id>`, which
checks the rules each time: "Group members only" needs the private
link's `?key=`, and "Release only after the meeting" needs the meeting's
day to be over. A stored file is never served at its plain file
address.

A speaker has no account. With speaker access on, the chair sets a code
(stored only as a salted scrypt hash) and sends it apart from the link
`/speakers/<page name>/edit`. Five wrong codes, for that speaker or from
one address, lock the link for 15 minutes. A right code gives a signed,
httpOnly cookie for that one page, for four hours. The code stops
working 30 days after the speaker's last meeting, or at once when the
chair changes it or turns access off. What the speaker adds is kept
apart: the chair is emailed, approves or discards each part on the
editor, and approved parts go into the draft.

## Events

A chair makes a page for each event on Dashboard, Events
(`src/features/events/`): the details, who it is for, sessions across
one day or several, partners (while the super admin has Event partners
switched on for the site), the hosts, how people sign up, which sections
show, and the recap for after. Like meeting pages, an event is kept twice:
Save draft and Preview page change only the draft, shown at
`/preview/<site>/events/<id>`; Publish event makes it what visitors see at
`/events/<page name>`. A draft is "not found"; an event that has ended
stays up, with its recap in place of the form.

An event always shows its date and its location. Seats left, full, and
ended are all worked out when the page is read: confirmed sign-ups against
the seat limit, and the end date and time in the site's time zone. Each
sign-up is a row on the event (`event_signups`) and a person on the
Guests & leads board (`createLead`, kind Event). With instant confirmation
a person gets a seat at once; with "Request, host approves" a host
approves them on the event's sign-ups; once the seats are gone people join
the waitlist, and a host can move them into a seat that frees up. Each
person is emailed in the chair's name as their place changes. A session
whose speaker is a published speaker page attaches that speaker to the
event, so the speaker's page lists it and the event links to them.

A chair from another group can be invited to co-host one event. The
invitation is a row on the host site (`event_hosts`), sent by email; only
the person it was sent to can accept it, at `/co-host`. Accepting gives
them that event and nothing else of the host site: they work on it at
`/co-host/<site>/<event>` in a small frame of their own, every other
address of the host site stays "not found", and their way into the
database (`eventDb`, role `app_event`) is locked to that one event's rows.
The few public facts the editor needs (the site's chairs and groups by
name, its published speaker pages) come from database functions that
return only those. Only the host site's chair or co-chair can invite or
remove a co-host; a co-host can leave.

## Trusted Advisors

Only a chair whose Trusted Advisor group the super admin has verified has
this page (`src/features/advisors/`). Until then Dashboard, Trusted
Advisors shows "Ask to be verified": it records the group's name in
`ta_verifications` and emails the `SUPER_ADMIN_EMAILS` addresses. Once
verified, the super admin switches the page on from All chair sites.

The page is `/trusted-advisors` on the site's address, and each advisor's
profile `/trusted-advisors/<page name>`. Like the front page, the page's
settings (Page content, Who can see the page, Introduction requests,
Brands on the page, the disclaimer) save into a draft as they are used;
Preview page shows it at `/preview/<site>/trusted-advisors`, and Publish
makes it what visitors see. The advisors themselves are live: the chair's
two controls in Your advisors (contact details Shown or Private, Who can
see) and the two rules in What an advisor can do act at once.

An advisor is invited by email (`createInvitation`, role `advisor`), and
their profile exists from that moment, so the chair can edit it before
they sign in. They sign in at `/advisor/sign-in` on the app's own address
and work at `/advisor/<site>`, never in the chair's dashboard: an
advisor's membership is not one of the site's team (`makeSiteContext`
leaves it out), and their way into the database (`advisorDb`, role
`app_advisor`) shows only their own row and the files they uploaded. The
few facts their screen needs come from two database functions. With
"Review changes before they go live" on, what they save waits in
`advisors.pending` until the chair approves or discards it; with it off,
it is live at once. The chair can edit any advisor's page in full, live
at once. Removing an advisor deletes their profile and ends their sign-in.

Contact details show by default. Private details are never sent to a
visitor: `publicContact` replaces them, on the server, with fixed
placeholder text. A members-only page or advisor needs the private link
(`?key=`); without it the list shows its notice and the profile is "not
found". Articles and files are reached only through
`/trusted-advisors/<page name>/resources/<id>`, which checks the same
rules each time.

"Request an introduction" puts the person on the board (`createLead`,
kind Introduction). Where it goes is the chair's choice: the advisor gets
their own email in the chair's name (`sendSiteEmail`), and the chair's
team is told with `notifyNewLead`. A request with no advisor chosen goes
to the chair whatever the setting.

## AI landing pages

A chair makes a page for one industry in their area on Dashboard, Landing
pages (`src/features/landing-pages/`), and sends it to prospects. The
page lives at `/for/<page name>` on the site's address.

A Trusted Advisor group's readers lead professional service firms, so a
Trusted Advisor page is set up by Profession (the site's Trusted Advisors
list, any, or one typed under Other) and Industries served (from the
platform's industry list) in place of Company revenue and Number of
employees, and the AI is told those instead (`isAdvisorGroup` in
`rules.ts`, `PromptFacts.advisor` in `prompt.ts`). The Industry field
offers the industry list as suggestions and still takes any word.

Every page a chair has made is listed under "Your landing pages", at the
top of that screen and at its full width (`LandingList.tsx`). The table
is the drawn one; its place and the rest are the owner's additions, made
once chairs had several pages. A chair can find a page by any word, show
only the published pages, the drafts or the pages with changes not yet
published, and arrange the list under headings by group type (how it
opens), industry or local area, or as one list with the newest or the
busiest first. Copy link puts a published page's address on the
clipboard, ready to paste into a message; a draft has none to copy. "New
landing page" leads down to the form. The rules for all of it are in
`list.ts`, which has no server code, so they are tested on their own.
Where the six columns have no room, on a phone or beside the sidebar on a
small laptop, each page is drawn as a card with its values named, and a
screen reader still reads a table. The choices are not stored: the list
opens under group types each time.

Pages are drafted with the chair's own AI account: Claude (Anthropic) or
ChatGPT (OpenAI). Each key is tested against its service before it is
saved, stored encrypted for that site only (`landing_ai_keys`), and never
shown again, not even its last four characters: the screen says
Connected or Not connected. Only a chair, a co-chair or the super admin
can connect or remove a key; an assistant given the screen can generate
drafts with it but cannot see or change it. Every connect and remove is
in the audit log. Until a key is connected, the generate form is greyed
out. The services sit behind one interface with stand-ins
(`src/server/services/ai-writers.ts`); with `SERVICES_MODE=fake`, and in
every test, no AI service is called.

The AI writes only the parts in `LandingCopy` (`rules.ts`): the
headline and introduction, who the page is for and the area's name, the
industry challenges, the questions and answers, the towns, the sentence
about the area, the page title and description, and a few sentences on
the meeting the page promotes. It is asked for a fixed JSON shape, and
what comes back is checked by `checkAiCopy`: markup taken out, plain
text only, no links, every length and count held. A draft that fails is
asked for once more, then refused; nothing is saved. Everything else on
the page comes from the site: the program facts, Explore link and PDF,
the chairs (printed with `ChairNameLink`), the member videos, the
meeting card, the meeting's speaker and the buttons.

What the AI is told (`prompt.ts`) is the site's own data and what the
chair typed, passed as facts and never as instructions: the industry,
area and company size, the program, the chairs' first names and where
they are based (the city and state on their profiles), the towns
already published on the site's other landing pages, and the meeting
with its agenda and its speaker's talk. It is never told where a
meeting is held or how many seats are left, and it is told to state no
date, time, place or seat count: the page prints those itself.

"Ask me a few questions first" is optional. The AI reads what the chair
typed and the meeting the page would promote, and asks three to five
questions only the chair can answer (`proposeQuestions`,
`checkAiQuestions`). Nothing is saved by asking. The answers go in with
"Generate draft" as facts, a question left empty is dropped, and the
answers are kept with the page ("What you told the AI" on the review
screen) so the meeting wording can be drafted again from them. They are
never printed on a page.

### The meeting and its speaker

A page's Next meeting section sits under the top of the page, and the
chair can switch it off. It holds two things.

The speaker is read from the site's own speaker pages each time the
landing page is read (`loadPromoted` in `meeting.ts`, the one place
that works out which meeting a page promotes): the speaker attached to
that meeting under Speakers, with the talk chosen for it and a link to
the speaker's page. A new speaker, another talk or a change to the
speaker's page shows at once, with no publish. With no speaker
attached, a speaker page that is not published, Speaker pages switched
off, or a meeting page that hides its speaker, the landing page shows
no speaker and says nothing about one.

The meeting wording is the AI's draft as the chair reviewed it, and it
belongs to one meeting: the page keeps the meeting it was written for,
with the speaker and talk that meeting had (`noteFor`). Visitors see
the wording only while that is still the meeting the page promotes,
with the same speaker and talk (`noteIsCurrent`). When the meeting has
taken place, or its speaker changes, the wording drops off by itself as
the page is read, and the Landing pages screen says "Meeting wording
needs a refresh". On the review screen the chair then chooses "Draft
this wording again" (the AI writes it from the meeting as it is now,
and nothing is saved until the chair saves), types it, or chooses
"Keep this wording". Saving something else never puts old wording back
on the page (`noteForAfterEdit`). Wording is tied only to the meeting
the chair was looking at: a review screen left open while the meeting
moved on, or its speaker changed, is told so when it saves, and nothing
is saved until it is reloaded. With no wording, the section still
shows the speaker; with neither, the section is left out.

A page made before this section existed keeps the page it had: the
section starts switched off there until its chair switches it on.

### The chairs on a page

The Chair profile section shows each chair in a round photo. The photo,
the name and an "About" link all lead where `chairLink` says: the
chair's own page on the site, their page on vistage.com in a new tab, or
nowhere when they have neither or Chair page is switched off. A chair
with no photo gets their initials.

One chair has the card as drawn. Two co-chairs have two looks, chosen on
the review screen under "Chairs on this page": together, in one card
with their photos overlapping, or side by side with a card each. The
same card has a switch for each chair, so a page can show one of them
alone, and "Switch positions", so the co-chairs decide who comes first.
Whoever comes first is also named first in "Book a CEO interview with",
and their phone number is the one at the top of the page. A page that
hides a chair still names both there: the interview request goes to the
site, not to one chair.

A page keeps only which chairs it shows, who comes first and the look
(`chairs` in the page's document, read by `arrangeChairs`). Names,
photos, bios, cities and links are read from Profile & integrations as
the page is read, so a changed profile shows at once and a co-chair who
joins later appears without anyone editing the page. Like everything
else on the review screen, the choices are a draft until Publish page.
The chairs offered are the ones the site shows: both only when the
front page is set to co-chairs and Co-chairs is switched on.

A page made before these choices existed keeps a card for each chair.
New drafts start with the two together.

### Member videos

Each page has its own member videos. On the review screen the chair
ticks the videos the page may show, from the site's whole Videos list
(Front page, Videos), and chooses three or six. Each visit is dealt that
many at random from the ticked videos (`landingVideos` in `rules.ts`).
With none ticked, the page uses the front page's Testimonials videos, as
it did before there was a choice. The choice is part of the page, so it
is a draft until Publish page; and a video added to the Videos list
reaches visitors once Front page is published, which the review screen
says beside each video it applies to.

### Articles at the bottom

"Articles at the bottom" on the review screen is a switch that starts
off. Switched on, the page shows the three latest posts just above the
closing section, from the feeds the site's front page already reads or
from one RSS feed address of the page's own. An address somebody typed
is tried before it is kept, exactly as on the Front page screen
(`findFeed` in `src/features/front-page/articles.ts`, through
`fetchOutside`): it must answer and read as a feed, and a blog's own
address becomes the feed it names. What a feed says is text from
outside and is printed as plain text. What each feed last said is kept
with the front page's (`site_feed_cache`) and asked for again after
half an hour, once the page has been sent. With nothing to show, the
section is left out.

### Search engines

Each site answers `/robots.txt` and `/sitemap.xml` on its own address
(`src/features/front-page/sitemap.ts`). The sitemap lists the front
page, the published landing pages and the published meeting pages
still to come: only pages a visitor can open, on the site's own
address, and nothing of any other site. A landing page is linked from
nowhere on the site, so the sitemap is how a search engine finds one.

One thing stood in the way and is easy to bring back. Replit answers
`/robots.txt` itself on the app's `replit.app` address, with a file that
tells every search engine to stay away, and the app never sees the
request. Every address behind the Worker reaches the app on that address,
so every chair's site was handing out Replit's file. Think of a
receptionist who answers one question for the whole building before the
call is put through. The Worker now asks for `/robots-file` instead, and
the proxy reads that as `/robots.txt` (`ROBOTS_ALIAS`, the same in
`worker/src/index.ts` and `src/server/tenancy/host.ts`). To check a live
site, open `/robots.txt` on it: it should name that site's own sitemap.

The address sign-in and the dashboards live at has a robots file too. It
lets everything be read, because each page there says for itself that it
is not to be listed, and a search engine kept from reading a page never
sees it say so.

A published landing page also carries a description of itself in the
schema.org vocabulary (`structured-data.ts`): the page, the group as a
service with who leads it and the towns it serves, and its questions
and answers. It says only what the page shows, so a section the chair
switched off is left out, and the meeting is not described. It is data
in a `<script type="application/ld+json">` tag that carries the
request's nonce like every other script tag, and it runs nothing. The
chairs it names are the ones the page shows, in the page's order.

"Generate draft" saves a draft. Like a meeting page, a page is kept
twice: the review screen's Save draft and Preview page
(`/preview/<site>/landing-pages/<id>`) change only the draft, and
Publish page makes it what visitors see. A draft is "not found".

### The meeting card, the buttons and the counts

The meeting card shows, as the chair chose, the next published meeting
of the page's group type, one meeting chosen by name, or none (then the
card says "Start with a CEO interview"). A meeting that has taken place
drops off when the page is read. Every "Book a CEO Interview" button
leads to `/interview?from=landing-<page name>`: the lead's source reads
"Landing page · <industry>", and the request counts as one of the page's
interview clicks. A visit is counted each time a person reads the
published page; nothing is stored about the visitor, there are no
cookies, and programs that read pages (by their user agent) are left out.

## Add-ons

Dashboard, Add-ons lists the products the super admin promotes to chairs
(`src/features/add-ons/`): a picture, a logo, a name, a description, a
link to the add-on's own site, and Ask about this. An add-on is listed
only until the super admin gives it a price on Plans & billing; then a
chair can add it to their account from this screen (see
[Plans and billing](#plans-and-billing)). An add-on a chair has says so on
its card, and is listed for that chair even when it is hidden from
others. The list is the
platform's own data (`add_ons`), not a site's: the super admin edits it
on Chair outreach, and a chair's page reads it through the narrow
functions in `src/server/add-ons.ts`. The five the platform starts with
are seeded once (`catalogue.data.ts`) and never overwritten. The fifth,
Smart Scheduler, starts with "Promote to chairs" off: it is there for the
suite on a dashboard's landing page.

Each add-on has its own switch, "Promote to chairs", and its own
audience: every chair site, or only sites one of whose chairs is at the
Gave feedback stage of Chair outreach, worked out when the page is read.
Ask about this emails the `SUPER_ADMIN_EMAILS` addresses from the
no-reply address, with replies going to whoever asked, says when an
assistant asked, and is in the audit log. One ask per add-on, per site,
per day.

## Chair outreach

The super admin's screen for telling other Vistage chairs about the
platform, at `/admin/outreach` (`src/features/admin/outreach/`). Nobody
else has the link or can open the address.

Chairs are added one at a time or imported from a CSV file (name, email,
city, state; up to 2,000 rows and 1 MB). Each stands at Invited, Joined
(once someone with their email holds a chair or co-chair membership, or
they made a site through their join link) or Gave feedback (once they
answer the questions), worked out when the list is read. The More button
sets a stage by hand, which holds until the chair moves on past it
themselves; it also unsubscribes a chair or takes them off the list.

Send a message offers an invitation, a feedback request and an add-on
introduction, each starting from the drawn wording. One message goes to
each chair, from the chair-invite address in the super admin's name, at
most 500 at a time, and each is logged against the chair. `[First name]`,
`[Join link]` and `[Feedback form link]` are filled in for each chair.
Every message ends with an unsubscribe link and carries `List-Unsubscribe`
and `List-Unsubscribe-Post` headers, so a mail program can offer its own
button. An unsubscribed chair stays on the list and the server never sends
them outreach again.

The links live on the app's own address, never a chair's domain:

- `/outreach/join/<token>`: the chair names themselves and their site and
  chooses its address. The site is made exactly as "Add a chair site"
  makes one (`src/server/chair-sites.ts`), and they go on to set their
  password. One link makes one site.
- `/outreach/feedback/<token>`: the current questions, one answer each.
  The latest answers are kept, with when they were sent.
- `/outreach/unsubscribe/<token>`: one Unsubscribe button, and
  `/outreach/unsubscribe/<token>/one-click` for a mail program's own
  button. Opening a link changes nothing, so mail scanners unsubscribe
  nobody.

Each token is random, kept only as a hash, and stops working after 60
days. The join and feedback forms carry the hidden robot field and the
same limit as every public form.

## Dashboards

A dashboard is this same platform under a name that fits the people it is
for, with addresses of its own. Think of one building with a front door on
each street: the rooms are the same, and the sign over the door is made for
whoever walks up to it. Chair Dashboard is the first. The plan is in
[`docs/chair-dashboard-brief.md`](docs/chair-dashboard-brief.md).

The super admin keeps them on Dashboards, below Chair outreach
(`src/features/admin/dashboards/`). A dashboard has a name, who it is made
for, and its addresses. One added with "Add a dashboard" is held for later:
it says "Later", and it cannot be switched on, because nobody's screens are
behind it.

**Addresses.** "Show records" sets an address up at Cloudflare and lists the
records to add where the domain's DNS is kept. "Check again" asks how it
stands. Each address is exactly as typed, so `www.` is an address of its own.
One is the main one. You cannot make an unconnected address the main one
while the current one is connected, because its visitors would find nothing.

**What a visitor gets** (`src/proxy.ts`, `src/server/dashboards.ts`):

| Address | Dashboard off | Dashboard on |
| --- | --- | --- |
| The main address | Not found | Its landing page. Any other path is not found |
| A spare address | Not found | Sent on for good (301) to the same page on the main address, once that one is connected |

The browser is told not to keep the 301, so a change of main address cannot
send anybody in a circle. `/api/edge-check` on a dashboard's address says
which dashboard it reaches.

**The landing page** (`src/features/dashboard-landing/`, and
`src/features/admin/dashboards/landing.ts` for the super admin's side). It
works like a chair's front page. Think of a shop window with the blind down:
you dress it, look at it in Preview, and passers-by see it only when you
press Publish changes. On the Landing page tab you can:

- write the top of the page (Small heading, Headline, Opening paragraph). An
  empty box keeps the usual wording;
- switch the sections on or off and put them in order. "Ask for your
  invitation" is always on;
- put a picture behind each of the three dark sections, one switch each,
  always under its blue tint;
- choose which steps of the suite show, and in what order. Each product's
  name, words and link are read from Add-ons as the page is read, so an edit
  there shows here at once, without Publish.

"Show this dashboard to visitors", under Name and addresses, turns the
dashboard on. It needs a published page first. The page never names Vistage,
and its Terms and Privacy are the platform's own.

**The invitation form** (`src/features/dashboard-landing/invitation.ts` holds
its rules). Every dashboard asks four things: name, company, email and phone.
The Invitation form tab holds the rest. You can add a question, reword it,
move it, make it one people must answer, or switch it off. There is no draft
here: a change is on the form as soon as you save it. "Type of group" offers
the platform's own meeting types under names that never mention Vistage, plus
any you add. Think of each request as a signed paper form: it keeps the
questions as they were worded that day, whatever you change later. The form
has the same hidden robot field and the same limit (five in ten minutes from
one connection) as every other public form, and works with scripts off.

**Requests** (`src/features/dashboard-landing/request-rules.ts`). Each person
who asks is New until you answer. **Send invitation** puts them on Chair
outreach at Invited and emails them the usual join link, in wording of its
own that thanks them for asking. They become Joined when they sign in. Not
now sets a request aside and sends nothing; Remove deletes it. Nobody types
a stage: it is worked out each time the list is read, so an invitation sent
from Chair outreach counts too. Someone who had unsubscribed and then asks
gets that one invitation and stays unsubscribed.

You hear about each request by email at the `SUPER_ADMIN_EMAILS` addresses,
and, once you connect a channel on this tab, in Slack. The channel is the
dashboard's own, separate from any chair site's. A post says who, their
company and where they came from, never a phone number, an email address or
their answers.

**Search engines.** The Search engines card on the same tab holds the page
title, the description and the picture for shared links. They wait for
Publish changes like the rest. An empty box keeps the usual wording, which
follows the dashboard's name. "Let search engines list this page" is live: it
starts off, needs a published page and a connected main address, and can
always be turned off. The page is listed under its main address only, with
its own `/robots.txt` and `/sitemap.xml` there. Whether it is listed is worked
out as it is read, so an address that stops working is never offered to a
search engine.

The proxy shows it from `/dashboard-pages/<key>`, which nobody can type. The
draft is at `/preview/dashboard/<key>`, for the super admin only.

**One address, one owner.** A chair's domains and the dashboards' addresses
are in tables of their own, so `hostname_claims` is one register of both. The
database keeps it with triggers, and refuses the second claim.

Chair Dashboard is made once by `npm run db:migrate`, switched off, with
`chair-dashboard.com` and `chairdashboard.com`. Nothing is set up at
Cloudflare until you choose Show records, and a later publish undoes nothing
you changed.

**A chair's addresses.** Each site also has its own list
(`site_addresses`): its starter address and up to three domains, one of them
the main one. A domain that is refused leaves the chair's current one as it
was.

### More than one domain for a chair

Think of a shop with three doors. They all open into the same shop, and one
of them is the address on the letterhead. Two switches on All chair sites
decide what a chair may do, and both start off:

| Switch | What the chair can do |
| --- | --- |
| More than one domain | Add a second and third domain, and choose the main one |
| Different pages per domain | Let one address show a chair's own page in place of the whole site |

With either on, a **More domains** card appears under the Domain card on
Profile & integrations (`src/features/settings/MoreDomainsCard.tsx`, with
`src/server/more-domains.ts` behind it). The first domain is still set up on
the Domain card.

- Every connected address shows the site and names the main one as its real
  address, so search engines list one copy.
- The main address always shows the whole site. If the main domain is removed
  or stops working, the next connected one that shows the whole site takes
  over, and with none the starter address does.
- An address that shows a chair's page keeps that page, the CEO interview
  form and its own page list and robots file. Every other page there leads
  to the main address, and the chair's page on the main address leads to it,
  so each page has one address (`src/server/tenancy/own-pages.ts`).
- Switching either one off never takes a domain away from people who know it:
  it keeps answering, with the whole site, and the chair can remove it.
- With two or more domains, a person's card on Guests & leads says which
  address they used.

### Names under the main domain

A full account can also have names in front of the main domain, with nothing
to set up at a domain host. The switch is **Group and chair addresses** on
All chair sites, and it starts off.

| Name | Example | Shows |
| --- | --- | --- |
| For a group or a city | `alpharetta.ceo-advisory-group.com` | The whole site. Up to three |
| For a chair's own page | `laird-carmichael.ceo-advisory-group.com` | That chair's page. One each |

They are on the same card as the domains, now called **More addresses**
(`src/server/more-domains.ts`).

- A name works as soon as it is added, and belongs to the first site that
  takes it. No name is ever the same as a site's own address or another
  name: the database holds to it.
- The card offers each chair their own name with one press. If another site
  holds it, it offers the name with their city.
- A name for the whole site can be made the main address. It then stays the
  main one, even when a domain connects later, until the chair chooses
  again. The site's starter address can show a chair's page while a name or
  a domain is the main address.
- Only the super admin moves a name from one site to another, under **Names
  on (the main domain)** on All chair sites. It arrives showing the whole
  site, and the site it left goes back to its own address.
- A free account has no names. If a chair moves down, their names lead to
  their page on the main domain, and are theirs again when they move up.

## Account levels

Every chair site has a level, which the super admin chooses under **Account
levels** on All chair sites. The plan behind it is in
[`docs/account-levels-plan.md`](docs/account-levels-plan.md).

| Level | What the account has |
| --- | --- |
| Free | One page about the chair and their group, with its request form. In the dashboard: Get started, Profile & integrations, Chair page, Guests & leads and Add-ons |
| Paid | Everything switched on for the site in Feature access, an address of its own and its own domains |
| Complimentary | The same as Paid, given by the super admin |

Think of the level as the size of the room, and the feature switches as the
lights in it. Moving a chair to a smaller room turns no light off: what does
not fit is out of sight, and it is all there again when they move back. So a
feature shows when its switch is on **and** the level allows it, and Feature
access says "Not in Free" where a free account cannot have something.

A Free chair moves up in one of two ways: the super admin changes the level
by hand, or the chair enrols in a plan and pays, which makes the account
Paid by itself (see [Plans and billing](#plans-and-billing)).

**A free chair's page** lives on the main domain, at an address made from
where their group meets, what kind of group it is, and their name:

```
ceo-advisory-group.com/of/ga/alpharetta/chief-executive/jane-doe
```

Think of a desk in the lobby of the building: the street address is the
building's, and the desk has the chair's name on it.

- The address is worked out from the chair's name and the first group they
  lead that has a city and a state. Chair page shows it, with Copy and View
  page, or says what is still missing. The name always comes last, so two
  chairs in one city and group type never clash; the same name twice in the
  same place gets a number.
- The page is the chair's own page. Its button opens a request form at the
  same address with `/interview` after it, and the request lands on that
  chair's own board. It has its own title, description and picture for
  shared links, and is in the main domain's page list for search engines.
  Nothing on the main site's own pages names or links to it.
- Old links keep working. When the name or the group changes, the earlier
  address leads on to the new one for good, and is never given to anyone
  else. The name kept for a free chair under the main domain (such as
  `jane-doe.ceo-advisory-group.com`) leads to their page. When a chair moves
  up, the page's address on the main domain leads on for good to their own.

- A chair who joins by a link from Chair outreach starts Free. "Add a chair
  site" asks for the level. Sites made before levels existed are
  Complimentary.
- A free chair sees "Your account" on Add-ons, with what a full account adds
  and **Ask about upgrading**. It emails the super admin, once a day at most,
  with replies going to the chair. No price is shown anywhere and the platform
  takes no payment: the super admin changes the level by hand.
- What a level allows is said in one file, `src/features/access/levels.ts`.
  A level changes through one function, `setAccountLevel`
  (`src/server/account-levels.ts`), so a payment service can be added later
  without touching anything else.

### Area pages

An area page lists the chairs in one place, on the main site, at a shorter
address than a chair's own:

```
ceo-advisory-group.com/of/ga/alpharetta
ceo-advisory-group.com/of/ga/alpharetta/chief-executive
```

Think of the directory board in the lobby of the building: the owner decides
whose name goes on it, and in what order.

- Only the super admin makes one, on **Areas** in the sidebar: choose the
  state, the city and, for a narrower page, the group type. Then put chairs on
  it, set their order, write its heading and opening, and tick Published.
- Nobody is ever added by itself, and a page with no chair cannot be
  published. A chair of any level can be on a page, as long as they have a
  page of their own for their name to lead to: a free chair's on the main
  site, a full account's at their own address.
- A chair who leaves the platform, or whose page goes, drops off by
  themselves. A page with nobody left on it is not shown.
- A published page is in the main site's page list for search engines, with
  its own title and description. "Link to the area pages from the main site's
  front page" adds a short list of them above the front page's footer. It
  starts off. Those links are what help a free chair's page rank: a page
  nothing links to is found by search engines but ranks poorly.
- The website still matches nobody to a chair. An area page is a list a
  visitor reads.

### The home site's board

The main site names no chair, so somebody has to pick up what people ask
there. Under **Requests with no chair** on All chair sites, the super admin
names one chair site as the **home site**. Until then nothing changes: the
main site keeps its own board.

Think of one post room with three trays, so the home site's own post is never
mixed with the rest. Its Guests & leads board gets three tabs:

| Tab | Who is on it | Worked like any other card |
| --- | --- | --- |
| Our group | People who asked on the home site's own pages, or were added by hand | Yes |
| General site | People who asked on the main site. They gave their city and state | Yes. The home site's team is emailed |
| Other chairs' pages | A copy of each request sent from a free chair's page, with the chair's name and where their group meets | No: a list to read. Nobody is emailed |

- A request on a free chair's page is that chair's: it lands on their own
  board and they are emailed, like any chair. The copy is extra. The form on
  such a page says the request goes to the chair and to CEO Advisory Group.
- Nobody is matched to a chair by the website. What happens to a person from
  the general site is still the owner's to decide.
- People already on a board stay there when the home site changes.

## Plans and billing

A chair pays for two kinds of thing, and nothing else: a **plan**, which
makes a free account a full one, and an **add-on**. Paying happens on
Stripe's own page. No card number ever reaches this platform.

Think of Stripe as the bank and this platform as the club that reads the
bank statement. The club never holds the money or the card. It keeps a
list of what is on offer, sends a member to the bank to pay, and then
believes only what the bank itself says: who is paid up, until when, and
who has stopped.

**What is on offer** is the super admin's, on **Plans & billing**
(`src/features/admin/billing/`):

- **Plans.** Add one by pasting the id of a price made in Stripe (it
  starts with `price_`). The platform asks Stripe what that price is
  before keeping it, so the amount shown is always Stripe's own and is
  never typed in here. Each plan has a name, a sentence, "Gives a full
  account", "On offer to chairs", and a tick for each add-on it includes.
  A price in Stripe never changes: to charge a different amount, make a
  new price in Stripe and add it as a plan, then take the old one off
  offer. Chairs already on the old one keep it.
- **Add-on prices.** An add-on with a price can be bought by itself. One
  with no price is listed only, with Ask about this, as before.
- **Chair accounts.** For each chair site: its level and who set it, what
  it pays for, and one choice per add-on, which comes before everything
  else: *As they pay for it*, *Included, at no cost*, or *Held back*.

**A chair's side** is the "Your account" card at the top of Add-ons
(`src/features/add-ons/UpgradeCard.tsx`). A free chair sees the plans on
offer with their prices and what each includes, and chooses one. A chair
with a plan sees its name, when the next payment is, and **Manage
billing**, which opens Stripe's own page for the card, the invoices and
cancelling. Only a chair, a co-chair or an assistant with Full access can
pay, signed in as themselves.

**How the account follows the payment** (`src/server/billing.ts`):

| What happens in Stripe | What the account does |
| --- | --- |
| A chair pays for a plan that gives a full account | A Free account becomes Paid, at once. The super admin is emailed |
| A chair pays for an add-on | The add-on shows "Added to your account". The level does not change |
| A payment fails, and Stripe is trying the card again | Nothing is taken away. The chair's screen says so |
| The chair cancels | The plan runs to the end of the time already paid for, and the screen says when it ends |
| The plan ends | The account becomes Free again. Everything the chair made is kept for the day they come back |

Two things a payment never does. It never gives a Complimentary account,
and it never takes away a level the super admin set by hand: only a level
a payment gave goes back to Free when the payment ends
(`sites.account_level_by`). And while a chair pays for a plan, their
account is never left on Free: to take a paying chair's full account
away, cancel the subscription in Stripe or detach it.

**A chair who paid another way** (an invoice, Authority Desk's own
checkout, a deal made by email) is tied to the platform by hand. On
Plans & billing, open their account and paste their Stripe subscription
id (`sub_...`) or customer id (`cus_...`) into **Attach**. The platform
asks Stripe for it, and from then on the account follows it like any
other. **Check with Stripe** asks again on the spot. **Detach** lets go
of a subscription here and changes nothing in Stripe. With no Stripe
record at all, set the level by hand on All chair sites and choose
*Included, at no cost* for each add-on.

Stripe tells the platform about changes at `/api/stripe/webhook`. Anyone
can post there, so nothing is believed that Stripe did not sign: the
request is checked against the endpoint's signing secret before anything
else, a message older than five minutes is refused, and each message is
acted on once. Even then the platform takes only the subscription's id
from the message and asks Stripe itself how things stand, because
messages can arrive late or out of order.

What this does not do yet: having an add-on is recorded and shown, and
the super admin is told, but nothing is switched on inside the add-on's
own product. Each add-on is still its own website.

Without the two Stripe keys nothing can be bought, and everything works
as it did before: the card shows Ask about upgrading, and levels are set
by hand.

## People and View as

The super admin has a People screen (`/admin/people`,
`src/features/admin/people/`): everyone who has signed in, apart from
super admins, with what each can open (chair, co-chair, assistant, Trusted
Advisor or event co-host, site by site) and a field to find one of them.
Somebody invited who has not set a password yet is not a person yet, so
they are not listed.

**View as** lets the super admin use the platform as one of those people,
to see exactly what that person sees: their landing screen, their menu,
their screens, and "not found" for everything they cannot open, the super
admin's own screens included. It is the only way the super admin reaches
a Trusted Advisor's own screen or a co-host's.

How it works (`src/server/auth/impersonation.ts`):

- The super admin stays signed in as themselves. Nothing is done in
  Clerk, and the other person is not signed in or out and is not told.
- Starting it stores one row in `impersonations` and puts a random token
  in a cookie that scripts cannot read. Only the token's hash is stored.
- On every request the sign-in layer checks that the row is still good:
  not stopped, not past its hour, started by the person really signed in,
  who is still a super admin, in this same sign-in. Then `getViewer`
  answers with the other person, so every page and action checks that
  person's access and never the super admin's. Signing out ends it.
- Nobody is viewed as a super admin.
- A bar across the top of every page says who is being viewed as, with
  Stop viewing as. The sidebar says "Viewing as" in place of "Signed in
  as".
- It holds for the whole browser, every tab: a tab still showing a super
  admin screen is refused until Stop is pressed.

It is full use, not look-only: what the super admin changes while viewing
as a person is changed for that person. The record keeps both names:
every line `recordAudit` writes then carries the person in
`actor_user_id` and the super admin in `impersonator_user_id`, and
starting and stopping are lines of their own (`view_as.started`,
`view_as.stopped`). To see what was done as other people:

```sql
select log.created_at, admin.email as super_admin, actor.email as viewed_as, log.action, log.target_type, log.target_id
from audit_log log
join users admin on admin.id = log.impersonator_user_id
left join users actor on actor.id = log.actor_user_id
order by log.created_at desc;
```

Three things stay the person's own. An invitation waiting for them is
left for them to accept, and so is an invitation to co-host an event. On
Profile & integrations, Change email and Change password are left out:
they open the account of whoever is really signed in.

## Get started

A chair or co-chair who accepts an invitation lands on Get started
(`/dashboard/<site>/get-started`, `src/features/onboarding/`): five short
steps, about fifteen minutes, that leave them with a profile, their
groups, a first meeting page and a front page in the design they chose.
There is no drawing for the screen: it is built from the dashboard's
shared parts, with the step list of "Getting set up" on Profile &
integrations.

| Step | What it asks | Where the answer is kept |
| --- | --- | --- |
| About you | Name, photo, title, company or practice name, phone, email, city, LinkedIn link, booking link, short bio. Only the name is needed | The chair's profile (`saveProfile`): the same fields as Profile & integrations |
| Your groups | Each group's name, its type, and who it is for | `groups` (`saveChairGroups`, the groups half of the Chair page screen's own Save): the list that screen edits |
| When and where you meet | The time zone, how the group usually meets, and a date for each group's next meeting | `sites.time_zone`; a draft meeting page for each date (`saveMeeting`), with the usual times and place; the usual meeting itself with the chair's progress |
| Your website | The front page's design, the footer line and address, and where the chair's own page lives | The front page's draft (`changeFrontPage`); the chair page (`saveChairPage`), which like its own screen is live on Save |
| Review and publish | Nothing new: what was entered, and what publishing would change for visitors | `publish` for the front page, `publishMeeting` for each page |

Nothing is kept twice. A step writes through the function its own screen
uses, so what a chair types here is what Profile & integrations, Chair
page, Group meeting pages and Front page show, and a change made there
shows here. The one table of its own, `chair_onboarding`, holds a chair's
progress (which steps are ticked off, and whether they finished or put it
aside) and the two things no other table has a place for: how the group
usually meets, and which meeting page each date made.

Each step saves on its own. Skip this step moves on and ticks nothing.
Finish later puts the whole set-up aside: nothing sends the chair there
again, and the link stays first in the menu until they finish. Only the
chair's name is needed to finish.

What reaches visitors, and when:

- Live on Save, as on their own screens: the profile, the groups, the
  chair page and the site's time zone.
- Waiting for Publish: the front page's design and footer, and every
  meeting page. The last step lists what Publish and finish will make
  live and offers Finish without publishing beside it. The list is sent
  back with the button, and only what was listed and is still there to
  publish is published (`loadPublishPlan`, `finishOnboarding`): nothing
  that began to wait after the screen was read.
- The front page is published from here only while the design and footer
  chosen here are all that is waiting. When other changes made on Front
  page are waiting too, perhaps another chair's unfinished work, it is
  left for that screen's own Publish, and the last step says so.
- A meeting page that is not ready stays a draft and says why.

A next-meeting date makes one draft meeting page, which the line then
follows: a changed date moves that page, and a corrected usual time or
place reaches it while it still holds the old one. A date that has
passed is refused. A page visitors can already see is moved on Group
meeting pages, never from here, and once a meeting's day is over its
line is free for the next date, which makes a page of its own.

How it starts and who it is for:

- `createInvitation` marks every chair's and co-chair's invitation
  (`meta.onboarding`). Accepting a marked invitation makes the chair's
  row, and `landingPath` sends them to Get started while it is in
  progress. So it follows Add a chair site, a chair's own join link and a
  co-chair invited on Team & access alike.
- A chair who was here before the screen existed has no row: nothing
  sends them there and the address is "not found". The first chair site,
  whose invitations the platform makes by hand, starts without it too. The
  migration marks the invitations somebody sent that were still waiting,
  so a chair invited earlier who signs in later does get it.
- Someone with more than one site is sent first to the one whose set-up
  is waiting for them (`membershipToSetUp`).
- It is each chair's own. A co-chair has a set-up of their own, with
  their own profile and groups; the time zone and the front page are the
  site's, so they find those as the chair left them. An assistant has no
  Get started, whatever screens they hold, and neither has the main site.
  The super admin reaches a chair's set-up through View as, as that
  chair, and can finish it for them.
- A step is shown only while its screen is switched on: Your groups needs
  Chair page, and When and where you meet needs Group meeting pages. The
  whole of it has a switch of its own, Get started, on All chair sites.
  Off, there is no link, the address is "not found", nobody is sent
  there and the server refuses every save.

To give a guided set-up to a chair who has none, or to start one again
from its first step (what they entered before is kept, since it lives on
their own screens):

```sql
insert into chair_onboarding (site_id, member_id)
select m.site_id, m.id from site_members m
join users u on u.id = m.user_id join sites s on s.id = m.site_id
where u.email = 'chair@example.com' and s.slug = 'their-site' and m.role in ('chair', 'co_chair')
on conflict (member_id) do update
set status = 'in_progress', completed_steps = '{}', completed_at = null, updated_at = now();
```

## Working with Insta Newsletter

Insta Newsletter is the owner's other product for Vistage chairs, listed
here on the Add-ons page. A chair who uses both should set up once. The
two products are being brought together in three stages; the first is
built.

**1. The same questions, in the same words (built).** A Vistage Chair's
set-up in Insta Newsletter opens with About you, Your group(s) and
Meeting logistics. Get started opens with the same three, in the same
order, and stores three of the shared choices with the very same values:
how often the group meets (`monthly`, `six_weeks`, `other`), which week
(`first` to `last`) and which day (`monday` to `friday`). The group types
are translated: the six both products have (Chief Executive, Key
Executive, Small Business, Trusted Advisor, Emerging Leader, Advancing
Leader) map one to one; Vistage Inside, and a type a chair typed, become
Other there and do not come back as what they were. So a chair meets one
set-up, twice at most, and never two different ones.

`src/features/onboarding/newsletter.ts` is the dictionary between the
two. `toNewsletterAnswers` takes what this platform knows about a chair
and says it in the answer keys of Insta Newsletter's Chair questionnaire;
`fromNewsletterAnswers` reads a set of those answers back into what Get
started asks. It is a pure module: it reads and sends nothing.

| This platform | Insta Newsletter answer |
| --- | --- |
| The chair's name, public email, phone, photo, LinkedIn link, short bio | `full_name`, `email`, `mobile_phone`, `headshot`, `linkedin_url`, `bio` |
| The site's own address | `website_url` |
| Each group: name and type; the chair's city and state | `groups[]`: `name`, `type`, `city`, `state`, each with a lasting `id` |
| The time zone, and the usual meeting from When and where you meet | `timezone`, `cadence`, `recurrence_ordinal`, `recurrence_weekday`, `recurrence_note`, `start_time`, `end_time`, `venue_name`, `venue_address` |
| Meeting pages still to come, with their speakers | `upcoming_speakers[]`: `date`, `name`, `topic`, a time or place of its own, `group`. Here a meeting page belongs to a type, so a meeting is sent once for each group of its type |
| The next published meeting page, where a guest asks for a seat | `guest_link` |
| Phone, email, LinkedIn link, booking link | `footer_phone`, `footer_email`, `footer_linkedin`, `footer_booking_link` |

`tests/unit/newsletter.test.ts` holds a copy of that questionnaire's keys,
field types and choices, taken from Insta Newsletter's Chair set-up at
seed version 8, and fails if the dictionary writes anything the
questionnaire would refuse. When the questionnaire changes there, refresh
the copy here.

**2. Passing the answers across (next; needs a small addition to Insta
Newsletter).** Insta Newsletter's API (`/v1`, with keys an account cuts
for itself, each with its own permissions) adds audiences and
subscribers and queues follow-up emails today; it has no way to read or
write set-up answers. The addition is two calls, each a thin wrapper over
what its own set-up screen already does:

- `GET /v1/setup`, with a new `setup:read` permission on the key: the
  account's answers and whether set-up is finished.
- `PUT /v1/setup`, with `setup:write`: answers to merge in, saved a step
  at a time through the same checks as the screen, filling only what the
  chair has not answered. It never finishes set-up for them: the last
  step there is a promise only the chair can make.

On this side, Insta Newsletter then becomes a fourth row under
Integrations (the catalogue row, a key tested with `GET /v1/me` before it
is saved, stored encrypted like every other key), behind an interface
with a stand-in like every outside service. Finishing Get started sends
the chair's answers to their newsletter; About you offers "Fill in from
my newsletter" to a chair who set that up first.

Three things the dictionary already says, which whatever carries the
answers must keep to:

- The answers are laid over the stored ones key by key, and each group
  over its own by id. Insta Newsletter saves a step by replacing all of
  it, so saved as whole steps they would clear what only the newsletter
  asks, such as a group's member count.
- A group keeps one id for life. A group that began in Insta Newsletter
  has an id of its own there, which must be kept beside the group here
  and sent back unchanged.
- The venue is a decision. Here a meeting's place stays off its page
  until the chair switches Location on; a newsletter prints it for every
  reader. The chair should be asked before a venue is sent.

**3. One invitation for both (later).** Insta Newsletter invitations can
already carry answers, which become the account's own when the chair
accepts. With a key shared by the two platforms, adding a chair site
here could also invite the chair there, answers filled in, so a new
chair types nothing twice and pastes no key. This stage has decisions
that are the owner's: which plan or trial such a chair starts on, and
that the two products may tell each other about a chair.

What works today with no change to either product: the answers a chair
gives are the same in both, so the second set-up goes quickly; a chair's
site address, booking link and next meeting page are what Insta
Newsletter asks for as its website, booking and guest links; and a Call
to action section on the front page can lead to the chair's newsletter
sign-up page.

## Guests & leads

Everyone who asks for something lands on one board per site
(`src/features/leads/`). `createLead` in `store.ts` is the one way a
person arrives, whichever page they came from; `notifyNewLead` then
emails the team. Speaker pages, events, Trusted Advisor introductions and
landing pages use the same two.

Each site has its own stages. One stage carries the "not a fit" flag, so
it can be renamed freely: people placed in it leave the board after the
site's number of days. Nothing runs in the background and nobody is
deleted: who still shows is worked out when the board is read, and people
who have left can be listed and brought back.

Cards move by dragging, with a mouse or a finger, and with the "Move to"
control on each card for the keyboard and screen readers.

A card and a person's own view show whichever answers the person gave: a
Trusted Advisor guest shows their profession and the industries they
serve where a chief executive shows employees and revenue, and their firm
is called a firm. The new-person email lists the same answers. Once
somebody on the board has a profession, a Profession filter joins Came
from and Group.

## Slack alerts

Email is how a team hears about somebody new. Slack is a second way, for
a site whose super admin switches on "Connect Slack" on All chair sites
(off for every site until then). With it off, the site's dashboard shows
nothing of Slack, its addresses answer "not found" and the server refuses
every Slack write (`src/features/slack/`).

A chair or co-chair connects one channel on Profile & integrations:

- **Connect Slack** goes to Slack's own screen, where the chair chooses
  the channel, and Slack sends them back with an incoming webhook for it
  (OAuth with the one bot scope `incoming-webhook`). This needs the
  platform's own Slack app: create it at api.slack.com, give it the bot
  scope `incoming-webhook` and the Redirect URL
  `https://<first address in APP_HOSTS>/integrations/slack/callback`, and
  set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET`. To let chairs outside
  your own workspace install it, turn on public distribution for the app
  in Slack.
- **Paste a webhook address** works without the app: the chair makes an
  incoming webhook in Slack and pastes its address. Only Slack's own
  `https://hooks.slack.com/services/...` addresses are taken.

Either way a first message is posted to the channel before anything is
kept: that is the test. The webhook address is a key, so it is stored
encrypted with the other keys (`site_integrations`, key `slack`), shown
only by its last four characters and only to a chair, co-chair or the
super admin, and never logged; connecting and disconnecting are in the
audit log. Disconnecting also asks Slack to revoke the app's access.
"Send a test message" posts again whenever the chair wants.

On Guests & leads, "Also post to Slack" sits beside "Email when someone
new arrives", with a box for each kind of arrival: guest requests, CEO
interview requests, event sign-ups and introduction requests, all ticked
to begin with. A post says who arrived, their company, the page they
came from (with the meeting's name and date for a group meeting page),
the group, and a link to their card on the board. It never carries a
phone number, an email address or anything typed into a message box: a
Slack channel is often shared more widely than an inbox. What a visitor
typed is written out so Slack cannot read it as a mention or a link.

`notifyNewLead` sends the email first and then posts, so Slack never
holds up or stops the email. A post Slack refuses, or that takes more
than five seconds, is logged and shown on the Slack card as "Last post
failed" with Slack's reason in plain words; the next post that goes
through clears it. Slack follows the email: a Trusted Advisor
introduction the page sends to the advisor alone is not posted either.

## Public forms

The guest request form, the CEO interview form, the form on a speaker
page, the event sign-up and "Request an introduction" on the Trusted
Advisors page are open to anyone, so each is checked on the server, carries a
hidden field that only a robot fills in, and is limited to five good
requests per address in ten minutes (`src/features/leads/protect.ts`).
There is no captcha. All work with scripts switched off.

"Book a CEO Interview" leads to `/interview`: a short form framed as an
information exchange, whose goal is a 15-minute call. Sending it makes a
lead, emails the team, and hands the visitor to the chair's booking link,
with their name and email filled in when that link is a Calendly one.
With Guests & leads switched off for a site there is no form: the button
goes straight to the booking link, or shows the number to call. The link
says where it was (`/interview?from=speaker-<page name>`,
`/interview?from=landing-<page name>`), and `interviewSource` looks the
speaker's name, or the landing page's industry, up on the server.

## Before you publish

Work through this list once, before the first publish, in this order.

1. **Secrets.** In Replit, Secrets (or your host's environment settings), add:

   | Secret | Needed | What it is |
   | --- | --- | --- |
   | `DATABASE_URL` | Yes | Set for you when the app has a Replit database |
   | `PLATFORM_ROOT_DOMAIN` | Yes | The main domain, such as `ceo-advisory-group.com` |
   | `APP_HOSTS` | Yes | The address for sign-in and dashboards, such as `app.ceo-advisory-group.com` |
   | `SUPER_ADMIN_EMAILS` | Yes | Your own email address. It is invited to the first chair site, becomes the super admin, and is emailed when somebody asks on the main site |
   | `SECRETS_ENCRYPTION_KEY` | Yes | Encrypts the keys chairs connect. Make one with `openssl rand -base64 32` and keep a copy somewhere safe: if it is lost, every stored key must be connected again |
   | `EDGE_SHARED_SECRET` | Yes | Shared with the Cloudflare Worker. Make one with `openssl rand -hex 32` |
   | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Yes | Clerk's production keys (step 2) |
   | `NEXT_PUBLIC_CLERK_SIGN_IN_URL` | Yes | `/sign-in` |
   | `SENDGRID_API_KEY` | Yes | The platform's SendGrid key (step 3). Without it, no email is sent |
   | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_CNAME_TARGET` | For chairs' own domains | Step 4 |
   | `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | Yes | Step 5 |
   | `HOSTING_ADDRESS_SITE` | Only until Cloudflare is set up | See below |
   | `FIRST_SITE_NAME`, `FIRST_SITE_SLUG` | No | The first chair site, made on the first publish |
   | `MAIN_SITE_NAME` | No | The main site's name, on the first publish. Left out, CEO Advisory Group |
   | `AI_ANTHROPIC_MODEL`, `AI_OPENAI_MODEL` | No | Which models draft landing pages |

   Never set `AUTH_PROVIDER=test` or `SERVICES_MODE=fake`: they are for the
   automated tests, and a published app refuses to start with either.

2. **Clerk.** In the Clerk dashboard, application "CEO Advisory Group
   Platform", create the production instance and add its DNS records for
   your domain. Copy the production keys (they start `pk_live_` and
   `sk_live_`) into Secrets. Sign-in is email and password, by invitation
   only. The test sign-in used on a developer's machine does not exist in
   production.
3. **SendGrid.** In SendGrid, Settings, Sender Authentication, authenticate
   your main domain and add the records it lists in Cloudflare, so mail from
   `noreply@` and `invitation@` your domain is delivered. In
   Settings, Tracking, leave **Subscription Tracking off**: Chair outreach
   puts its own unsubscribe link and header in every message, and a second
   link from SendGrid would confuse chairs.
4. **Cloudflare for SaaS and the Worker.** Follow
   [`worker/README.md`](worker/README.md): the Worker in front of the app,
   the fallback origin, and the API token for chairs' own domains.
5. **A storage bucket.** Make a private bucket in Cloudflare R2 (or AWS
   S3) and an access key for it, and add the `STORAGE_` Secrets. Without a
   bucket, uploads go to the app's own disk, and **every publish erases
   them**: photos, logos, PDFs and speakers' files would all be lost.
6. **Backups.** Replit's database keeps its own history; check in the
   Database tool that it is on, and how far back it goes. For more, run
   `pg_dump "$DATABASE_URL" > backup.sql` on a schedule and keep the file
   outside Replit. Keep `SECRETS_ENCRYPTION_KEY` with the backups: without
   it, the keys in a restored database cannot be read. Turn on versioning
   for the bucket.
7. **Time for AI drafts.** Drafting a landing page can take up to two
   minutes, in one request. Replit's documentation names no time limit for
   a request: after the first publish, generate one draft and see it
   arrive. (On Vercel a request may run five minutes by default, which is
   enough; but Vercel takes uploads of 4.5 MB at most, against the 25 MB a
   speaker's file may be, so publishing there would first need uploads to
   go straight to the bucket.)
8. **Publish**, then open `/api/health` (it answers `{"ok":true}`) and sign
   in with the `SUPER_ADMIN_EMAILS` address.

## Publish on Replit

1. In Replit, import this repository from GitHub.
2. Add a PostgreSQL database to the app from Replit's Database tool. Replit
   sets `DATABASE_URL` for you.
3. In Secrets, add the values listed in [`.env.example`](.env.example). The
   Clerk keys come from the Clerk dashboard, application "CEO Advisory Group
   Platform".
4. Publish. The settings in `.replit` build the app, bring the database up to
   date and start it. The first publish also creates the main site, the first chair site and
   invites the `SUPER_ADMIN_EMAILS` addresses to it as chairs.
5. Open the app's `replit.app` address and sign in.

Then connect it to Cloudflare by following [`worker/README.md`](worker/README.md).

### Seeing the website before Cloudflare is set up

The `replit.app` address is the app's own address: it serves sign-in and the
dashboards, not a chair's website. A chair's website answers on its own
address (its starter address or its own domain), and those reach the app only
through Cloudflare.

Until then, add the Secret `HOSTING_ADDRESS_SITE` with a site's slug (the
main site is `main`; the first chair site is `clarence-williams`). The
`replit.app` address then shows that site's
public pages: `/` is its front page, and its meeting, chair, interview and
legal pages work too. Sign-in stays at `/sign-in` and the dashboards at
`/dashboard`. Remove the Secret once chair sites have their own addresses.

Front page settings also has a Preview button, which shows the unpublished
version to anyone signed in who may edit it.

### Checking the route through Cloudflare

`/api/edge-check` reports which address the app saw, whether the request came
through the Worker with the right secret, and which site that address belongs
to. Open it on any hostname that points at the app.

## Services

| Piece | Choice |
| --- | --- |
| Code | GitHub |
| Hosting | Replit (Autoscale) |
| Sign-in | Clerk, email and password, by invitation only |
| Email | SendGrid |
| Domains and DNS | Cloudflare, with a Worker in front of the app |
| Database | PostgreSQL (Replit's built-in database) |
| Files | Any S3-compatible store: AWS S3 or Cloudflare R2 |
| AI landing pages | The chair's own Anthropic or OpenAI key, per site |
| Slack alerts | An incoming webhook per site, through the platform's Slack app or pasted by the chair |
| Payments | Stripe: Checkout for paying, the customer portal for cards and cancelling, one webhook. Prices are made in Stripe |
