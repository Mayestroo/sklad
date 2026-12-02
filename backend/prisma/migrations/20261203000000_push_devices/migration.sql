-- Phones that receive push notifications (Expo push tokens). Each row is bound
-- to the sign-in session that registered it, so a revoked or signed-out
-- session receives nothing and deleting the session removes the row.
-- Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS "push_devices" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "session_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "locale" "Language" NOT NULL DEFAULT 'uz',
    "events" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "push_devices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "push_devices_token_key" ON "push_devices"("token");

CREATE INDEX IF NOT EXISTS "push_devices_tenant_id_idx" ON "push_devices"("tenant_id");

CREATE INDEX IF NOT EXISTS "push_devices_session_id_idx" ON "push_devices"("session_id");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_devices_tenant_id_fkey') THEN
        ALTER TABLE "push_devices"
            ADD CONSTRAINT "push_devices_tenant_id_fkey"
            FOREIGN KEY ("tenant_id") REFERENCES "companies"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_devices_user_id_fkey') THEN
        ALTER TABLE "push_devices"
            ADD CONSTRAINT "push_devices_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "users"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'push_devices_session_id_fkey') THEN
        ALTER TABLE "push_devices"
            ADD CONSTRAINT "push_devices_session_id_fkey"
            FOREIGN KEY ("session_id") REFERENCES "auth_sessions"("id")
            ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
