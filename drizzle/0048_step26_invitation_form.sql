CREATE TABLE "dashboard_group_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"program_id" text,
	"is_other" boolean DEFAULT false NOT NULL,
	"name" text NOT NULL,
	"offered" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_group_types_other_alone" CHECK (not "dashboard_group_types"."is_other" or "dashboard_group_types"."program_id" is null)
);
--> statement-breakpoint
CREATE TABLE "dashboard_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"label" text NOT NULL,
	"short_label" text DEFAULT '' NOT NULL,
	"placeholder" text DEFAULT '' NOT NULL,
	"kind" text NOT NULL,
	"choices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"has_other" boolean DEFAULT false NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"asked" boolean DEFAULT true NOT NULL,
	"purpose" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_questions_kind_valid" CHECK ("dashboard_questions"."kind" in ('short','long','yesno','one','many')),
	CONSTRAINT "dashboard_questions_purpose_valid" CHECK ("dashboard_questions"."purpose" is null or "dashboard_questions"."purpose" in ('domain','area','group_types'))
);
--> statement-breakpoint
CREATE TABLE "dashboard_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dashboard_id" uuid NOT NULL,
	"name" text NOT NULL,
	"company" text NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"arrived_on" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dashboard_requests_email_lowercase" CHECK ("dashboard_requests"."email" = lower("dashboard_requests"."email"))
);
--> statement-breakpoint
ALTER TABLE "dashboard_group_types" ADD CONSTRAINT "dashboard_group_types_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_group_types" ADD CONSTRAINT "dashboard_group_types_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_questions" ADD CONSTRAINT "dashboard_questions_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dashboard_requests" ADD CONSTRAINT "dashboard_requests_dashboard_id_dashboards_id_fk" FOREIGN KEY ("dashboard_id") REFERENCES "public"."dashboards"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_group_types_program_key" ON "dashboard_group_types" USING btree ("dashboard_id","program_id");--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_group_types_one_other" ON "dashboard_group_types" USING btree ("dashboard_id") WHERE "dashboard_group_types"."is_other";--> statement-breakpoint
CREATE INDEX "dashboard_questions_dashboard_idx" ON "dashboard_questions" USING btree ("dashboard_id","sort");--> statement-breakpoint
CREATE UNIQUE INDEX "dashboard_questions_one_purpose" ON "dashboard_questions" USING btree ("dashboard_id","purpose");--> statement-breakpoint
CREATE INDEX "dashboard_requests_dashboard_idx" ON "dashboard_requests" USING btree ("dashboard_id","created_at");--> statement-breakpoint
-- The platform's own data: no site's, event's or advisor's door may read or write it.
REVOKE ALL ON dashboard_questions, dashboard_group_types, dashboard_requests FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON dashboard_questions, dashboard_group_types, dashboard_requests FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE dashboard_questions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dashboard_group_types ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE dashboard_requests ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
-- A Chair Dashboard made before its form existed. One made from now on gets
-- the same questions as it is made (src/server/dashboards.ts).
INSERT INTO dashboard_questions (dashboard_id, label, short_label, placeholder, kind, purpose, sort)
SELECT d.id, q.label, q.short_label, q.placeholder, q.kind, q.purpose, q.sort
FROM dashboards d
CROSS JOIN (VALUES
  ('Your domain, if you have one', 'Domain', 'your-domain.com', 'short', 'domain', 0),
  ('Area you serve', 'Area', 'City and state', 'short', 'area', 1),
  ('What type of group do you have?', 'Type of group', '', 'many', 'group_types', 2),
  ('Do you have more than one group?', 'More than one group', '', 'yesno', NULL, 3),
  ('Do you have a co-chair?', 'Co-chair', '', 'yesno', NULL, 4)
) AS q (label, short_label, placeholder, kind, purpose, sort)
WHERE d.key = 'chair';
