-- The lock for group meeting pages and the Guests & leads board: a site reads and writes only its own.
SELECT app_enable_site_rls('meeting_pages');
--> statement-breakpoint
SELECT app_enable_site_rls('lead_stages');
--> statement-breakpoint
SELECT app_enable_site_rls('lead_board_settings');
--> statement-breakpoint
SELECT app_enable_site_rls('leads');
--> statement-breakpoint
SELECT app_enable_site_rls('lead_events');
--> statement-breakpoint
SELECT app_enable_site_rls('public_form_hits');
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
