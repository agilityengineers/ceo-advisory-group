CREATE TABLE "landing_page_deletions" (
	"site_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"deleted_by_user_id" uuid,
	"deleted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "landing_page_deletions_site_id_slug_pk" PRIMARY KEY("site_id","slug"),
	CONSTRAINT "landing_page_deletions_slug_format" CHECK ("landing_page_deletions"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,58}[a-z0-9])?$')
);
--> statement-breakpoint
ALTER TABLE "landing_page_deletions" ADD CONSTRAINT "landing_page_deletions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "landing_page_deletions" ADD CONSTRAINT "landing_page_deletions_deleted_by_user_id_users_id_fk" FOREIGN KEY ("deleted_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;