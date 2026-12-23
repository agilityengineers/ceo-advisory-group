# Chair Dashboard build brief

> **Since this brief was written:** the owner decided that ceo-advisory-group.com keeps the general site and does not become his own chair site. Where this brief says otherwise, [`account-levels-plan.md`](account-levels-plan.md) and [`go-live.md`](go-live.md) are the ones to follow.

Dec 22, 2026 · Clarence Williams

## What we are building

Chair Dashboard is a public landing page and invitation request flow for the existing platform in `agilityengineers/ceo-advisory-group`, served at chair-dashboard.com, with super admin screens to manage it. It adds to the platform; it replaces nothing a chair uses today.

The platform is positioned as an independent, “human driven, AI powered” platform for building authority, managing outreach and running marketing. The public landing page never names Vistage.

In scope:

- The Chair Dashboard landing page, with a draft, a preview and a publish step.
- An invitation request form whose questions the super admin controls.
- A requests list that feeds the existing chair invitation flow.
- A super admin area, Dashboards, that holds the above.
- One main address per dashboard, with search engine settings.
- The groundwork for a chair to hold up to three domains, switched off by default.

Out of scope for now:

- Executive, Expert and Speaker Dashboard. Their domains stay unconnected.
- Any role other than chair. Build so a role can be added later as its own module with its own features, and do not build that module.
- Pricing or payment of any kind.

## Decisions already made

These are settled by the owner, Clarence Williams. Do not reopen them.

| Topic | Decision |
| --- | --- |
| Positioning | Independent platform. No mention of Vistage on the landing page. No claim that it runs a chair’s whole practice. |
| Headline | “Build your authority. Grow your group.” with the badge “For chairs · Human driven, AI powered”. |
| Footer | “© \[year\] CEO Advisory Group \| an Agility Engineers, LLC Platform”. The year fills itself in. |
| Main address | chair-dashboard.com. chairdashboard.com forwards to it for good. |
| Other dashboard domains | executive-dashboard.com, expert-dashboard.com and speaker-dashboard.com stay unconnected until each has its own page. |
| ceo-advisory-group.com | Becomes Clarence’s own chair site once chair-dashboard.com is live. |
| A chair’s addresses | Public site on the chair’s main domain. Sign-in and dashboard at `app.` on that domain. |
| Dashboard name | Comes from the address the visitor arrives on, and is printed beside the logo everywhere, including the invitation panel. |
| Invitation form | Always asks name, company name, email and phone. Every other question is set by the super admin per dashboard. |
| Group types | All seven meeting types plus Other are offered to start with. The super admin switches them off or adds more. |
| Background pictures | Dark sections are solid colors by default. The super admin can switch a picture on per section. |
| Suite flow | Six numbered steps joined by arrows: The Authority Desk, this dashboard, Call Flow Tracker, Smart Scheduler, Premium Leads, Insta-Newsletter. |
| Outreach | Chairs only for now. |
| Guests & leads | One board per chair account, whatever number of domains it has. |

## Where this brief changes earlier decisions

`AGENTS.md` records the owner's earlier decisions. Three of them change with this work. Where the two disagree, this brief is the newer word, and the step that builds each change also updates the table in `AGENTS.md`. Until that step is built, the code and `AGENTS.md` stand as they are.

| Earlier decision in `AGENTS.md` | What changes |
| --- | --- |
| Main domain: ceo-advisory-group.com shows a generic site that names no chair. | Chair Dashboard at chair-dashboard.com becomes the platform's front door. ceo-advisory-group.com later becomes the owner's own chair site. This is the last step, and it needs the owner's go-ahead on the day. |
| Many domains on one app: sign-in and dashboards live on the app host only; chair domains are public only. | A chair signs in at `app.` on their own domain. This touches the sign-in layer and Clerk, so verify it first and make no change in the owner's Clerk account until asked. |
| A site has a starter address and can connect a domain of its own. | A chair account can hold up to three domains, behind two switches that start off. |

Nothing else in `AGENTS.md` changes. In particular: no pricing, no chair directory, nothing on a public page that names a group by its internal name, every feature behind a switch, and tests that never call a real service.

## What the repo already has, and must be reused

