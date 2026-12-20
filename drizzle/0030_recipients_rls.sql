-- A chair's answers about who gets a page's requests belong to one site.
SELECT app_enable_site_rls('recipient_answers');
--> statement-breakpoint
-- Everyone who is already a member took their role when they joined.
UPDATE site_members SET role_since = created_at;
--> statement-breakpoint
-- A page's "Send requests to" now decides everyone who is told about its
-- requests, assistants included. Until now an assistant was told about
-- every page's requests while they could use Guests & leads and had
-- "Email when someone new arrives" ticked. Those assistants are added to
-- the lists of the pages that exist, so nobody stops getting an email
-- they get today.
WITH told AS (
  SELECT m.site_id, to_jsonb(m.id::text) AS member_id
  FROM site_members m
  LEFT JOIN lead_board_settings b ON b.site_id = m.site_id
  WHERE m.role = 'assistant'
    AND m.status = 'active'
    AND (m.capabilities IS NULL OR 'leads.work' = ANY (m.capabilities))
    AND NOT coalesce(b.notify_off_member_ids, '[]'::jsonb) @> jsonb_build_array(m.id::text)
),
lists AS (
  SELECT site_id, jsonb_agg(member_id) AS ids FROM told GROUP BY site_id
)
UPDATE meeting_pages p
SET draft = jsonb_set(p.draft, '{sendTo}', coalesce(p.draft -> 'sendTo', '[]'::jsonb) || (
      SELECT coalesce(jsonb_agg(told_id.v), '[]'::jsonb) FROM jsonb_array_elements(l.ids) AS told_id(v)
      WHERE NOT coalesce(p.draft -> 'sendTo', '[]'::jsonb) @> jsonb_build_array(told_id.v))),
    published = CASE WHEN p.published IS NULL THEN NULL ELSE jsonb_set(p.published, '{sendTo}', coalesce(p.published -> 'sendTo', '[]'::jsonb) || (
      SELECT coalesce(jsonb_agg(told_id.v), '[]'::jsonb) FROM jsonb_array_elements(l.ids) AS told_id(v)
      WHERE NOT coalesce(p.published -> 'sendTo', '[]'::jsonb) @> jsonb_build_array(told_id.v))) END
FROM lists l
WHERE l.site_id = p.site_id;
--> statement-breakpoint
WITH told AS (
  SELECT m.site_id, to_jsonb(m.id::text) AS member_id
  FROM site_members m
  LEFT JOIN lead_board_settings b ON b.site_id = m.site_id
  WHERE m.role = 'assistant'
    AND m.status = 'active'
    AND (m.capabilities IS NULL OR 'leads.work' = ANY (m.capabilities))
    AND NOT coalesce(b.notify_off_member_ids, '[]'::jsonb) @> jsonb_build_array(m.id::text)
),
lists AS (
  SELECT site_id, jsonb_agg(member_id) AS ids FROM told GROUP BY site_id
)
UPDATE events e
SET draft = jsonb_set(e.draft, '{alsoSendTo}', l.ids),
    published = CASE WHEN e.published IS NULL THEN NULL ELSE jsonb_set(e.published, '{alsoSendTo}', l.ids) END
FROM lists l
WHERE l.site_id = e.site_id;
