ALTER TABLE "chair_pages" ADD COLUMN "about_media" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD COLUMN "about_picture_file_id" uuid;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD COLUMN "about_picture_alt" text;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD CONSTRAINT "chair_pages_about_picture_file_id_files_id_fk" FOREIGN KEY ("about_picture_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chair_pages" ADD CONSTRAINT "chair_pages_about_media_valid" CHECK ("chair_pages"."about_media" in ('none','picture','video'));