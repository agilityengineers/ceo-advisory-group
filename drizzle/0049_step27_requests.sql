CREATE TABLE "dashboard_slack" (
	"dashboard_id" uuid PRIMARY KEY NOT NULL,
	"webhook_ciphertext" text NOT NULL,
	"webhook_last4" text NOT NULL,
	"connected_by_user_id" uuid,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_post_error" text,
	"last_post_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "dashboard_requests" ADD COLUMN "invited_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dashboard_requests" ADD COLUMN "not_now_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "request_email" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "request_slack" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "dashboards" ADD COLUMN "thank_you" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "dashboard_slack" ADD CONSTRAINT "dashboard_slack_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_slack" ADD CONSTRAINT "dashboard_slack_connected_by_user_id_users_id_fk" FOREIGN KEY ("connected_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- The platform's own data: no site's, event's or advisor's door may read or write it.
REVOKE ALL ON dashboard_slack FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON dashboard_slack FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE dashboard_slack ENABLE ROW LEVEL SECURITY;
