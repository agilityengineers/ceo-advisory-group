-- The lock for speaker pages: a site reads and writes only its own.
SELECT app_enable_site_rls('speakers');
--> statement-breakpoint
SELECT app_enable_site_rls('speaker_attachments');
--> statement-breakpoint
SELECT app_enable_site_rls('speaker_access_tries');
--> statement-breakpoint
SELECT app_enable_site_rls('speaker_list_settings');
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
