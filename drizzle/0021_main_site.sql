ALTER TABLE "sites" ADD COLUMN "kind" text DEFAULT 'chair' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "sites_one_main" ON "sites" USING btree ("kind") WHERE "sites"."kind" = 'main';--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_kind_valid" CHECK ("sites"."kind" in ('chair','main'));