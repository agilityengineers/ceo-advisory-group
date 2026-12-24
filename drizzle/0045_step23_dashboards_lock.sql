-- Dashboards are the platform's own data. No site's, event's or advisor's
-- door may read or write them, as with Add-ons and Chair outreach
-- (0018_step11_addons_outreach_lock.sql).
REVOKE ALL ON dashboards, dashboard_addresses, hostname_claims FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON dashboards, dashboard_addresses, hostname_claims FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE dashboards ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dashboard_addresses ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE hostname_claims ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A chair's own addresses are the site's: the site's door reads and writes them.
SELECT app_enable_site_rls('site_addresses');
--> statement-breakpoint
-- One register for every connected address. A site and a dashboard keep
-- their addresses in tables of their own, so a unique index on each cannot
-- see the other: this can. A second claim fails with the same
-- "already there" error (23505) as the index does.
--
-- It runs as the owner, because a site's door may not see the register.
-- After the row, not before, so an insert that turns into an update
-- ("on conflict do update") claims nothing twice.
CREATE FUNCTION app_claim_hostname() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN
    DELETE FROM hostname_claims WHERE held_by = TG_ARGV[0];
    RETURN NULL;
  END IF;
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    DELETE FROM hostname_claims WHERE hostname = OLD.hostname AND held_by = TG_ARGV[0];
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    INSERT INTO hostname_claims (hostname, held_by) VALUES (NEW.hostname, TG_ARGV[0]);
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_claim_hostname() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER site_domains_claim AFTER INSERT OR DELETE OR UPDATE OF hostname ON site_domains
  FOR EACH ROW EXECUTE FUNCTION app_claim_hostname('site');
--> statement-breakpoint
CREATE TRIGGER site_domains_unclaim_all AFTER TRUNCATE ON site_domains
  FOR EACH STATEMENT EXECUTE FUNCTION app_claim_hostname('site');
--> statement-breakpoint
CREATE TRIGGER dashboard_addresses_claim AFTER INSERT OR DELETE OR UPDATE OF hostname ON dashboard_addresses
  FOR EACH ROW EXECUTE FUNCTION app_claim_hostname('dashboard');
--> statement-breakpoint
CREATE TRIGGER dashboard_addresses_unclaim_all AFTER TRUNCATE ON dashboard_addresses
  FOR EACH STATEMENT EXECUTE FUNCTION app_claim_hostname('dashboard');
--> statement-breakpoint
-- Every site has its starter address from its first moment, whoever makes the site.
CREATE FUNCTION app_add_starter_address() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  INSERT INTO site_addresses (site_id, position, is_main) VALUES (NEW.id, 0, true);
  RETURN NULL;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app_add_starter_address() FROM PUBLIC;
--> statement-breakpoint
CREATE TRIGGER sites_starter_address AFTER INSERT ON sites
  FOR EACH ROW EXECUTE FUNCTION app_add_starter_address();
--> statement-breakpoint
-- The sites and domains that are already here.
INSERT INTO hostname_claims (hostname, held_by) SELECT hostname, 'site' FROM site_domains;
--> statement-breakpoint
-- A domain is one address, whether its www form, its bare form or both are
-- connected. It is the main one when the site already answers on it first.
INSERT INTO site_addresses (site_id, position, base_domain, is_main)
SELECT site_id, position, base_domain, was_main AND row_number() OVER (PARTITION BY site_id, was_main ORDER BY position) = 1
FROM (
  SELECT site_id, regexp_replace(hostname, '^www\.', '') AS base_domain, bool_or(is_primary) AS was_main,
         row_number() OVER (PARTITION BY site_id ORDER BY min(created_at), regexp_replace(hostname, '^www\.', '')) AS position
  FROM site_domains
  GROUP BY site_id, regexp_replace(hostname, '^www\.', '')
) AS domains
WHERE position <= 3;
--> statement-breakpoint
UPDATE site_domains d SET site_address_id = a.id
FROM site_addresses a
WHERE a.site_id = d.site_id AND a.base_domain = regexp_replace(d.hostname, '^www\.', '');
--> statement-breakpoint
INSERT INTO site_addresses (site_id, position, is_main)
SELECT s.id, 0, NOT EXISTS (SELECT 1 FROM site_addresses a WHERE a.site_id = s.id AND a.is_main) FROM sites s;
