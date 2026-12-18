CREATE TABLE "chair_onboarding" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"status" text DEFAULT 'in_progress' NOT NULL,
	"completed_steps" text[] DEFAULT '{}'::text[] NOT NULL,
	"answers" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "chair_onboarding_status_valid" CHECK ("chair_onboarding"."status" in ('in_progress','skipped','completed'))
);
--> statement-breakpoint
ALTER TABLE "chair_onboarding" ADD CONSTRAINT "chair_onboarding_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_onboarding" ADD CONSTRAINT "chair_onboarding_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chair_onboarding_member_key" ON "chair_onboarding" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "chair_onboarding_site_idx" ON "chair_onboarding" USING btree ("site_id");