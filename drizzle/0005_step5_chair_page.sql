CREATE TABLE "chair_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"mode" text DEFAULT 'own' NOT NULL,
	"slug" text NOT NULL,
	"tagline" text,
	"story" text,
	"approach" text,
	"experience" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"show_video" boolean DEFAULT false NOT NULL,
	"video" jsonb,
	"show_quote" boolean DEFAULT false NOT NULL,
	"quote_text" text,
	"quote_name" text,
	"quote_title" text,
	"quote_company" text,
	"show_vistage_link" boolean DEFAULT false NOT NULL,
	"main_button" text DEFAULT 'interview' NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chair_pages_mode_valid" CHECK ("chair_pages"."mode" in ('own','vistage')),
	CONSTRAINT "chair_pages_slug_format" CHECK ("chair_pages"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$'),
	CONSTRAINT "chair_pages_main_button_valid" CHECK ("chair_pages"."main_button" in ('interview','meeting'))
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"name" text NOT NULL,
	"program_id" text,
	"custom_type" text,
	"description" text,
	"links_to" text DEFAULT 'meeting' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "groups_links_to_valid" CHECK ("groups"."links_to" in ('meeting','advisors')),
	CONSTRAINT "groups_one_type" CHECK (("groups"."program_id" is not null) <> ("groups"."custom_type" is not null))
);
--> statement-breakpoint
ALTER TABLE "chair_pages" ADD CONSTRAINT "chair_pages_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD CONSTRAINT "chair_pages_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD CONSTRAINT "chair_pages_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chair_pages_member_key" ON "chair_pages" USING btree ("member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chair_pages_site_slug_key" ON "chair_pages" USING btree ("site_id","slug");--> statement-breakpoint
CREATE INDEX "groups_site_member_idx" ON "groups" USING btree ("site_id","member_id","sort");