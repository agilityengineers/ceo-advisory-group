ALTER TABLE "email_log" ADD COLUMN "delivery" text;--> statement-breakpoint
ALTER TABLE "email_log" ADD COLUMN "delivery_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "email_log" ADD COLUMN "delivery_detail" text;--> statement-breakpoint
ALTER TABLE "speakers" ADD COLUMN "contact_email" text;--> statement-breakpoint
ALTER TABLE "speakers" ADD COLUMN "link_emailed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "email_log_created_idx" ON "email_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "email_log_provider_message_idx" ON "email_log" USING btree ("provider_message_id");--> statement-breakpoint
ALTER TABLE "email_log" ADD CONSTRAINT "email_log_delivery_valid" CHECK ("email_log"."delivery" is null or "email_log"."delivery" in ('deferred','delivered','bounced','dropped','spam'));