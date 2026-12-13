---
name: Main site names no chair
description: The main domain shows a generic site with no chair on it; the owner's chair site is on its own starter address.
---

The main domain (ceo-advisory-group.com and www) belongs to the platform's own site (`sites.kind = 'main'`, slug `main`), not to the owner's chair site. Its pages must never name one chair: no name, bio, phone number, booking link, LinkedIn or chair page. The owner's own chair site stays at `clarence-williams.<root domain>`, where he is a Vistage chair and his public and reply address is his Vistage one.

Somebody who asks for a CEO interview on the main site lands on the main site's Guests & leads board, and the super admin chooses the chair they go to (Send to a chair). Chairs are listed one step down, on Meet the chairs (`/chairs`).

**Why:** the user asked: a visitor to the main page should not see his own group or his name until they dig down, and requests there go to the super admin to assign.

**How to apply:** Do not attach the main domain or www to a chair's site, and do not show a chair on the main site's front page. Keep `HOSTING_ADDRESS_SITE = "main"` so the workspace preview shows the main site. See "The main site" in README.md and the rules in AGENTS.md.
