---
name: Main site names no chair
description: The main domain shows a generic site with no chair and no list of chairs; its requests go to the super admin, who follows up by hand.
---

The main domain (ceo-advisory-group.com and www) belongs to the platform's own site (`sites.kind = 'main'`, slug `main`), not to the owner's chair site. Its pages must never name one chair: no name, bio, phone number, booking link, LinkedIn or chair page. There is no list of chairs anywhere, and nothing on the main site links to a chair. The owner's own chair site stays at `clarence-williams.<root domain>`, where he is a Vistage chair and his public and reply address is his Vistage one.

Somebody who asks for a CEO interview on the main site gives their city and state (a list of US states) and lands on the main site's Guests & leads board. The super admin is emailed, gets in touch personally, and introduces the person to a chair in their area or submits them on Vistage's own site. The website does none of this automatically and tells no chair. "Send to a chair" is built but switched off (`send_to_chair`), with no control in the dashboard.

**Why:** the user asked, twice and firmly: a visitor to the main page should not see his own group or any chair; he does not want a list of chairs; and matching a person to a chair is his own work, not the website's. He likes Send to a chair but said it is not ready and must be off by default.

**How to apply:** Do not attach the main domain or www to a chair's site. Do not show a chair, a chair directory or a "find a chair" page on the main site. Do not switch Send to a chair on, or add a control for it, unless the user asks. Keep `HOSTING_ADDRESS_SITE = "main"` so the workspace preview shows the main site. See "The main site" in README.md and the rules in AGENTS.md.
