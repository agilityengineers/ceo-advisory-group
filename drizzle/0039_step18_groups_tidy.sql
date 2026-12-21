ALTER TABLE "ta_verifications" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE "ta_verifications" CASCADE;--> statement-breakpoint
ALTER TABLE "groups" DROP CONSTRAINT "groups_member_id_site_members_id_fk";
--> statement-breakpoint
DROP INDEX "groups_site_member_idx";--> statement-breakpoint
ALTER TABLE "groups" DROP COLUMN "member_id";--> statement-breakpoint
ALTER TABLE "groups" DROP COLUMN "name";