-- Per-device sign-in sessions with rotating refresh tokens (only SHA-256 hashes
-- are stored). Access tokens carry the session id, so revoking a row signs
-- that device out. Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS "auth_sessions" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "token_hash" TEXT NOT NULL,
    "previous_token_hash" TEXT,
    "rotated_at" TIMESTAMP(3),
    "platform" TEXT NOT NULL DEFAULT 'unknown',
    "device_name" TEXT,
    "user_agent" TEXT,
    "ip_address" TEXT,
    "impersonated_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,

    CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "auth_sessions_token_hash_key" ON "auth_sessions"("token_hash");

CREATE UNIQUE INDEX IF NOT EXISTS "auth_sessions_previous_token_hash_key" ON "auth_sessions"("previous_token_hash");

CREATE INDEX IF NOT EXISTS "auth_sessions_user_id_revoked_at_idx" ON "auth_sessions"("user_id", "revoked_at");

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'auth_sessions_user_id_fkey'
    ) THEN
        ALTER TABLE "auth_sessions"
            ADD CONSTRAINT "auth_sessions_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
