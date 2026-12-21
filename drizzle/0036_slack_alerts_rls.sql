-- The lock for Slack alerts. What a site posts to Slack, and how its last
-- post went, belong to that one site: a site reads and writes only its own row.
SELECT app_enable_site_rls('site_slack');
