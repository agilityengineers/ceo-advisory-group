-- "View as" is the platform's own record: who the super admin viewed as,
-- and when. No site's, event's or advisor's door may read or write it:
-- only the database owner, behind the sign-in layer and the super admin's
-- People screen. New tables are granted to nobody by default; this says so
-- out loud, and turns row-level security on with no policy as a second
-- lock, so a grant added by mistake still shows no rows.
REVOKE ALL ON impersonations FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON impersonations FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE impersonations ENABLE ROW LEVEL SECURITY;
