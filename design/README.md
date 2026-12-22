# CEO Advisory Group front page — entire project

This project’s pages, files, and uploads as this browser tab had them at export.
Anything left out is listed below.

## Contents

### Front page

- `Main.dc.html` — Template 1 · Classic (original)
- `Modern.dc.html` — Template 2 · Modern
- `Midnight.dc.html` — Template 3 · Midnight
- `ModernCoChairs.dc.html` — Template 2 · Modern · Co-chairs
- `Dashboard.dc.html` — Dashboard · Front page settings (example)
- `TeamAccess.dc.html` — Dashboard · Team & access (example)

### Profile & integrations

- `ChairAdmin.dc.html` — Dashboard · Profile & integrations (example)

### Chair page

- `ChairPage.dc.html` — Chair page (example)
- `ChairPageSetup.dc.html` — Dashboard · Chair page (example)

### Group meeting pages

- `MeetingPage.dc.html` — Meeting page · Guest invitation (example)
- `MeetingSetup.dc.html` — Dashboard · New group meeting page (example)

### Events

- `EventPage.dc.html` — Event page (example)
- `EventSetup.dc.html` — Dashboard · New event (example)

### Speakers

- `SpeakerPage.dc.html` — Speaker page (example)
- `SpeakerSetup.dc.html` — Dashboard · Speakers (example)
- `Speakers.dc.html` — Speakers list (example)
- `SpeakerAccess.dc.html` — What a speaker sees (example)

### Trusted Advisors

- `TrustedAdvisors.dc.html` — Trusted Advisors page (example)
- `AdvisorProfile.dc.html` — Trusted Advisor profile (example)
- `AdvisorsSetup.dc.html` — Dashboard · Trusted Advisors (example)
- `AdvisorSignIn.dc.html` — Trusted Advisor sign-in (example)
- `AdvisorDashboard.dc.html` — Trusted Advisor dashboard (example)

### Landing pages

- `LandingPage.dc.html` — Industry landing page (example)
- `LandingSetup.dc.html` — Dashboard · AI landing pages (example)

### Guests & leads

- `GuestsLeads.dc.html` — Dashboard · Guests & leads (example)

### Add-ons

- `AddOns.dc.html` — Dashboard · Add-ons (example)

### Super admin

- `SuperAdmin.dc.html` — Super admin · Feature access (example)
- `ChairOutreach.dc.html` — Super admin · Chair outreach (example)

### Dashboards

- `DashboardLanding.dc.html` — Chair Dashboard · Landing page, solid colors
- `DashboardLandingPictures.dc.html` — Chair Dashboard · Landing page, background pictures on
- `SuperAdminDashboards.dc.html` — Super admin · Dashboards, Landing page (example)
- `SuperAdminInviteForm.dc.html` — Super admin · Dashboards, Invitation form (example)
- `SuperAdminRequests.dc.html` — Super admin · Dashboards, Requests (example)

These five were added by hand after the export, from the Chair Dashboard
canvas. `docs/chair-dashboard-brief.md` holds the rules they cannot show.

### Other files

- `canvas.json` — the canvas: its pages, where each artboard sits, its notes and shapes
- `assets/` — files uploaded to the design (images, fonts, media)
- `_runtime/` — what runs the pages in a browser; not part of the design

## Uploaded files

Images, fonts and media uploaded to the design are written once each under
`assets/` — 28 in this folder — and the exported files refer to them there. A
reference a script puts together while the page runs (for example
`"/_blob/" + id`) is not rewritten and does not load from this folder.

A page in a subfolder may not show an upload that reaches it through a script, a data
file or an imported component, because those files link to `assets/` from a different folder.

## Viewing

To view a page, start a local web server in this folder (for example `python3 -I -m http.server`), then open an artboard’s `.dc.html` file through it. Opening the file directly may not work, because some browsers block its scripts.

## Left out of this export

The export never includes hidden files (files whose names start with a dot) or
files the editor keeps for its own use.
