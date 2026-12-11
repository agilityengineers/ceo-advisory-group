-- The locks for events.
--
-- A site's own people reach events through `app_site`, like every other
-- table: a site reads and writes only its own rows.
--
-- A chair from another group who co-hosts one event reaches it through a
-- narrower door, `app_event`. The transaction records the site and the one
-- event, and drops to that role:
--
--   select set_config('app.site_id', '<site uuid>', true);
--   select set_config('app.event_id', '<event uuid>', true);
--   set local role app_event;
--
-- `app_event` can see that event, its co-hosts, its sign-ups, the speaker
-- pages attached to it and the event's own pictures, and nothing else of
-- the site: no other event, no leads, no profiles, no settings. The few
-- public facts the editor needs (the site's chairs and groups by name, its
-- published speaker pages, whether a page name is free) come from the
-- functions at the end, which return only those.

SELECT app_enable_site_rls('events');
--> statement-breakpoint
SELECT app_enable_site_rls('event_hosts');
--> statement-breakpoint
SELECT app_enable_site_rls('event_signups');
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_event') THEN
    CREATE ROLE app_event NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT pg_has_role(current_user, 'app_event', 'SET') THEN
    EXECUTE format('GRANT app_event TO %I WITH SET TRUE, INHERIT FALSE', current_user);
  END IF;
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_event;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_event_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.event_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE POLICY event_cohost ON events FOR ALL TO app_event
  USING (site_id = app_current_site_id() AND id = app_current_event_id())
  WITH CHECK (site_id = app_current_site_id() AND id = app_current_event_id());
--> statement-breakpoint
GRANT SELECT, UPDATE ON events TO app_event;
--> statement-breakpoint
CREATE POLICY event_cohost ON event_hosts FOR ALL TO app_event
  USING (site_id = app_current_site_id() AND event_id = app_current_event_id())
  WITH CHECK (site_id = app_current_site_id() AND event_id = app_current_event_id());
--> statement-breakpoint
GRANT SELECT, UPDATE ON event_hosts TO app_event;
--> statement-breakpoint
CREATE POLICY event_cohost ON event_signups FOR ALL TO app_event
  USING (site_id = app_current_site_id() AND event_id = app_current_event_id())
  WITH CHECK (site_id = app_current_site_id() AND event_id = app_current_event_id());
--> statement-breakpoint
GRANT SELECT, UPDATE ON event_signups TO app_event;
--> statement-breakpoint
CREATE POLICY event_cohost ON speaker_attachments FOR ALL TO app_event
  USING (site_id = app_current_site_id() AND kind = 'event' AND event_id = app_current_event_id())
  WITH CHECK (site_id = app_current_site_id() AND kind = 'event' AND event_id = app_current_event_id());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON speaker_attachments TO app_event;
--> statement-breakpoint
-- Only the pictures an event uses: partner logos and recap photos.
CREATE POLICY event_cohost ON files FOR ALL TO app_event
  USING (site_id = app_current_site_id() AND purpose IN ('event_photo', 'partner_logo'))
  WITH CHECK (site_id = app_current_site_id() AND purpose IN ('event_photo', 'partner_logo'));
--> statement-breakpoint
GRANT SELECT, INSERT ON files TO app_event;
--> statement-breakpoint
-- What a co-host did is recorded, but they cannot read the log.
CREATE POLICY event_cohost ON audit_log FOR INSERT TO app_event
  WITH CHECK (site_id = app_current_site_id());
--> statement-breakpoint
GRANT INSERT ON audit_log TO app_event;
--> statement-breakpoint
GRANT SELECT ON programs TO app_event;
--> statement-breakpoint
-- The site's chairs and co-chairs by name, as the Hosts list and the session speakers need them.
CREATE OR REPLACE FUNCTION app_event_site_chairs()
RETURNS TABLE (chair_member_id uuid, chair_role text, chair_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT m.id, m.role,
    coalesce(
      nullif(trim(concat_ws(' ', p.first_name, p.last_name)), ''),
      nullif(trim(concat_ws(' ', u.first_name, u.last_name)), ''),
      CASE WHEN m.role = 'co_chair' THEN 'Co-chair' ELSE 'Chair' END
    )
  FROM site_members m
  JOIN users u ON u.id = m.user_id
  LEFT JOIN chair_profiles p ON p.member_id = m.id
  WHERE m.site_id = app_current_site_id() AND m.status = 'active' AND m.role IN ('chair', 'co_chair')
  ORDER BY m.role, m.created_at
$$;
--> statement-breakpoint
-- The groups the site's chairs lead, by name and type, for "Who it is for".
CREATE OR REPLACE FUNCTION app_event_site_groups()
RETURNS TABLE (group_id uuid, group_name text, group_type text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT g.id, g.name, coalesce(p.short, g.custom_type, '')
  FROM groups g
  LEFT JOIN programs p ON p.id = g.program_id
  WHERE g.site_id = app_current_site_id()
  ORDER BY g.sort, g.created_at
$$;
--> statement-breakpoint
-- The site's published speaker pages, with only what the page shows anyway.
CREATE OR REPLACE FUNCTION app_event_speaker_pages()
RETURNS TABLE (speaker_id uuid, speaker_slug text, speaker_page jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT s.id, s.slug, jsonb_build_object(
    'name', s.published -> 'name',
    'role', s.published -> 'role',
    'photo', s.published -> 'photo',
    'talks', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', t -> 'id', 'title', t -> 'title', 'summary', t -> 'summary'))
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.published -> 'talks') = 'array' THEN s.published -> 'talks' ELSE '[]'::jsonb END) t
    ), '[]'::jsonb)
  )
  FROM speakers s
  WHERE s.site_id = app_current_site_id() AND s.status = 'published'
  ORDER BY s.created_at
$$;
--> statement-breakpoint
-- Whether another event of the site uses a page name, as its address or in its draft.
CREATE OR REPLACE FUNCTION app_event_slug_taken(wanted text, except_event uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM events e
    WHERE e.site_id = app_current_site_id()
      AND e.id IS DISTINCT FROM except_event
      AND (e.slug = wanted OR e.draft ->> 'slug' = wanted)
  )
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_event_site_chairs(), app_event_site_groups(), app_event_speaker_pages(), app_event_slug_taken(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_event_site_chairs(), app_event_site_groups(), app_event_speaker_pages(), app_event_slug_taken(text, uuid) TO app_site, app_event;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_site;
--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_event;
