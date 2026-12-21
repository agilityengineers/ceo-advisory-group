CREATE TABLE "site_slack" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"post_kinds" text[] DEFAULT '{guest,lead,event,introduction}'::text[] NOT NULL,
	"last_post_at" timestamp with time zone,
	"last_post_ok" boolean,
	"last_post_error" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_slack_kinds_valid" CHECK ("site_slack"."post_kinds" <@ array['guest','lead','event','introduction']::text[])
);
--> statement-breakpoint
ALTER TABLE "site_slack" ADD CONSTRAINT "site_slack_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;