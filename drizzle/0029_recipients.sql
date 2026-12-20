CREATE TABLE "recipient_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"meeting_page_id" uuid,
	"event_id" uuid,
	"answer" text NOT NULL,
	"answered_by_user_id" uuid,
	"answered_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recipient_answers_one_page" CHECK (("recipient_answers"."meeting_page_id" is not null) <> ("recipient_answers"."event_id" is not null)),
	CONSTRAINT "recipient_answers_answer_valid" CHECK ("recipient_answers"."answer" in ('added','left'))
);
--> statement-breakpoint
ALTER TABLE "site_members" ADD COLUMN "role_since" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "recipient_answers" ADD CONSTRAINT "recipient_answers_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_answers" ADD CONSTRAINT "recipient_answers_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_answers" ADD CONSTRAINT "recipient_answers_meeting_page_id_meeting_pages_id_fk" FOREIGN KEY ("meeting_page_id") REFERENCES "public"."meeting_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_answers" ADD CONSTRAINT "recipient_answers_event_id_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recipient_answers" ADD CONSTRAINT "recipient_answers_answered_by_user_id_users_id_fk" FOREIGN KEY ("answered_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "recipient_answers_meeting_key" ON "recipient_answers" USING btree ("meeting_page_id","member_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recipient_answers_event_key" ON "recipient_answers" USING btree ("event_id","member_id");--> statement-breakpoint
CREATE INDEX "recipient_answers_site_idx" ON "recipient_answers" USING btree ("site_id");