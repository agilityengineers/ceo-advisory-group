-- Old page addresses. When a published meeting page, event or landing
-- page is published under a new address, the one visitors used until
-- then is kept here and keeps leading to the page: the request proxy
-- answers it with a permanent (301) redirect. No other page of the site
-- may take an address one of its pages used to have.
ALTER TABLE "meeting_pages" ADD COLUMN "previous_slugs" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "previous_slugs" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "landing_pages" ADD COLUMN "previous_slugs" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
-- How another event of the site uses a page name: 'used' as its address or
-- in its draft, 'old' as an old address that still leads to it, or null
-- when no other event has it. It replaces app_event_slug_taken, which
-- could only say yes or no.
CREATE OR REPLACE FUNCTION app_event_slug_use(wanted text, except_event uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT CASE
    WHEN EXISTS (
      SELECT 1 FROM events e
      WHERE e.site_id = app_current_site_id()
        AND e.id IS DISTINCT FROM except_event
        AND (e.slug = wanted OR e.draft ->> 'slug' = wanted)
    ) THEN 'used'
    WHEN EXISTS (
      SELECT 1 FROM events e
      WHERE e.site_id = app_current_site_id()
        AND e.id IS DISTINCT FROM except_event
        AND wanted = ANY (e.previous_slugs)
    ) THEN 'old'
  END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_event_slug_use(text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app_event_slug_use(text, uuid) TO app_site, app_event;
--> statement-breakpoint
DROP FUNCTION app_event_slug_taken(text, uuid);
