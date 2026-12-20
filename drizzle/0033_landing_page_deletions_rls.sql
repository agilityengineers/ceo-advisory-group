-- The lock for deleted landing page addresses: a site reads and writes
-- only its own deleted slugs.
SELECT app_enable_site_rls('landing_page_deletions');
