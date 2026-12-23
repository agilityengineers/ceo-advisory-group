ALTER TABLE "site_addresses" DROP CONSTRAINT "site_addresses_starter_has_no_domain";--> statement-breakpoint
ALTER TABLE "site_addresses" DROP CONSTRAINT "site_addresses_position_valid";--> statement-breakpoint
ALTER TABLE "site_addresses" ADD COLUMN "label" text;--> statement-breakpoint
CREATE UNIQUE INDEX "site_addresses_label_key" ON "site_addresses" USING btree ("label") WHERE "site_addresses"."label" is not null;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_kind_by_position" CHECK (("site_addresses"."position" between 1 and 3) = ("site_addresses"."base_domain" is not null) and ("site_addresses"."position" >= 4) = ("site_addresses"."label" is not null));--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_label_format" CHECK ("site_addresses"."label" is null or "site_addresses"."label" ~ '^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$');--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_position_valid" CHECK ("site_addresses"."position" between 0 and 9);--> statement-breakpoint
-- A name under the root domain and a site's own starter name are the same
-- kind of address, kept in two places. Neither may ever equal the other.
CREATE FUNCTION app_name_not_a_slug() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.label IS NOT NULL AND EXISTS (SELECT 1 FROM sites WHERE slug = NEW.label) THEN
    RAISE EXCEPTION 'The name % is a site''s own address.', NEW.label USING ERRCODE = 'unique_violation', CONSTRAINT = 'site_addresses_label_not_a_slug';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER site_addresses_name_not_a_slug BEFORE INSERT OR UPDATE OF label ON site_addresses
  FOR EACH ROW EXECUTE FUNCTION app_name_not_a_slug();
--> statement-breakpoint
CREATE FUNCTION app_slug_not_a_name() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM site_addresses WHERE label = NEW.slug) THEN
    RAISE EXCEPTION 'The address % is a name another site holds.', NEW.slug USING ERRCODE = 'unique_violation', CONSTRAINT = 'sites_slug_not_a_name';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER sites_slug_not_a_name BEFORE INSERT OR UPDATE OF slug ON sites
  FOR EACH ROW EXECUTE FUNCTION app_slug_not_a_name();
