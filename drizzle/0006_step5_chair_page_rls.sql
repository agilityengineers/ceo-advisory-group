-- The lock for the chair page tables: a site reads and writes only its own.
SELECT app_enable_site_rls('chair_pages');
--> statement-breakpoint
SELECT app_enable_site_rls('groups');
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
