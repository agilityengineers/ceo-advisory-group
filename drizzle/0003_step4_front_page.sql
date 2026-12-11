CREATE TABLE "site_feed_cache" (
	"site_id" uuid NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'ok' NOT NULL,
	"error" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_feed_cache_site_id_url_pk" PRIMARY KEY("site_id","url"),
	CONSTRAINT "site_feed_cache_status_valid" CHECK ("site_feed_cache"."status" in ('ok','failed'))
);
--> statement-breakpoint
CREATE TABLE "site_front_pages" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"published_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chair_profiles" ADD COLUMN "vistage_url" text;--> statement-breakpoint
ALTER TABLE "site_feed_cache" ADD CONSTRAINT "site_feed_cache_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_front_pages" ADD CONSTRAINT "site_front_pages_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_front_pages" ADD CONSTRAINT "site_front_pages_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;