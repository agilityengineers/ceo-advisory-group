# Go live: Chair Dashboard and the main domain

This is the running order for the day you open the doors. Think of it as
opening a shop on a new street before you move the sign from the old one:
Chair Dashboard comes first, on addresses nobody uses yet, and the main
domain moves last. Every part can be undone, and you can stop after any of
them.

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
- [ ] You have decided what becomes of the main site (part 4).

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

## 4. Move the main domain to your chair site

> **Dropped. Do not run this part.** The owner has since decided that
> ceo-advisory-group.com keeps the general site. See
> [`account-levels-plan.md`](account-levels-plan.md). This part and its
> command are removed in step 37.

Do this last, on a day when nobody is about to receive a mailing that names
the main domain.

**Decide first what becomes of the main site.** It keeps its front page and
its Guests & leads board, at `main.ceo-advisory-group.com`. These things
change for visitors to ceo-advisory-group.com:

- They see your chair site, with your name, and ask for an interview with
  you. The form no longer asks for their city and state, and the request
  lands on your own board, not the main site's.
- People from other areas have no door of their own unless you share the main
  site's new address.
- "Contact Us" on the platform's own Terms and Privacy pages leads to your
  chair site's contact page.

`PLATFORM_ROOT_DOMAIN` stays exactly as it is: every chair's starter address
is made from it.

- [ ] Your chair site's front page is published as you want it seen.
- [ ] In Replit's shell, see what would happen. This changes nothing:

```bash
npm run main-domain:move -- clarence-williams
```

- [ ] Make the change:

```bash
npm run main-domain:move -- clarence-williams --go
```

- [ ] If the main domain and `www` still show the old website, take away the
      two Worker routes set to None (`worker/README.md`), so they reach the
      app.
- [ ] After half a minute, open ceo-advisory-group.com and its `www` form:
      your chair site. `clarence-williams.ceo-advisory-group.com` still works
      and names the main domain as its real address.
- [ ] Open another chair's site, and one page of yours from a link you shared
      before.
- [ ] Send yourself one CEO interview request, and see it on your board.

To undo:

```bash
npm run main-domain:move -- --back --go
```

The script moves the two names together or not at all. It refuses a site
that is suspended, has no published front page, or has no room for another
domain. Both moves are written to the audit log.

## After the day

- [ ] In the README, mark step 30 done, and bring "The main site" up to date.
- [ ] In `AGENTS.md`, bring the "Main domain" and "Requests on the main site"
      decisions up to date with what you decided in part 4.
- [ ] Submit the page list of chair-dashboard.com and of
      ceo-advisory-group.com in Google Search Console.
