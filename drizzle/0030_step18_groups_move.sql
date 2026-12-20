-- Step 18: groups become the site's own records.
--
-- A group belongs to the site, is led by one or more of its chairs and
-- co-chairs (group_chairs), and has a private Vistage name or number
-- (internal_name) apart from the name visitors read (public_name).
-- Trusted Advisor verification moves from the site to the group.
--
-- Every existing chair site is moved over here, once:
--   1. one group per program in use (on a meeting page or a chair's group
--      list), plus a Trusted Advisor group where the site has a Trusted
--      Advisors page or a verification;
--   2. every active chair and co-chair ticked on every group;
--   3. the internal name taken from what was typed before, the public
--      name left blank for the chair to fill in;
--   4. two lists that named the same program merged into one group;
--   5. meeting pages and the Trusted Advisors page tied to their group, and
--      the verification moved to the Trusted Advisor group;
--   6. "Group name" removed from the Trusted Advisors page's copies, so the
--      internal name stops reaching visitors at once.
-- What was merged is written to the audit log, for scripts/groups-report.ts.

SELECT app_enable_site_rls('group_chairs');
--> statement-breakpoint
SELECT app_enable_site_rls('group_verifications');
--> statement-breakpoint

-- 3. What a group was called becomes its internal name.
UPDATE groups SET internal_name = coalesce(btrim(name), '');
--> statement-breakpoint

