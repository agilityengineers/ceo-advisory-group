-- Rename the owner's starter address slug from "clarence" to "clarence-williams".
-- Safe and idempotent: leaves sites.id and all child tables untouched, and is a no-op
-- if the site was already renamed or created directly as "clarence-williams".
UPDATE "sites"
SET "slug" = 'clarence-williams',
    "updated_at" = now()
WHERE "slug" = 'clarence'
  AND NOT EXISTS (SELECT 1 FROM "sites" WHERE "slug" = 'clarence-williams');
