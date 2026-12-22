ALTER TABLE "dashboards" ADD COLUMN "landing_draft" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "landing_published" jsonb;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "landing_published_at" timestamp with time zone;--> statement-breakpoint
-- Nothing has been published yet, so nothing can be switched on.
UPDATE "dashboards" SET "enabled" = false WHERE "enabled";--> statement-breakpoint
ALTER TABLE "dashboards" ADD CONSTRAINT "dashboards_on_needs_page" CHECK (not "dashboards"."enabled" or "dashboards"."landing_published" is not null);