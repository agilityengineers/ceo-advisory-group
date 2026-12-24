CREATE TABLE "site_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"position" smallint NOT NULL,
	"base_domain" text,
	"is_main" boolean DEFAULT false NOT NULL,
	"shows" text DEFAULT 'site' NOT NULL,
	"member_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_addresses_site_id_key" UNIQUE("site_id","id"),
	CONSTRAINT "site_addresses_position_valid" CHECK ("site_addresses"."position" between 0 and 3),
	CONSTRAINT "site_addresses_starter_has_no_domain" CHECK (("site_addresses"."position" = 0) = ("site_addresses"."base_domain" is null)),
	CONSTRAINT "site_addresses_shows_valid" CHECK ("site_addresses"."shows" in ('site','chair_page'))
);
--> statement-breakpoint
CREATE TABLE "dashboard_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"is_main" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"cloudflare_hostname_id" text,
	"records" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"last_checked_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_addresses_hostname_lowercase" CHECK ("dashboard_addresses"."hostname" = lower("dashboard_addresses"."hostname")),
	CONSTRAINT "dashboard_addresses_status_valid" CHECK ("dashboard_addresses"."status" in ('pending','active','failed'))
);
--> statement-breakpoint
CREATE TABLE "dashboards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"role" text,
	"name" text NOT NULL,
	"made_for" text DEFAULT '' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by_user_id" uuid,
	CONSTRAINT "dashboards_key_format" CHECK ("dashboards"."key" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'),
	CONSTRAINT "dashboards_role_valid" CHECK ("dashboards"."role" is null or "dashboards"."role" in ('chair')),
	CONSTRAINT "dashboards_on_needs_role" CHECK (not "dashboards"."enabled" or "dashboards"."role" is not null)
);
--> statement-breakpoint
CREATE TABLE "hostname_claims" (
	"hostname" text PRIMARY KEY NOT NULL,
	"held_by" text NOT NULL,
	CONSTRAINT "hostname_claims_held_by_valid" CHECK ("hostname_claims"."held_by" in ('site','dashboard'))
);
--> statement-breakpoint
ALTER TABLE "site_domains" ADD COLUMN "site_address_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "arrived_on" text;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_addresses" ADD CONSTRAINT "site_addresses_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_addresses" ADD CONSTRAINT "dashboard_addresses_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "site_addresses_site_position_key" ON "site_addresses" USING btree ("site_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "site_addresses_one_main" ON "site_addresses" USING btree ("site_id") WHERE "site_addresses"."is_main";--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_addresses_hostname_key" ON "dashboard_addresses" USING btree ("hostname");--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_addresses_one_main" ON "dashboard_addresses" USING btree ("dashboard_id") WHERE "dashboard_addresses"."is_main";--> statement-breakpoint
CREATE INDEX "dashboard_addresses_dashboard_idx" ON "dashboard_addresses" USING btree ("dashboard_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dashboards_key_key" ON "dashboards" USING btree ("key");--> statement-breakpoint
ALTER TABLE "site_domains" ADD CONSTRAINT "site_domains_address_fk" FOREIGN KEY ("site_id","site_address_id") REFERENCES "public"."site_addresses"("site_id","id") ON DELETE cascade ON UPDATE no action;