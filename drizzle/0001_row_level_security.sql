-- Row-level security: the second lock behind the site-scoped access layer.
--
-- Site code never queries as the database owner. It opens a transaction,
-- records which site it is working for, and drops to the `app_site` role:
--
--   select set_config('app.site_id', '<site uuid>', true);
--   set local role app_site;
--
-- `app_site` can only see and write rows whose site matches. A query that
-- forgets its site filter returns nothing instead of another site's data.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_site') THEN
    CREATE ROLE app_site NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  -- Let the connecting role switch into app_site. A role that created
  -- app_site holds ADMIN OPTION on it and may grant itself SET.
  IF NOT pg_has_role(current_user, 'app_site', 'SET') THEN
    EXECUTE format('GRANT app_site TO %I WITH SET TRUE, INHERIT FALSE', current_user);
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_site;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_site_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.site_id', true), '')::uuid $$;
--> statement-breakpoint
-- Turns the lock on for one site-owned table. Every table with a site_id
-- column must be passed through this; a test fails the build otherwise.
CREATE OR REPLACE FUNCTION app_enable_site_rls(tbl regclass, col text DEFAULT 'site_id') RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('DROP POLICY IF EXISTS site_isolation ON %s', tbl);
  EXECUTE format(
    'CREATE POLICY site_isolation ON %s FOR ALL TO app_site USING (%I = app_current_site_id()) WITH CHECK (%I = app_current_site_id())',
    tbl, col, col
  );
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO app_site', tbl);
END $$;
--> statement-breakpoint
SELECT app_enable_site_rls('site_members');
--> statement-breakpoint
SELECT app_enable_site_rls('invitations');
--> statement-breakpoint
SELECT app_enable_site_rls('site_features');
--> statement-breakpoint
SELECT app_enable_site_rls('ta_verifications');
--> statement-breakpoint
SELECT app_enable_site_rls('chair_profiles');
--> statement-breakpoint
SELECT app_enable_site_rls('site_domains');
--> statement-breakpoint
SELECT app_enable_site_rls('site_email_settings');
--> statement-breakpoint
SELECT app_enable_site_rls('site_integrations');
--> statement-breakpoint
SELECT app_enable_site_rls('site_program_pdfs');
--> statement-breakpoint
SELECT app_enable_site_rls('files');
--> statement-breakpoint
SELECT app_enable_site_rls('audit_log');
--> statement-breakpoint
SELECT app_enable_site_rls('email_log');
--> statement-breakpoint
-- A site may read and edit its own row in `sites`, never create or delete one.
ALTER TABLE sites ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY site_isolation ON sites FOR ALL TO app_site
  USING (id = app_current_site_id()) WITH CHECK (id = app_current_site_id());
--> statement-breakpoint
GRANT SELECT, UPDATE ON sites TO app_site;
--> statement-breakpoint
-- A site may read the people who belong to it, and nobody else.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY site_isolation ON users FOR SELECT TO app_site
  USING (id IN (SELECT user_id FROM site_members));
--> statement-breakpoint
GRANT SELECT ON users TO app_site;
--> statement-breakpoint
-- Shared reference data: readable by every site, written only by the platform.
GRANT SELECT ON programs, integrations TO app_site;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
