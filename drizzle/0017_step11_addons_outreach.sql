CREATE TABLE "add_on_asks" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"add_on_id" uuid NOT NULL,
	"asking_site_id" uuid NOT NULL,
	"asked_by_user_id" uuid,
	"asked_on" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "add_ons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seed_key" text,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"link" text NOT NULL,
	"logo_file_id" uuid,
	"picture_file_id" uuid,
	"picture_path" text,
	"promoted" boolean DEFAULT true NOT NULL,
	"audience" text DEFAULT 'joined' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "add_ons_audience_valid" CHECK ("add_ons"."audience" in ('joined','feedback')),
	CONSTRAINT "add_ons_link_https" CHECK ("add_ons"."link" like 'https://%'),
	CONSTRAINT "add_ons_picture_path_local" CHECK ("add_ons"."picture_path" is null or "add_ons"."picture_path" ~ '^/add-ons/[a-z0-9-]+\.(jpg|png|webp)$')
);
--> statement-breakpoint
CREATE TABLE "outreach_chairs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"city" text,
	"state" text,
	"stage_override" text,
	"stage_override_at" timestamp with time zone,
	"unsubscribed_at" timestamp with time zone,
	"joined_site_id" uuid,
	"joined_at" timestamp with time zone,
	"feedback" jsonb,
	"feedback_at" timestamp with time zone,
	"added_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_chairs_email_lowercase" CHECK ("outreach_chairs"."email" = lower("outreach_chairs"."email")),
	CONSTRAINT "outreach_chairs_stage_valid" CHECK ("outreach_chairs"."stage_override" is null or "outreach_chairs"."stage_override" in ('invited','joined','feedback'))
);
--> statement-breakpoint
CREATE TABLE "outreach_messages" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"chair_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"add_on_id" uuid,
	"status" text NOT NULL,
	"subject" text NOT NULL,
	"sent_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_messages_kind_valid" CHECK ("outreach_messages"."kind" in ('invitation','feedback','addon')),
	CONSTRAINT "outreach_messages_status_valid" CHECK ("outreach_messages"."status" in ('sent','logged','failed'))
);
--> statement-breakpoint
CREATE TABLE "outreach_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"questions" jsonb NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_settings_one_row" CHECK ("outreach_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "outreach_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chair_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"sent_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outreach_tokens_purpose_valid" CHECK ("outreach_tokens"."purpose" in ('join','feedback','unsubscribe'))
);
--> statement-breakpoint
CREATE TABLE "platform_form_hits" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"form" text NOT NULL,
	"address_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "add_on_asks" ADD CONSTRAINT "add_on_asks_add_on_id_add_ons_id_fk" FOREIGN KEY ("add_on_id") REFERENCES "public"."add_ons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "add_on_asks" ADD CONSTRAINT "add_on_asks_asking_site_id_sites_id_fk" FOREIGN KEY ("asking_site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "add_on_asks" ADD CONSTRAINT "add_on_asks_asked_by_user_id_users_id_fk" FOREIGN KEY ("asked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_logo_file_id_files_id_fk" FOREIGN KEY ("logo_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_picture_file_id_files_id_fk" FOREIGN KEY ("picture_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "add_ons" ADD CONSTRAINT "add_ons_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_chairs" ADD CONSTRAINT "outreach_chairs_joined_site_id_sites_id_fk" FOREIGN KEY ("joined_site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_chairs" ADD CONSTRAINT "outreach_chairs_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_messages" ADD CONSTRAINT "outreach_messages_chair_id_outreach_chairs_id_fk" FOREIGN KEY ("chair_id") REFERENCES "public"."outreach_chairs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_messages" ADD CONSTRAINT "outreach_messages_add_on_id_add_ons_id_fk" FOREIGN KEY ("add_on_id") REFERENCES "public"."add_ons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_messages" ADD CONSTRAINT "outreach_messages_sent_by_user_id_users_id_fk" FOREIGN KEY ("sent_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_settings" ADD CONSTRAINT "outreach_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_tokens" ADD CONSTRAINT "outreach_tokens_chair_id_outreach_chairs_id_fk" FOREIGN KEY ("chair_id") REFERENCES "public"."outreach_chairs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outreach_tokens" ADD CONSTRAINT "outreach_tokens_sent_by_user_id_users_id_fk" FOREIGN KEY ("sent_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "add_on_asks_once_a_day" ON "add_on_asks" USING btree ("add_on_id","asking_site_id","asked_on");--> statement-breakpoint
CREATE UNIQUE INDEX "add_ons_seed_key" ON "add_ons" USING btree ("seed_key");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_chairs_email_key" ON "outreach_chairs" USING btree ("email");--> statement-breakpoint
CREATE INDEX "outreach_messages_chair_idx" ON "outreach_messages" USING btree ("chair_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outreach_tokens_hash_key" ON "outreach_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "outreach_tokens_chair_idx" ON "outreach_tokens" USING btree ("chair_id");--> statement-breakpoint
CREATE INDEX "platform_form_hits_idx" ON "platform_form_hits" USING btree ("form","address_hash","created_at");