-- Reports module (ADR 0031, TZ v1.0). Idempotent: safe to run again.

CREATE TABLE IF NOT EXISTS "report_archive" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "report_code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "parent_id" TEXT,
    "title_uz" TEXT NOT NULL,
    "title_ru" TEXT NOT NULL,
    "locale" "Language" NOT NULL DEFAULT 'uz',
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "filters" JSONB NOT NULL DEFAULT '{}',
    "currency_mode" TEXT NOT NULL,
    "summary_text" TEXT NOT NULL,
    "preparer_note" TEXT,
    "payload_json" JSONB NOT NULL,
    "payload_hash" TEXT NOT NULL,
    "source_as_of" TIMESTAMP(3) NOT NULL,
    "prepared_by_id" TEXT NOT NULL,
    "submitted_to" TEXT,
    "submitted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "files_json" JSONB NOT NULL DEFAULT '[]',
    "hidden_at" TIMESTAMP(3),
    "hidden_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_archive_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "report_share_links" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "archive_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "password_hash" TEXT,
    "revoked_at" TIMESTAMP(3),
    "revoked_by_id" TEXT,
    "created_by_id" TEXT NOT NULL,
    "view_count" INTEGER NOT NULL DEFAULT 0,
    "last_viewed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_share_links_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "report_schedules" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "report_code" TEXT NOT NULL,
    "cron_rule" TEXT NOT NULL,
    "period_rule" TEXT NOT NULL,
    "recipients" JSONB NOT NULL DEFAULT '[]',
    "format" TEXT NOT NULL,
    "locale" "Language" NOT NULL DEFAULT 'uz',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "next_run_at" TIMESTAMP(3) NOT NULL,
    "last_run_at" TIMESTAMP(3),
    "last_status" TEXT,
    "last_error" TEXT,
    "created_by_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_schedules_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "report_export_jobs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "report_code" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "locale" "Language" NOT NULL DEFAULT 'uz',
    "params_json" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "storage_key" TEXT,
    "file_name" TEXT,
    "size_bytes" INTEGER,
    "error_message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "report_export_jobs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "report_user_preferences" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "report_code" TEXT NOT NULL,
    "is_favorite" BOOLEAN NOT NULL DEFAULT false,
    "last_opened_at" TIMESTAMP(3),

    CONSTRAINT "report_user_preferences_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX IF NOT EXISTS "report_archive_tenant_id_report_code_period_from_period_to_idx"
  ON "report_archive"("tenant_id", "report_code", "period_from", "period_to");
CREATE INDEX IF NOT EXISTS "report_archive_tenant_id_submitted_at_idx"
  ON "report_archive"("tenant_id", "submitted_at");

CREATE UNIQUE INDEX IF NOT EXISTS "report_share_links_token_key"
  ON "report_share_links"("token");
CREATE INDEX IF NOT EXISTS "report_share_links_tenant_id_archive_id_idx"
  ON "report_share_links"("tenant_id", "archive_id");

CREATE INDEX IF NOT EXISTS "report_schedules_is_active_next_run_at_idx"
  ON "report_schedules"("is_active", "next_run_at");
CREATE INDEX IF NOT EXISTS "report_schedules_tenant_id_idx"
  ON "report_schedules"("tenant_id");

CREATE INDEX IF NOT EXISTS "report_export_jobs_tenant_id_user_id_created_at_idx"
  ON "report_export_jobs"("tenant_id", "user_id", "created_at");

CREATE UNIQUE INDEX IF NOT EXISTS "report_user_preferences_tenant_id_user_id_report_code_key"
  ON "report_user_preferences"("tenant_id", "user_id", "report_code");
CREATE INDEX IF NOT EXISTS "report_user_preferences_tenant_id_user_id_idx"
  ON "report_user_preferences"("tenant_id", "user_id");

-- Foreign keys (guarded for idempotency)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_archive_tenant_id_fkey') THEN
    ALTER TABLE "report_archive"
      ADD CONSTRAINT "report_archive_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_archive_parent_id_fkey') THEN
    ALTER TABLE "report_archive"
      ADD CONSTRAINT "report_archive_parent_id_fkey"
      FOREIGN KEY ("parent_id") REFERENCES "report_archive"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_share_links_tenant_id_fkey') THEN
    ALTER TABLE "report_share_links"
      ADD CONSTRAINT "report_share_links_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_share_links_archive_id_fkey') THEN
    ALTER TABLE "report_share_links"
      ADD CONSTRAINT "report_share_links_archive_id_fkey"
      FOREIGN KEY ("archive_id") REFERENCES "report_archive"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_schedules_tenant_id_fkey') THEN
    ALTER TABLE "report_schedules"
      ADD CONSTRAINT "report_schedules_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_export_jobs_tenant_id_fkey') THEN
    ALTER TABLE "report_export_jobs"
      ADD CONSTRAINT "report_export_jobs_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_user_preferences_tenant_id_fkey') THEN
    ALTER TABLE "report_user_preferences"
      ADD CONSTRAINT "report_user_preferences_tenant_id_fkey"
      FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- Check constraints (explicit currencyMode / format / status guards)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_archive_currency_mode_chk') THEN
    ALTER TABLE "report_archive"
      ADD CONSTRAINT "report_archive_currency_mode_chk"
      CHECK ("currency_mode" IN ('ALL_SEPARATED', 'UZS', 'USD'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_schedules_format_chk') THEN
    ALTER TABLE "report_schedules"
      ADD CONSTRAINT "report_schedules_format_chk"
      CHECK ("format" IN ('PDF', 'XLSX'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'report_export_jobs_status_chk') THEN
    ALTER TABLE "report_export_jobs"
      ADD CONSTRAINT "report_export_jobs_status_chk"
      CHECK ("status" IN ('PENDING', 'RUNNING', 'DONE', 'FAILED'));
  END IF;
END $$;

-- Reports permissions (keep in sync with permission-catalog.ts).
INSERT INTO "permissions" ("id", "module", "action", "slug", "description")
VALUES
  (gen_random_uuid()::text, 'reports', 'VIEW', 'reports:view',
   '{"uz": "Hisobotlarni ko''rish va yuklab olish", "ru": "Просмотр и скачивание отчётов"}'::jsonb),
  (gen_random_uuid()::text, 'reports', 'CREATE', 'reports:create',
   '{"uz": "Hisobotni topshirish va ulashish havolasi yaratish", "ru": "Отправка отчёта в архив и создание ссылок доступа"}'::jsonb),
  (gen_random_uuid()::text, 'reports', 'EDIT', 'reports:edit',
   '{"uz": "Hisobot jadvali va sozlamalarini boshqarish", "ru": "Управление расписанием и настройками отчётов"}'::jsonb),
  (gen_random_uuid()::text, 'reports', 'DELETE', 'reports:delete',
   '{"uz": "Arxivdagi hisobotni yashirish", "ru": "Скрытие архивного отчёта"}'::jsonb)
ON CONFLICT ("slug") DO NOTHING;

-- Assign to system roles matching SYSTEM_ROLES in permission-catalog.ts.
INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p ON p."module" = 'reports'
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true
   AND (
     (r."slug" IN ('super_admin', 'company_admin'))
     OR (r."slug" = 'accountant' AND p."action" IN ('VIEW', 'CREATE', 'EDIT'))
     OR (r."slug" IN ('warehouse_manager', 'salesperson') AND p."action" IN ('VIEW', 'CREATE'))
     OR (r."slug" IN ('cashier', 'viewer') AND p."action" = 'VIEW')
   )
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
