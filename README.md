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
| 16 | Chairs and articles on landing pages: each chair in a round photo that leads to their own page, two co-chairs together or side by side in the order they choose, and an articles section at the bottom that starts switched off | Done. Tested with stand-ins only |
| 15 | Landing pages that know their meeting: the meeting's speaker read from the speaker pages, wording written for the meeting, questions for the chair before a draft, and a sitemap and page description for search engines | Done. Tested with stand-ins only. Not built yet: promoting an event, choosing which chair a page shows, and the Classic look |

## How it is put together

```
design/        the 28 design files and assets, kept as reference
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

## The main site

The platform has one site of its own, on the main domain
(`ceo-advisory-group.com` and its `www` form). It names no chair, and
nothing on it leads to a chair or to a list of chairs: there is no such
list anywhere. Where a chair's site prints the chair's name, bio, phone
number and links, it prints "Group Facilitators, Vistage Chairs" and the
words two chairs share, and "More Information About Vistage" leads to
vistage.com. It is a row in `sites` like any other, marked
`kind = 'main'` (there can be only one), so its front page is edited,
previewed and published on the same Front page screen. It is not a chair
site: All chair sites leaves it out, and only its front page and its
Guests & leads board are switched on. The super admin reaches it from
Main site in the sidebar.

Each chair keeps a site of their own on its starter address, such as
`clarence-williams.ceo-advisory-group.com`.

"Book a CEO Interview" on the main site is the same short form with two
more questions: the city the person is in, and their state, from a list
of the fifty states and the District of Columbia. Both are needed. A
chair's own form asks for neither. Nobody's calendar comes next: the
person is told CEO Advisory Group will be in touch to introduce them to a
Vistage Chair in their area, lands on the main site's Guests & leads
board with their city and state, and the `SUPER_ADMIN_EMAILS` addresses
are emailed.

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
link to the add-on's own site, and Ask about this. An add-on is sold
outside the platform; nothing here has a price. The list is the
platform's own data (`add_ons`), not a site's: the super admin edits it
on Chair outreach, and a chair's page reads it through the narrow
functions in `src/server/add-ons.ts`. The four the platform starts with
are seeded once (`catalogue.data.ts`) and never overwritten.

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
   `noreply@`, `invite@` and `chair-invite@` your domain is delivered. In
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
