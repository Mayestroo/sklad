-- Complete TZ "Sotuvlar › Buyurtmalar (holatlar va to'lov hisobi)":
-- 1. Add DRAFT (Qoralama) and DELIVERED (Yetkazilgan) values to SalesOrderStatus.
-- 2. Add cancel_reason column to sales_orders.
-- 3. Create order_status_history table for immutable workflow audit trail.
-- Idempotent: safe to run again.

DO $$
BEGIN
  ALTER TYPE "SalesOrderStatus" ADD VALUE IF NOT EXISTS 'DRAFT' BEFORE 'NEW';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TYPE "SalesOrderStatus" ADD VALUE IF NOT EXISTS 'DELIVERED' AFTER 'SHIPPED';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "sales_orders"
  ADD COLUMN IF NOT EXISTS "cancel_reason" TEXT;

CREATE TABLE IF NOT EXISTS "order_status_history" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "order_id" TEXT NOT NULL,
  "from_status" "SalesOrderStatus",
  "to_status" "SalesOrderStatus" NOT NULL,
  "user_id" TEXT,
  "comment" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "order_status_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "order_status_history_tenant_id_idx"
  ON "order_status_history" ("tenant_id");

CREATE INDEX IF NOT EXISTS "order_status_history_order_id_idx"
  ON "order_status_history" ("order_id");

DO $$
BEGIN
  ALTER TABLE "order_status_history"
    ADD CONSTRAINT "order_status_history_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "companies"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "order_status_history"
    ADD CONSTRAINT "order_status_history_order_id_fkey"
    FOREIGN KEY ("order_id") REFERENCES "sales_orders"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE "order_status_history"
    ADD CONSTRAINT "order_status_history_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
