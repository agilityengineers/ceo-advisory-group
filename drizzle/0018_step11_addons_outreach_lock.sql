-- Add-ons and Chair outreach are the platform's own data. No site's,
-- event's or advisor's door may read or write them: only the database
-- owner, behind the super admin's screens and a few narrow server
-- functions. New tables are granted to nobody by default; this says so
-- out loud, and turns row-level security on with no policy as a second
-- lock, so a grant added by mistake still shows no rows.
REVOKE ALL ON add_ons, add_on_asks, outreach_chairs, outreach_messages, outreach_tokens, outreach_settings, platform_form_hits FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON add_ons, add_on_asks, outreach_chairs, outreach_messages, outreach_tokens, outreach_settings, platform_form_hits FROM app_site, app_event, app_advisor;
--> statement-breakpoint
REVOKE ALL ON SEQUENCE add_on_asks_id_seq, outreach_messages_id_seq, platform_form_hits_id_seq FROM PUBLIC, app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE add_ons ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE add_on_asks ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE outreach_chairs ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE outreach_messages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE outreach_tokens ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE outreach_settings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE platform_form_hits ENABLE ROW LEVEL SECURITY;
