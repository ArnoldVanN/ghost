ALTER TABLE "user_ssh_key" ADD COLUMN "oauth_scopes" text[];--> statement-breakpoint
ALTER TABLE "user_ssh_signing_key" ADD COLUMN "oauth_client_id" text;--> statement-breakpoint
ALTER TABLE "pull_request" ADD COLUMN "head_pushed_sha" text;--> statement-breakpoint
-- `head_sha` is the head as last seen, which is what the recorded pusher pushed unless a push is being recorded right now.
UPDATE "pull_request" SET "head_pushed_sha" = "head_sha" WHERE "head_pushed_by_id" IS NOT NULL;--> statement-breakpoint
-- A key keeps what its app may still do. An app whose grant is gone leaves an empty list, which reaches public repositories only.
UPDATE "user_ssh_key" k
SET "oauth_scopes" = ARRAY(
  SELECT jsonb_array_elements_text(coalesce(a."permissions"::jsonb->'scopes', '[]'::jsonb))
  FROM "apikey" a
  WHERE a."reference_id" = k."user_id" AND a."metadata"::jsonb->>'oauthClientId' = k."oauth_client_id"
  UNION
  SELECT unnest(r."scopes")
  FROM "oauth_app_refresh_token" r
  WHERE r."user_id" = k."user_id" AND r."client_id" = k."oauth_client_id" AND r."expires_at" > now()
)
WHERE k."oauth_client_id" IS NOT NULL;
