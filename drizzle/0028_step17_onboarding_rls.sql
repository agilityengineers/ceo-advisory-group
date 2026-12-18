-- The lock for Get started. A chair's place in their first set-up belongs
-- to one site: a site reads and writes only its own rows.
SELECT app_enable_site_rls('chair_onboarding');
--> statement-breakpoint
-- A chair or co-chair who was invited before this screen existed and has
-- not signed in yet starts with it too. Chairs who are already members
-- are left alone: they have no row, so nothing sends them here. So is an
-- invitation nobody sent: the ones the platform itself makes for the
-- owner on the first chair site, which is set up by hand.
UPDATE invitations
SET meta = meta || '{"onboarding": true}'::jsonb
WHERE role IN ('chair', 'co_chair')
  AND status IN ('pending', 'expired')
  AND invited_by_user_id IS NOT NULL
  AND NOT (meta ? 'onboarding');
