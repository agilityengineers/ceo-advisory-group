-- The lock for the front page tables: a site reads and writes only its own.
SELECT app_enable_site_rls('site_front_pages');
--> statement-breakpoint
SELECT app_enable_site_rls('site_feed_cache');
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
