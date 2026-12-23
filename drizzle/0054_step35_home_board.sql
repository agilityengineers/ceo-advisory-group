ALTER TABLE "sites" ADD COLUMN "is_home" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "came_through" text DEFAULT 'own' NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "via_site_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "via_chair" text;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_via_site_id_sites_id_fk" FOREIGN KEY ("via_site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sites_one_home" ON "sites" USING btree ("is_home") WHERE "sites"."is_home";--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_home_is_a_chair_site" CHECK (not ("sites"."is_home" and "sites"."kind" <> 'chair'));--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_came_through_valid" CHECK ("leads"."came_through" in ('own','general','other_chair'));