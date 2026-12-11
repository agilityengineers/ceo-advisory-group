CREATE TABLE "speaker_access_tries" (
	"site_id" uuid NOT NULL,
	"address_hash" text NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speaker_access_tries_site_id_address_hash_pk" PRIMARY KEY("site_id","address_hash")
);
--> statement-breakpoint
CREATE TABLE "speaker_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"speaker_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"meeting_page_id" uuid,
	"event_id" uuid,
	"talk_id" text,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speaker_attachments_kind_valid" CHECK ("speaker_attachments"."kind" in ('meeting','event')),
	CONSTRAINT "speaker_attachments_target" CHECK (("speaker_attachments"."kind" = 'meeting' and "speaker_attachments"."meeting_page_id" is not null and "speaker_attachments"."event_id" is null) or ("speaker_attachments"."kind" = 'event' and "speaker_attachments"."event_id" is not null and "speaker_attachments"."meeting_page_id" is null))
);
--> statement-breakpoint
CREATE TABLE "speaker_list_settings" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"show_past" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "speakers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"published_by_user_id" uuid,
	"members_key" text NOT NULL,
	"access_on" boolean DEFAULT false NOT NULL,
	"access_code_hash" text,
	"access_code_set_at" timestamp with time zone,
	"access_secret" text NOT NULL,
	"access_failures" integer DEFAULT 0 NOT NULL,
	"access_locked_until" timestamp with time zone,
	"submission" jsonb,
	"submission_status" text DEFAULT 'none' NOT NULL,
	"submission_sent_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "speakers_status_valid" CHECK ("speakers"."status" in ('draft','published')),
	CONSTRAINT "speakers_slug_format" CHECK ("speakers"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
	CONSTRAINT "speakers_published_has_copy" CHECK ("speakers"."status" = 'draft' or "speakers"."published" is not null),
	CONSTRAINT "speakers_submission_status_valid" CHECK ("speakers"."submission_status" in ('none','saved','sent'))
);
--> statement-breakpoint
ALTER TABLE "speaker_access_tries" ADD CONSTRAINT "speaker_access_tries_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_attachments" ADD CONSTRAINT "speaker_attachments_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_attachments" ADD CONSTRAINT "speaker_attachments_speaker_id_speakers_id_fk" FOREIGN KEY ("speaker_id") REFERENCES "public"."speakers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_attachments" ADD CONSTRAINT "speaker_attachments_meeting_page_id_meeting_pages_id_fk" FOREIGN KEY ("meeting_page_id") REFERENCES "public"."meeting_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_attachments" ADD CONSTRAINT "speaker_attachments_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speaker_list_settings" ADD CONSTRAINT "speaker_list_settings_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "speakers" ADD CONSTRAINT "speakers_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "speaker_attachments_speaker_idx" ON "speaker_attachments" USING btree ("site_id","speaker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speaker_attachments_one_per_meeting" ON "speaker_attachments" USING btree ("meeting_page_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speaker_attachments_event_speaker_key" ON "speaker_attachments" USING btree ("event_id","speaker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "speakers_site_slug_key" ON "speakers" USING btree ("site_id","slug");--> statement-breakpoint
CREATE INDEX "speakers_site_idx" ON "speakers" USING btree ("site_id","status");