-- 4. Lists that named the same program: the first one (by its place in its
-- chair's list, then age) is kept, and takes the first name and description
-- any of them had. The others are recorded, then removed.
CREATE TEMP TABLE step18_merge ON COMMIT DROP AS
SELECT g.id, g.site_id, g.program_id,
       first_value(g.id) OVER w AS keeper,
       row_number() OVER w AS place
FROM groups g
WHERE g.program_id IS NOT NULL
WINDOW w AS (PARTITION BY g.site_id, g.program_id ORDER BY g.sort, g.created_at, g.id);
--> statement-breakpoint
UPDATE groups k
SET internal_name = coalesce((
      SELECT g.internal_name FROM groups g JOIN step18_merge m ON m.id = g.id
      WHERE m.keeper = k.id AND g.internal_name <> '' ORDER BY m.place LIMIT 1), ''),
    description = (
      SELECT g.description FROM groups g JOIN step18_merge m ON m.id = g.id
      WHERE m.keeper = k.id AND coalesce(g.description, '') <> '' ORDER BY m.place LIMIT 1)
WHERE k.id IN (SELECT keeper FROM step18_merge WHERE place > 1);
--> statement-breakpoint
INSERT INTO audit_log (site_id, action, target_type, target_id, metadata)
SELECT m.site_id, 'group.merged_by_migration', 'group', m.keeper::text,
       jsonb_build_object('program', m.program_id, 'names', jsonb_agg(DISTINCT g.internal_name) FILTER (WHERE g.internal_name <> ''))
FROM step18_merge m JOIN groups g ON g.id = m.id
WHERE m.keeper IN (SELECT keeper FROM step18_merge WHERE place > 1)
GROUP BY m.site_id, m.keeper, m.program_id;
--> statement-breakpoint
DELETE FROM groups WHERE id IN (SELECT id FROM step18_merge WHERE place > 1);
--> statement-breakpoint

-- 1. A group for each program a chair site's meeting pages use and no group has.
INSERT INTO groups (site_id, program_id, links_to, sort)
SELECT mp.site_id, mp.program_id, CASE WHEN mp.program_id = 'ta' THEN 'advisors' ELSE 'meeting' END,
       1000 + min(p.sort)
FROM meeting_pages mp
JOIN sites s ON s.id = mp.site_id AND s.kind = 'chair'
JOIN programs p ON p.id = mp.program_id AND p.has_program
WHERE NOT EXISTS (SELECT 1 FROM groups g WHERE g.site_id = mp.site_id AND g.program_id = mp.program_id)
GROUP BY mp.site_id, mp.program_id;
--> statement-breakpoint

-- 1. A Trusted Advisor group where the site has a Trusted Advisors page or
-- has asked to be verified, and no such group yet.
INSERT INTO groups (site_id, program_id, links_to, sort)
SELECT s.id, 'ta', 'advisors', 1000
FROM sites s
WHERE s.kind = 'chair'
  AND (EXISTS (SELECT 1 FROM advisor_pages a WHERE a.site_id = s.id)
       OR EXISTS (SELECT 1 FROM ta_verifications v WHERE v.site_id = s.id AND (v.status <> 'none' OR coalesce(v.group_name, '') <> '')))
  AND NOT EXISTS (SELECT 1 FROM groups g WHERE g.site_id = s.id AND g.program_id = 'ta');
--> statement-breakpoint

-- 3. The Trusted Advisor group's internal name: the name given when asking
-- to be verified, else the one typed on the Trusted Advisors page, else
-- what its chair's list called it.
UPDATE groups g
SET internal_name = coalesce(
      nullif(btrim((SELECT v.group_name FROM ta_verifications v WHERE v.site_id = g.site_id)), ''),
      nullif(btrim((SELECT coalesce(a.published ->> 'groupName', a.draft ->> 'groupName') FROM advisor_pages a WHERE a.site_id = g.site_id)), ''),
      g.internal_name)
WHERE g.program_id = 'ta';
--> statement-breakpoint

-- 2. Every active chair and co-chair leads every group of their site.
INSERT INTO group_chairs (site_id, group_id, member_id, sort)
SELECT g.site_id, g.id, m.id, g.sort
FROM groups g
JOIN site_members m ON m.site_id = g.site_id AND m.status = 'active' AND m.role IN ('chair', 'co_chair')
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- 5. The verification moves to the Trusted Advisor group.
INSERT INTO group_verifications (group_id, site_id, status, requested_at, requested_by_user_id, verified_at, verified_by_user_id, how_verified)
SELECT DISTINCT ON (v.site_id) g.id, v.site_id, v.status, v.requested_at, v.requested_by_user_id, v.verified_at, v.verified_by_user_id, v.how_verified
FROM ta_verifications v
JOIN groups g ON g.site_id = v.site_id AND g.program_id = 'ta'
ORDER BY v.site_id, g.sort, g.created_at
ON CONFLICT DO NOTHING;
--> statement-breakpoint

-- 5. Each meeting page belongs to its site's group of the same program,
-- in the column and in both copies (Publish stays a single copy).
UPDATE meeting_pages mp
SET group_id = g.id
FROM groups g
WHERE g.site_id = mp.site_id AND g.program_id = mp.program_id;
--> statement-breakpoint
UPDATE meeting_pages
SET draft = draft || jsonb_build_object('groupId', group_id::text),
    published = CASE WHEN published IS NULL THEN NULL ELSE published || jsonb_build_object('groupId', group_id::text) END
WHERE group_id IS NOT NULL;
--> statement-breakpoint

-- 5 and 6. The Trusted Advisors page belongs to the Trusted Advisor group,
-- and keeps no group name of its own.
UPDATE advisor_pages a
SET group_id = (SELECT g.id FROM groups g WHERE g.site_id = a.site_id AND g.program_id = 'ta' ORDER BY g.sort, g.created_at LIMIT 1),
    draft = a.draft - 'groupName',
    published = CASE WHEN a.published IS NULL THEN NULL ELSE a.published - 'groupName' END;
--> statement-breakpoint

-- The groups a co-host's editor offers under "Who it is for": the public
-- name only, never the internal one, with the type for the generic wording.
CREATE OR REPLACE FUNCTION app_event_site_groups()
RETURNS TABLE (group_id uuid, group_name text, group_type text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT g.id, g.public_name, coalesce(p.short, g.custom_type, '')
  FROM groups g
  LEFT JOIN programs p ON p.id = g.program_id
  WHERE g.site_id = app_current_site_id()
  ORDER BY g.sort, g.created_at
$$;
--> statement-breakpoint

-- What a Trusted Advisor's own screen may know about the group its page
-- is for: the public name, the type and place for the generic wording,
-- and which chairs lead it. Never the internal name. The page's group is
-- the one the chair chose, else the first verified Trusted Advisor group,
-- else the first one (as `choosePageGroup` reads it).
CREATE OR REPLACE FUNCTION app_advisor_page_group()
RETURNS TABLE (group_id uuid, public_name text, group_type text, city text, state text, chair_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT g.id, g.public_name, coalesce(pr.short, g.custom_type, ''), g.city, g.state,
         coalesce((SELECT array_agg(c.member_id) FROM group_chairs c WHERE c.group_id = g.id), '{}')
  FROM groups g
  LEFT JOIN programs pr ON pr.id = g.program_id
  LEFT JOIN group_verifications v ON v.group_id = g.id
  LEFT JOIN advisor_pages p ON p.site_id = g.site_id
  WHERE g.site_id = app_current_site_id() AND g.program_id = 'ta'
  ORDER BY (g.id = p.group_id) DESC NULLS LAST, (v.status = 'verified') DESC NULLS LAST, g.sort, g.created_at
  LIMIT 1
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_advisor_page_group() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_advisor_page_group() TO app_site, app_advisor;
