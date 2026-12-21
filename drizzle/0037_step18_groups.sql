CREATE TABLE "group_chairs" (
	"site_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_chairs_group_id_member_id_pk" PRIMARY KEY("group_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "group_verifications" (
	"group_id" uuid PRIMARY KEY NOT NULL,
	"site_id" uuid NOT NULL,
	"status" text DEFAULT 'none' NOT NULL,
	"requested_at" timestamp with time zone,
	"requested_by_user_id" uuid,
	"verified_at" timestamp with time zone,
	"verified_by_user_id" uuid,
	"how_verified" text,
	CONSTRAINT "group_verifications_status_valid" CHECK ("group_verifications"."status" in ('none','requested','verified'))
);
--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "member_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ALTER COLUMN "name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "internal_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "public_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "city" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "state" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "meeting_pages" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "advisor_pages" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "group_chairs" ADD CONSTRAINT "group_chairs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_chairs" ADD CONSTRAINT "group_chairs_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_chairs" ADD CONSTRAINT "group_chairs_member_id_site_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."site_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_verifications" ADD CONSTRAINT "group_verifications_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_verifications" ADD CONSTRAINT "group_verifications_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_verifications" ADD CONSTRAINT "group_verifications_requested_by_user_id_users_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_verifications" ADD CONSTRAINT "group_verifications_verified_by_user_id_users_id_fk" FOREIGN KEY ("verified_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "group_chairs_member_idx" ON "group_chairs" USING btree ("site_id","member_id","sort");--> statement-breakpoint
CREATE INDEX "group_verifications_site_idx" ON "group_verifications" USING btree ("site_id");--> statement-breakpoint
ALTER TABLE "meeting_pages" ADD CONSTRAINT "meeting_pages_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_pages" ADD CONSTRAINT "advisor_pages_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "groups_site_idx" ON "groups" USING btree ("site_id","sort");