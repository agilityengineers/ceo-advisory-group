CREATE TABLE "free_page_addresses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"path" text NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "free_page_addresses_path_format" CHECK ("free_page_addresses"."path" ~ '^[a-z0-9-]+(/[a-z0-9-]+){3}$')
);
--> statement-breakpoint
ALTER TABLE "free_page_addresses" ADD CONSTRAINT "free_page_addresses_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "free_page_addresses" ADD CONSTRAINT "free_page_addresses_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "free_page_addresses_path_key" ON "free_page_addresses" USING btree ("path");--> statement-breakpoint
CREATE UNIQUE INDEX "free_page_addresses_one_current" ON "free_page_addresses" USING btree ("site_id") WHERE "free_page_addresses"."is_current";--> statement-breakpoint
SELECT app_enable_site_rls('free_page_addresses');
