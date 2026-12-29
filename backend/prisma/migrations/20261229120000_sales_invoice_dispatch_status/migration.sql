-- Track physical warehouse dispatch status independently from invoice posting
-- and payment status on sales_invoices. Idempotent: safe to run again.

DO $$
BEGIN
  CREATE TYPE "SalesDispatchStatus" AS ENUM ('NOT_SHIPPED', 'SHIPPED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE "sales_invoices"
  ADD COLUMN IF NOT EXISTS "dispatch_status" "SalesDispatchStatus" NOT NULL DEFAULT 'NOT_SHIPPED',
  ADD COLUMN IF NOT EXISTS "dispatched_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "dispatched_by_id" TEXT;

-- Invoices created from orders that have already been dispatched are marked SHIPPED.
UPDATE "sales_invoices" si
   SET "dispatch_status" = 'SHIPPED',
       "dispatched_at" = COALESCE(si."dispatched_at", si."posted_at", si."created_at")
  FROM "sales_orders" so
 WHERE si."sales_order_id" = so."id"
   AND so."status" IN ('SHIPPED', 'PARTIALLY_SHIPPED', 'COMPLETED')
   AND si."dispatch_status" = 'NOT_SHIPPED';

CREATE INDEX IF NOT EXISTS "sales_invoices_tenant_id_dispatch_status_idx"
  ON "sales_invoices" ("tenant_id", "dispatch_status");

DO $$
BEGIN
  ALTER TABLE "sales_invoices"
    ADD CONSTRAINT "sales_invoices_dispatched_by_id_fkey"
    FOREIGN KEY ("dispatched_by_id") REFERENCES "users"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