Each new part leans on something the platform already does. Build on these; do not make a second version of any of them.

| New part | Reuse this | Where it lives |
| --- | --- | --- |
| Landing page draft, preview, publish | The front page’s draft and published copies | `src/features/front-page/` |
| Top-of-page wording | Hero wording: small heading, headline, opening paragraph | Front page settings |
| Sections on or off, and their order | The front page Sections list | Front page settings |
| Background pictures | The pictures the front page templates already use | `design/assets/`, `public/brand/` |
| Suite steps | The Add-ons list: name, description, logo, link | `src/features/add-ons/`, `add_ons` table |
| Group types | The meeting types | `src/features/programs/programs.data.ts` |
| Sending an invitation | Chair outreach, its Invited and Joined stages, and its join link | `src/features/admin/outreach/`, `/outreach/join/<token>` |
| Making the chair’s site | The same function “Add a chair site” uses | `src/server/chair-sites.ts` |
| Public form protection | Hidden robot field and the five-in-ten-minutes limit | `src/features/leads/protect.ts` |
| New request email | The super admin addresses, from the no-reply address | `SUPER_ADMIN_EMAILS` |
| New request Slack alert | The Slack alerts Guests & leads already sends | `src/features/slack/` |
| Forwarding an address for good | The 301 handling in the request proxy | `src/proxy.ts`, `src/server/tenancy/host.ts` |
| Page list and robots file per site | Each site already answers its own | `src/features/front-page/sitemap.ts` |
| Feature switches | Every feature has a switch per site | `src/features/access/registry.ts` |

The project rules in `AGENTS.md` and the README apply in full: plain wording, placeholder text in square brackets, WCAG AA, phone widths, a switch for every feature, and tests that never call a real service.

## What is new

Four things do not exist in the repo today. Table and column names below are suggestions; follow the repo’s naming.

**1. A dashboard record.** The platform knows one main domain and one main site (`kind = 'main'`). It needs a record per dashboard instead:

- name (“Chair Dashboard”), who it is made for, and the role it serves (“chair”)
- its addresses, one marked main
- its landing page, kept twice as a draft and a published copy
- its search engine settings
- its invitation questions

Only Chair Dashboard is created. The record is what makes a later Speaker Dashboard a new row plus its own role module, not a rewrite.

**2. The landing page.** A public page served on the dashboard’s main address. Its sections are What you get, How it works, Your domain, The suite and Ask for your invitation. The last is always on. Each dark section has its own background picture switch, off by default.

**3. The invitation form and its questions.** Four questions are fixed: name, company name, email, phone. The rest are rows the super admin adds, edits, reorders, marks “Must answer” and switches on or off. Kinds of answer: short answer, long answer, yes or no, choose one, tick all that apply, each with an optional “Other” box. Chair Dashboard starts with:

1. Your domain, if you have one
2. Area you serve
3. What type of group do you have? (tick all that apply, choices from Group types)
4. Do you have more than one group?
5. Do you have a co-chair?

Group types start from the platform’s meeting types, each with a “name visitors see” so the public form never names the organization. The super admin can add types that are not meeting types. Changing a question never changes a request already sent, so store each request’s answers with the wording as asked.

**4. Requests.** Each sent form is a request with a stage: New, Invited, Joined or Not now. “Send invitation” adds the person to Chair outreach at Invited and sends the usual join link. From there the existing flow runs unchanged. Nothing is sent until the super admin presses the button. A new request emails the super admin and can send a Slack alert.

## Domains and search engines

The rule for every address on the platform: each page is listed under one address only. A dashboard’s spare addresses forward there for good. A chair’s extra addresses keep working and name the main one as the real address. That keeps Chair Dashboard and each chair’s site from competing with copies of themselves.

| Address | What it shows | Search engines |
| --- | --- | --- |
| chair-dashboard.com | The Chair Dashboard landing page | Listed here, with its own page list and robots file, once published |
| chairdashboard.com | Nothing of its own | Forwards for good (301) to chair-dashboard.com |
| executive-, expert-, speaker-dashboard.com | Not connected | Nothing served |
| ceo-advisory-group.com | Today the platform’s main site; later Clarence’s own chair site | Listed as that chair site |
| A chair’s main domain | That chair’s public site | Listed under the chair’s domain, separately from everything else |
| `app.` on a chair’s domain | Sign-in and the dashboard | Never listed |
| A chair’s starter address | See the next section | See the next section |

