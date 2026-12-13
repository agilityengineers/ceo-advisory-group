-- The owner's own chair site is his as a Vistage chair. Where nothing has
-- been chosen yet, it gives visitors his Vistage address, and replies to
-- the email it sends in his name go there. Runs once and never replaces a
-- choice already made; a no-op on a platform that has no such site.
UPDATE "chair_profiles" AS p
SET "public_email" = 'clarence.williams@vistagechair.com',
    "updated_at" = now()
FROM "sites" AS s
WHERE s."id" = p."site_id"
  AND s."slug" = 'clarence-williams'
  AND coalesce(p."public_email", '') = ''
  AND lower(coalesce(p."first_name", '')) = 'clarence'
  AND lower(coalesce(p."last_name", '')) = 'williams';
--> statement-breakpoint
UPDATE "site_email_settings" AS e
SET "reply_to" = 'clarence.williams@vistagechair.com',
    "updated_at" = now()
FROM "sites" AS s
WHERE s."id" = e."site_id"
  AND s."slug" = 'clarence-williams'
  AND coalesce(e."reply_to", '') = '';
--> statement-breakpoint
-- The same for a first sign-in still to come: the profile waiting on his invitation.
UPDATE "invitations" AS i
SET "meta" = jsonb_set(i."meta", '{profile,publicEmail}', '"clarence.williams@vistagechair.com"'::jsonb)
FROM "sites" AS s
WHERE s."id" = i."site_id"
  AND s."slug" = 'clarence-williams'
  AND i."status" = 'pending'
  AND i."role" = 'chair'
  AND lower(i."meta" #>> '{profile,firstName}') = 'clarence'
  AND lower(i."meta" #>> '{profile,lastName}') = 'williams'
  AND coalesce(i."meta" #>> '{profile,publicEmail}', '') = '';
