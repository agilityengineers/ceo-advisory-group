-- The locks for Trusted Advisors.
--
-- A site's own people reach the page and the advisors through `app_site`,
-- like every other table: a site reads and writes only its own rows.
--
-- A Trusted Advisor reaches their own profile through a narrower door,
-- `app_advisor`. The transaction records the site, the one advisor and
-- the advisor's own account, and drops to that role:
--
--   select set_config('app.site_id', '<site uuid>', true);
--   select set_config('app.advisor_id', '<advisor uuid>', true);
--   select set_config('app.user_id', '<user uuid>', true);
--   set local role app_advisor;
--
-- `app_advisor` can see its own advisor row, change only the columns an
-- advisor edits, and see and add only the files it uploaded itself. It
-- sees no other advisor, no leads, no profiles, no settings. The few
-- facts the advisor's screen needs (the group's name, the professions,
-- the chair's two rules, whether the page is published, the chairs by
-- name) come from the functions at the end, which return only those.

SELECT app_enable_site_rls('advisor_pages');
--> statement-breakpoint
SELECT app_enable_site_rls('advisors');
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_advisor') THEN
    CREATE ROLE app_advisor NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT pg_has_role(current_user, 'app_advisor', 'SET') THEN
    EXECUTE format('GRANT app_advisor TO %I WITH SET TRUE, INHERIT FALSE', current_user);
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_advisor;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_advisor_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.advisor_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE POLICY advisor_self ON advisors FOR SELECT TO app_advisor
  USING (site_id = app_current_site_id() AND id = app_current_advisor_id());
--> statement-breakpoint
CREATE POLICY advisor_self_update ON advisors FOR UPDATE TO app_advisor
  USING (site_id = app_current_site_id() AND id = app_current_advisor_id())
  WITH CHECK (site_id = app_current_site_id() AND id = app_current_advisor_id());
--> statement-breakpoint
GRANT SELECT ON advisors TO app_advisor;
--> statement-breakpoint
-- Only what an advisor edits. Their address, page name, account and
-- "Who can see" stay the chair's.
GRANT UPDATE (profile, pending, pending_at, contact_shown, updated_at) ON advisors TO app_advisor;
--> statement-breakpoint
-- Only the files the advisor uploaded: their photo, their resources and the picture of their video.
CREATE POLICY advisor_self ON files FOR SELECT TO app_advisor
  USING (site_id = app_current_site_id() AND uploaded_by_user_id = app_current_user_id()
    AND purpose IN ('profile_photo', 'resource', 'video_thumbnail'));
--> statement-breakpoint
CREATE POLICY advisor_self_insert ON files FOR INSERT TO app_advisor
  WITH CHECK (site_id = app_current_site_id() AND uploaded_by_user_id = app_current_user_id()
    AND purpose IN ('profile_photo', 'resource', 'video_thumbnail'));
--> statement-breakpoint
GRANT SELECT, INSERT ON files TO app_advisor;
--> statement-breakpoint
-- What an advisor did is recorded, but they cannot read the log.
CREATE POLICY advisor_self ON audit_log FOR INSERT TO app_advisor
  WITH CHECK (site_id = app_current_site_id());
--> statement-breakpoint
GRANT INSERT ON audit_log TO app_advisor;
--> statement-breakpoint
-- The facts about the page an advisor's screen shows, and nothing else of
-- it: not the members' key, not the draft's wording.
CREATE OR REPLACE FUNCTION app_advisor_page_facts()
RETURNS TABLE (group_name text, professions jsonb, vistage boolean, advisors_choose boolean, review_changes boolean, is_published boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT
    coalesce(nullif(p.published ->> 'groupName', ''), p.draft ->> 'groupName', ''),
    CASE WHEN jsonb_typeof(p.draft -> 'professions') = 'array' THEN p.draft -> 'professions' ELSE '[]'::jsonb END,
    coalesce((coalesce(p.published, p.draft) -> 'brands' ->> 'vistage')::boolean, true),
    p.advisors_choose,
    p.review_changes,
    p.published IS NOT NULL
  FROM advisor_pages p
  WHERE p.site_id = app_current_site_id()
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_advisor_page_facts() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_advisor_page_facts() TO app_site, app_advisor;
--> statement-breakpoint
-- The site's chairs and co-chairs by name, for "chaired by" and "Ask your chair".
GRANT EXECUTE ON FUNCTION app_event_site_chairs() TO app_advisor;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_advisor;
