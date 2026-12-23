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
      `chair-invite@` reaches an inbox, not the spam folder.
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

## After the day

- [ ] Submit the page lists (`/sitemap.xml`) of chair-dashboard.com,
      ceo-advisory-group.com and alpharetta.ceo-advisory-group.com in Google
      Search Console.
- [ ] Read the Chair Dashboard landing page once more. It says a chair's site
      is live at `your-name.ceo-advisory-group.com`, which is now true of a
      full account only: a free chair starts with one page.
