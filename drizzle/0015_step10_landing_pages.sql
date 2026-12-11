CREATE TABLE "landing_ai_keys" (
	"site_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"secret_ciphertext" text NOT NULL,
	"connected_by_user_id" uuid,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "landing_ai_keys_site_id_provider_pk" PRIMARY KEY("site_id","provider"),
	CONSTRAINT "landing_ai_keys_provider_valid" CHECK ("landing_ai_keys"."provider" in ('anthropic','openai'))
);
--> statement-breakpoint
CREATE TABLE "landing_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"visits" integer DEFAULT 0 NOT NULL,
	"interview_clicks" integer DEFAULT 0 NOT NULL,
	"published_at" timestamp with time zone,
	"published_by_user_id" uuid,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "landing_pages_status_valid" CHECK ("landing_pages"."status" in ('draft','published')),
	CONSTRAINT "landing_pages_slug_format" CHECK ("landing_pages"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
	CONSTRAINT "landing_pages_published_has_copy" CHECK ("landing_pages"."status" = 'draft' or "landing_pages"."published" is not null),
	CONSTRAINT "landing_pages_counts_valid" CHECK ("landing_pages"."visits" >= 0 and "landing_pages"."interview_clicks" >= 0)
);
--> statement-breakpoint
ALTER TABLE "landing_ai_keys" ADD CONSTRAINT "landing_ai_keys_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_ai_keys" ADD CONSTRAINT "landing_ai_keys_connected_by_user_id_users_id_fk" FOREIGN KEY ("connected_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_pages" ADD CONSTRAINT "landing_pages_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "landing_pages_site_slug_key" ON "landing_pages" USING btree ("site_id","slug");--> statement-breakpoint
CREATE INDEX "landing_pages_site_idx" ON "landing_pages" USING btree ("site_id","status");