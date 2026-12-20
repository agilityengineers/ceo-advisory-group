CREATE TABLE "industries" (
	"name" text PRIMARY KEY NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "programs" ADD COLUMN "guest_form" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "profession" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "industries" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "ideal_client" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "referred_by" text;
--> statement-breakpoint
-- The industry list is the platform's own: it is read and kept only
-- through the platform's door, never a site's, an event's or an advisor's.
REVOKE ALL ON industries FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON industries FROM app_site, app_event, app_advisor;
--> statement-breakpoint
-- The list a platform starts with. The super admin can change it on All chair sites.
INSERT INTO industries (name, sort) VALUES
  ('Agriculture', 0),
  ('Construction', 1),
  ('Distribution and wholesale', 2),
  ('Education', 3),
  ('Energy and utilities', 4),
  ('Financial services', 5),
  ('Government and public sector', 6),
  ('Healthcare', 7),
  ('Hospitality and food service', 8),
  ('Manufacturing', 9),
  ('Media and entertainment', 10),
  ('Nonprofit', 11),
  ('Professional services', 12),
  ('Real estate', 13),
  ('Retail and consumer goods', 14),
  ('Technology and software', 15),
  ('Transportation and logistics', 16)
ON CONFLICT (name) DO NOTHING;
--> statement-breakpoint
-- Every program keeps the guest form it had: the six drawn fields ticked.
UPDATE programs
SET guest_form = '{"ask": {"phone": true, "company": true, "title": true, "employees": true, "revenue": true, "profession": false, "industries": false, "idealClient": false, "referredBy": false, "message": true}, "firm": false}'::jsonb
WHERE guest_form = '{}'::jsonb AND id <> 'ta';
--> statement-breakpoint
-- Trusted Advisor groups are for leaders of professional service firms:
-- their profession and the industries they serve matter more than size.
UPDATE programs
SET guest_form = '{"ask": {"phone": true, "company": true, "title": true, "employees": false, "revenue": false, "profession": true, "industries": true, "idealClient": true, "referredBy": true, "message": true}, "firm": true}'::jsonb,
    ask_revenue = true
WHERE id = 'ta';
--> statement-breakpoint
-- A Trusted Advisor page could not ask for annual revenue until now. Its
-- chair can now tick it, so a page that had it ticked (and never showed
-- it) has it unticked: no page visitors see changes.
UPDATE meeting_pages
SET draft = jsonb_set(draft, '{ask,revenue}', 'false'::jsonb)
WHERE draft->>'programId' = 'ta' AND draft->'ask' ? 'revenue';
--> statement-breakpoint
UPDATE meeting_pages
SET published = jsonb_set(published, '{ask,revenue}', 'false'::jsonb)
WHERE published IS NOT NULL AND published->>'programId' = 'ta' AND published->'ask' ? 'revenue';
