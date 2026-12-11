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
| 6 | Group meeting pages, Guests & leads | Next |
| 7 to 12 | Speakers through launch | To come |

Screens that are not built yet show a short "being built" notice. Their
access rules are already enforced.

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
its starter address, for example `http://clarence.localhost:3000` when
`PLATFORM_ROOT_DOMAIN=localhost`.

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

## The front page

Each site has one set of front page settings, kept twice: the draft a chair
is working on and the published copy visitors see
(`src/features/front-page/`). Every control on Front page settings saves into
the draft; Preview shows the draft at `/preview/<site>` on the app's own
address, behind sign-in; Publish changes copies the draft over the published
copy. The three templates are `templates/Classic.tsx` (the original page,
kept exactly as drawn) and `templates/Modern.tsx` (Modern and Midnight are
one design with two sets of colours).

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

## Publish on Replit

1. In Replit, import this repository from GitHub.
2. Add a PostgreSQL database to the app from Replit's Database tool. Replit
   sets `DATABASE_URL` for you.
3. In Secrets, add the values listed in [`.env.example`](.env.example). The
   Clerk keys come from the Clerk dashboard, application "CEO Advisory Group
   Platform".
4. Publish. The settings in `.replit` build the app, bring the database up to
   date and start it. The first publish also creates the first site and
   invites the `SUPER_ADMIN_EMAILS` addresses to it as chairs.
5. Open the app's `replit.app` address and sign in.

Then connect it to Cloudflare by following [`worker/README.md`](worker/README.md).

### Seeing the website before Cloudflare is set up

The `replit.app` address is the app's own address: it serves sign-in and the
dashboards, not a chair's website. A chair's website answers on its own
address (its starter address or its own domain), and those reach the app only
through Cloudflare.

Until then, add the Secret `HOSTING_ADDRESS_SITE` with a site's slug (the
first site is `clarence`). The `replit.app` address then shows that site's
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