What this needs in the build:

- The request proxy resolves a host to a dashboard as well as to a site.
- A dashboard’s landing page states its main address as its canonical address, in full, and its page list and robots file are answered on that address only.
- A draft, a preview, and any page behind sign-in tell search engines not to list them.
- “Let search engines list this page” stays off until the page is published and its main address is connected.
- Each dashboard has its own page title, description and picture for shared links, edited on the Dashboards screen.
- Wording differs per dashboard. Two dashboards with near-identical pages would compete with each other in search, so a new dashboard never starts as a published copy of another.

Hosting: the repo publishes on Replit behind Cloudflare. Each new address is added in Cloudflare first, then on the Dashboards screen. Which address is main is data in the app, not a Replit setting, so it is one place to change.

## Chairs with more than one domain

The common case is one chair, one domain, one site, and that stays the default. A chair account can hold up to three domains when the super admin allows it, for example one per co-chair plus one they share, or a personal domain beside the practice’s.

How it works:

- **Default: one site.** Every domain on the account shows the same site. All of them keep working. One is marked main, and every page names the main domain as its real address, so search engines list one copy.
- **Option: different pages per domain.** The chair chooses, per domain, what it shows: the whole site, or that chair’s own page with their background. A domain that shows its own pages is listed in search on its own.
- **One page, one address.** A page shown on one domain is linked from the others, never copied onto them.
- **One look.** All domains on an account share the same logo, photos, template and colors.
- **One board.** Requests from every domain land on the account’s single Guests & leads board, each marked with the domain it came from.
- **One sign-in.** Nobody signs in twice to manage a second domain.

Switches, all off by default, on All chair sites:

| Switch | What it allows |
| --- | --- |
| More than one domain | The chair can add a second and third domain. |
| Different pages per domain | The chair can choose what each domain shows. |

The starter address, such as `name.ceo-advisory-group.com`, keeps working after a chair connects their own domain. It counts as one of the account’s addresses and follows the same rule: it shows the same site and names the main domain as the real address, unless the chair sets it to show its own pages.

Build the data model for this now, since it changes how a host maps to a site. Build the chair-facing screens for it last, behind the two switches.

## Design files and screens

