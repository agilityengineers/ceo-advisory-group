# Account levels and addresses: the plan

Approved by the owner, and built through step 37. It replaces the last
part of the go-live step (moving the main domain) and changes three earlier
decisions, listed at the end. It was agreed in conversation with the owner.

## The picture

Think of ceo-advisory-group.com as an office building.

- **The lobby** is the general CEO Advisory Group site. It stays on
  ceo-advisory-group.com and names no chair.
- **A free chair has a desk in the lobby**: one page, at an address inside
  ceo-advisory-group.com. The sign on the street says CEO Advisory Group, and
  the page's standing in search engines is shared with the building.
- **A paid or complimentary chair has a suite with a street door**: an address
  of their own under ceo-advisory-group.com, and their own domain if they
  bring one.
- **Chair Dashboard** (chair-dashboard.com and chairdashboard.com) is where
  chairs learn about the platform and ask to join.

## Account levels

Each chair site has one level, set by the super admin on All chair sites.

| Level | Who | What they have |
| --- | --- | --- |
| Free | A chair who joins without paying | One page with its request form, at a path on ceo-advisory-group.com. In the dashboard: Get started, Profile, their page, Guests & leads, Add-ons, and "Ask about upgrading" |
| Paid | A chair who pays | An address of their own (a subdomain), up to three domains of their own, and every feature the super admin switches on |
| Complimentary | A chair the super admin gives a paid account to | The same as Paid. Only the record differs |

- A level is a ceiling over the feature switches. A feature shows when its
  switch is on and the level allows it, so moving a chair down a level loses
  none of their settings, and moving them back up brings everything back.
- One place in the code answers "may this account have this?". Payment can be
  added later by having it set the level: nothing else changes.
- No price is shown anywhere, and the platform takes no payment, until the
  owner asks for that step. "Ask about upgrading" emails the super admin.
- Chairs already on the platform start as Complimentary, so nothing they have
  changes. The owner's own site is Complimentary.

## Addresses

| Level | Address | Example |
| --- | --- | --- |
| Free | A path on the main domain, ending in the chair's name | `ceo-advisory-group.com/of/ga/alpharetta/chief-executive/jane-doe` |
| Paid, Complimentary: a person | Their name | `clarence-williams.ceo-advisory-group.com` |
| Paid, Complimentary: a group or city | A name they choose, held by the first to take it | `alpharetta.ceo-advisory-group.com` |
| Paid, Complimentary: their own domain | As built in step 29 | `your-domain.com` |

The formula for two chairs in one area:

- A free address always ends with the chair's name, so two chairs in one city
  and group type never clash. Two chairs with the same name in the same place:
  the second gets a number.
- A person's subdomain is their name. If it is taken, they add their city.
- A city or group subdomain belongs to the first site that takes it. Only the
  super admin can move it. A later chair in that city is offered the city
  with a word added, such as `alpharetta-key-executive`.
- A free chair's name is held for them as a subdomain, and leads to their
  page. It becomes their own address the day they move up.

When a level changes, old links keep working. Moving up, the path address
leads on for good to the chair's own address. Moving down, their subdomain
and domains lead on to their page on the main domain. Each page is listed by
search engines under one address only.

Every address has its own page title, description, picture for shared links,
and place in a page list for search engines. A free chair's page is in
ceo-advisory-group.com's own page list.

## Area pages

Shorter addresses, such as `ceo-advisory-group.com/of/ga/alpharetta` and
`.../of/ga/alpharetta/chief-executive`, can show the chairs in that area.

- Only the super admin makes one, chooses which chairs appear on it, and puts
  them in order. Nothing is added by itself, and an area the super admin has
  not made is "not found".
- A chair of any level can be shown. A paid chair's entry leads to their own
  address.
- The general site's front page can carry a section that links to the area
  pages, with a switch for the super admin.

These links are what help a free chair's page rank: a page nothing links to
is found by search engines but ranks poorly.

## Requests

The super admin names one chair site as the **home site**: the owner's. Its
Guests & leads board keeps three kinds of people apart, so the owner's own
area is never mixed with the rest.

| Tab | Who is on it |
| --- | --- |
| Our group | People who asked on the home site's own pages. As today |
| General site | People who asked on ceo-advisory-group.com with no chair. They give their city and state |
| Other chairs' pages | A copy of each request sent from a free chair's page, naming the chair, the city and the state |

- A request on a free chair's page lands on that chair's own board, and they
  are emailed, like any chair. The home site gets a copy to read, in its own
  tab, outside the home site's stages and counts.
- The form on a free chair's page says the request goes to the chair and to
  CEO Advisory Group.
- Nobody is matched to a chair by the website. The owner still decides what
  to do with a person from the general site.

## Build steps

| Step | What |
| --- | --- |
| 32 | Account levels: the level on each chair site, the one place that says what a level allows, the trimmed dashboard for a free chair, "Ask about upgrading" |
| 33 | A free chair's page: its address on the main domain, the page and its form, its search engine details, and where old links lead when a level changes |
| 34 | Names under the main domain for paid and complimentary chairs: a group or city name and one per chair, the formula above |
| 35 | Requests: the home site, the general site's requests, copies from free chairs' pages, and the three tabs |
| 36 | Area pages, the super admin's Areas screen, and the section on the general site's front page |
| 37 | Go live, revised: Chair Dashboard's two domains, then the owner's three addresses. The main domain does not move |

| 38 | Taking payment with Stripe, so a free chair can move up by themselves. Built: plans and add-ons on offer, checkout on Stripe's page, the account following Stripe, and the super admin's controls. See "Plans and billing" in the README |

## Earlier decisions this changes

| Decision | Was | Becomes |
| --- | --- | --- |
| Go live, last part | Move ceo-advisory-group.com to the owner's chair site | Dropped. The main domain keeps the general site. `npm run main-domain:move` is removed |
| Requests on the main site | A board of the main site's own, for the super admin | The home site's board, on its own tab |
| No list of chairs | Nothing on the main site names or lists a chair | Free chairs' pages live on the main domain, and area pages list chairs where the super admin makes them. Still nothing automatic |
| Starter address | Every chair has a subdomain from the start | A subdomain comes with a Paid or Complimentary account |
| No pricing, no billing | Firm | Replaced in step 38: a chair pays for a plan or an add-on through Stripe, and every amount shown is Stripe's own. Levels can still be set by hand |

## Settled by the owner

1. **Order in a free address.** State first: `/of/ga/alpharetta/...`.
2. **What a free chair can use in the dashboard.** Get started, Profile,
   their page, Guests & leads, Add-ons and "Ask about upgrading".
3. **Payment.** Stripe, as the last step, after everything else is done.
