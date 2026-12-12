-- The locks for AI landing pages. Both tables belong to one site: a site
-- reads and writes only its own pages and its own keys.
SELECT app_enable_site_rls('landing_pages');
--> statement-breakpoint
SELECT app_enable_site_rls('landing_ai_keys');
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
