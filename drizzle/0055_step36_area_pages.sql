CREATE TABLE "area_page_chairs" (
	"area_page_id" uuid NOT NULL,
	"chair_site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "area_page_chairs_area_page_id_member_id_pk" PRIMARY KEY("area_page_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "area_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"path" text NOT NULL,
	"title" text NOT NULL,
	"intro" text DEFAULT '' NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "area_pages_path_format" CHECK ("area_pages"."path" ~ '^[a-z0-9-]+/[a-z0-9-]+(/[a-z0-9-]+)?$')
);
--> statement-breakpoint
ALTER TABLE "area_page_chairs" ADD CONSTRAINT "area_page_chairs_area_page_id_area_pages_id_fk" FOREIGN KEY ("area_page_id") REFERENCES "public"."area_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "area_page_chairs" ADD CONSTRAINT "area_page_chairs_chair_site_id_sites_id_fk" FOREIGN KEY ("chair_site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "area_page_chairs" ADD CONSTRAINT "area_page_chairs_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "area_pages" ADD CONSTRAINT "area_pages_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "area_page_chairs_page_idx" ON "area_page_chairs" USING btree ("area_page_id","sort");--> statement-breakpoint
CREATE UNIQUE INDEX "area_pages_path_key" ON "area_pages" USING btree ("path");--> statement-breakpoint
-- Area pages are the platform's own data. No site's, event's or advisor's
-- door may read or write them, as with dashboards
-- (0045_step23_dashboards_lock.sql). The column is named chair_site_id,
-- not site_id, because the row belongs to the area page, not to that site.
REVOKE ALL ON area_pages, area_page_chairs FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON area_pages, area_page_chairs FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE area_pages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE area_page_chairs ENABLE ROW LEVEL SECURITY;
