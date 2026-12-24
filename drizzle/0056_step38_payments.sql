CREATE TABLE "add_on_prices" (
	"add_on_id" uuid PRIMARY KEY NOT NULL,
	"stripe_price_id" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"every" text NOT NULL,
	"every_count" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "add_on_prices_every_valid" CHECK ("add_on_prices"."every" in ('day','week','month','year'))
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "plan_add_ons" (
	"plan_id" uuid NOT NULL,
	"add_on_id" uuid NOT NULL,
	CONSTRAINT "plan_add_ons_plan_id_add_on_id_pk" PRIMARY KEY("plan_id","add_on_id")
);
--> statement-breakpoint
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"stripe_price_id" text NOT NULL,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"every" text NOT NULL,
	"every_count" integer DEFAULT 1 NOT NULL,
	"gives_full_account" boolean DEFAULT true NOT NULL,
	"offered" boolean DEFAULT true NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_every_valid" CHECK ("plans"."every" in ('day','week','month','year'))
);
--> statement-breakpoint
CREATE TABLE "site_add_on_choices" (
	"owner_site_id" uuid NOT NULL,
	"add_on_id" uuid NOT NULL,
	"included" boolean NOT NULL,
	"set_by_user_id" uuid,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_add_on_choices_owner_site_id_add_on_id_pk" PRIMARY KEY("owner_site_id","add_on_id")
);
--> statement-breakpoint
CREATE TABLE "site_subscriptions" (
	"stripe_subscription_id" text PRIMARY KEY NOT NULL,
	"owner_site_id" uuid NOT NULL,
	"stripe_customer_id" text NOT NULL,
	"status" text NOT NULL,
	"price_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"attached_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "account_level_by" text DEFAULT 'hand' NOT NULL;--> statement-breakpoint
ALTER TABLE "add_on_prices" ADD CONSTRAINT "add_on_prices_add_on_id_add_ons_id_fk" FOREIGN KEY ("add_on_id") REFERENCES "public"."add_ons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_add_ons" ADD CONSTRAINT "plan_add_ons_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_add_ons" ADD CONSTRAINT "plan_add_ons_add_on_id_add_ons_id_fk" FOREIGN KEY ("add_on_id") REFERENCES "public"."add_ons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plans" ADD CONSTRAINT "plans_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_add_on_choices" ADD CONSTRAINT "site_add_on_choices_owner_site_id_sites_id_fk" FOREIGN KEY ("owner_site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_add_on_choices" ADD CONSTRAINT "site_add_on_choices_add_on_id_add_ons_id_fk" FOREIGN KEY ("add_on_id") REFERENCES "public"."add_ons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_add_on_choices" ADD CONSTRAINT "site_add_on_choices_set_by_user_id_users_id_fk" FOREIGN KEY ("set_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_subscriptions" ADD CONSTRAINT "site_subscriptions_owner_site_id_sites_id_fk" FOREIGN KEY ("owner_site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_subscriptions" ADD CONSTRAINT "site_subscriptions_attached_by_user_id_users_id_fk" FOREIGN KEY ("attached_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "add_on_prices_stripe_price_key" ON "add_on_prices" USING btree ("stripe_price_id");--> statement-breakpoint
CREATE UNIQUE INDEX "plans_stripe_price_key" ON "plans" USING btree ("stripe_price_id");--> statement-breakpoint
CREATE INDEX "site_subscriptions_site_idx" ON "site_subscriptions" USING btree ("owner_site_id");--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_account_level_by_valid" CHECK ("sites"."account_level_by" in ('hand','payment'));--> statement-breakpoint
-- Billing is the platform's own data. No site's, event's or advisor's door
-- may read or write it, as with dashboards (0045_step23_dashboards_lock.sql).
REVOKE ALL ON plans, plan_add_ons, add_on_prices, site_subscriptions, site_add_on_choices, payment_events FROM PUBLIC;
--> statement-breakpoint
REVOKE ALL ON plans, plan_add_ons, add_on_prices, site_subscriptions, site_add_on_choices, payment_events FROM app_site, app_event, app_advisor;
--> statement-breakpoint
ALTER TABLE plans ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE plan_add_ons ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE add_on_prices ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE site_subscriptions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE site_add_on_choices ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE payment_events ENABLE ROW LEVEL SECURITY;