The five designs are in `design/`, under the Dashboards page of `design/canvas.json`. They were drawn on the canvas [Chair Dashboard landing page](https://claude.ai/code/artifact/a4b745b1-511d-4be3-be70-2103ca7d92b1) and copied in by hand, so a later change on the canvas has to be copied again.

| File | What it shows |
| --- | --- |
| `DashboardLanding.dc.html` | The landing page with solid colors. Its Audience setting stands in for “the address the visitor arrived on”. |
| `DashboardLandingPictures.dc.html` | The same page with background pictures switched on. |
| `SuperAdminDashboards.dc.html` | Super admin, Dashboards: the list, name and addresses, top-of-page wording, search engines, sections, background pictures, the suite. |
| `SuperAdminInviteForm.dc.html` | Super admin, Dashboards, Invitation form: fixed questions, this dashboard’s questions, Group types. |
| `SuperAdminRequests.dc.html` | Super admin, Dashboards, Requests: stages, the list, how a new request is announced. |

Notes on the designs:

- Dashboards is a new link under “Super admin only” in the sidebar, below Chair outreach.
- The three background pictures and the CEO Advisory Group logo were already in `design/assets/`.
- The dashboard logo is new: `design/assets/dashboard-logo.png` for light backgrounds and `design/assets/dashboard-logo-white.png` for dark ones.
- Only the Chair wording is approved. The Executive, Expert and Speaker wording in `DashboardLanding.dc.html` is placeholder and is not built.
- The suite flow uses arrow icons between steps. That is intended, and is not the “no arrows in wording” rule.
- Not drawn yet: the chair-facing screen for a second and third domain.

## Build order

Each step is one pull request that passes `npm run check` and the browser tests, and each sits behind a switch so `main` stays safe to publish. Add the steps to the README’s “Where the build stands” table.

1. **Designs into the repo.** Done: the five design files, the two logos and this brief are in the repo. No code changed.
2. **Plan, in writing.** Read the README, `AGENTS.md` and this brief. Write the plan as new rows in the build table, with the data model, and stop for the owner’s review.
3. **Dashboards and addresses.** The dashboard record, its addresses with one marked main, host lookup in the proxy, and forwarding for spare addresses. Seed Chair Dashboard. Nothing public yet.
4. **The landing page.** Draft, preview and publish; the five sections; top-of-page wording; section switches and order; background pictures; the suite steps read from Add-ons. Add Smart Scheduler to Add-ons.
5. **Search engines.** Canonical address, page title, description, shared-link picture, page list and robots file on the main address, and the “let search engines list this page” switch.
6. **The invitation form.** Fixed questions, per-dashboard questions, Group types from the meeting types, and the public form with the existing robot field and limit.
7. **Requests.** The requests list and stages, “Send invitation” into Chair outreach, the email and Slack notices, the thank-you message.
8. **Super admin screens.** The Dashboards link and its three tabs, matching the drawings.
9. **More than one domain per chair.** The data model lands with step 3. The two switches and the chair-facing screens come here, after that screen is drawn.
10. **Go live.** Connect chair-dashboard.com in Cloudflare, publish on Replit, send a test request and invitation end to end, then connect chairdashboard.com. Move ceo-advisory-group.com to Clarence’s own chair site last.

Steps 6 and 7 can be built before step 5 if that suits the work. Step 10 changes what the public sees and needs the owner’s go-ahead on the day.

## Things to verify, and open items

This brief was written from a partial read of the repo: the README, `AGENTS.md`, the design files and parts of the proxy and admin code. Confirm each point below in the code before relying on it.

To verify in the repo:

- [ ] How the proxy maps a host to a site today, and what changes when a host can also map to a dashboard.
- [ ] How a site’s pages state their canonical address today. The page code sets a path only; confirm which host it resolves against when a site has a starter address and its own domain.
- [ ] Whether `app.` on a chair’s domain is supported today. The README describes starter addresses and a chair’s own domain, and does not describe an `app.` address.
- [ ] How Chair outreach rows are created, so “Send invitation” can add one at Invited without a second path.
- [ ] That moving the main site off ceo-advisory-group.com does not break `ensureMainSite` or the earlier redirects described under “The main site”.

To verify outside the repo:

- [ ] Clerk sign-in across several root domains. A production Clerk instance is tied to one domain and others are added as satellite domains; check Clerk’s current documentation and plan limits before committing to the design.
- [ ] Cloudflare for SaaS custom hostname limits for dashboard addresses and for chairs with three domains.
- [ ] SendGrid sender set-up for mail sent in the Chair Dashboard name.

Open items for the owner:

- [ ] Wording still to approve on the landing page: “By invitation. No pricing page, no credit card.”, the three “what happens next” steps, and the search engine description.
- [ ] Whether the “Trusted Advisors” feature card keeps that name on the public page.
- [ ] One background picture switch per section, as drawn, or one switch for the whole page.
- [ ] The chair-facing screen for a second and third domain needs drawing before step 9.
- [ ] Terms and Privacy pages for chair-dashboard.com: reuse the platform’s or write new ones.

## How to start in Claude Code

Work on a branch, never on `main`, named as `AGENTS.md` asks.

A first message that fits:

```markdown
Read README.md, AGENTS.md and docs/chair-dashboard-brief.md, then the five
new files in design/ (DashboardLanding, DashboardLandingPictures,
SuperAdminDashboards, SuperAdminInviteForm, SuperAdminRequests).

Do not write code yet. First:
1. Check every item under "To verify in the repo" in the brief and tell me
   what you found, with file paths.
2. Propose the data model for dashboards, their addresses, invitation
   questions and requests, and for a chair account with up to three domains.
3. Add the build steps as new rows in the README's "Where the build stands"
   table.

Stop there and wait for my review.
```

After the plan is approved, ask for one build step per session, in the order above, each as its own pull request. Review each on a preview before merging, and let Replit pull from GitHub only after the merge.
