-- Standalone selling expenses module (Sotuv xarajatlari / NAS 9410).
-- Idempotent: safe to run again.

DO $$
BEGIN
  CREATE TYPE "SalesExpenseType" AS ENUM ('DELIVERY', 'LOADING', 'COMMISSION', 'MARKETING', 'PACKAGING', 'OTHER');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "sales_expenses" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "doc_number" TEXT NOT NULL,
  "doc_date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "status" "SalesDocStatus" NOT NULL DEFAULT 'DRAFT',
  "expense_type" "SalesExpenseType" NOT NULL,
  "counterparty_id" TEXT,
  "invoice_id" TEXT,
  "amount" DECIMAL(15,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'UZS',
  "exchange_rate" DECIMAL(15,4) NOT NULL DEFAULT 1,
  "vat_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "vat_amount" DECIMAL(15,2) NOT NULL DEFAULT 0,
  "is_paid" BOOLEAN NOT NULL DEFAULT false,
  "cash_account_id" TEXT,
  "comment" TEXT,
  "created_by_id" TEXT,
  "posted_by_id" TEXT,
  "posted_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "sales_expenses_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "sales_expenses_tenant_id_doc_number_key"
  ON "sales_expenses"("tenant_id", "doc_number");
CREATE INDEX IF NOT EXISTS "sales_expenses_tenant_id_idx"
  ON "sales_expenses"("tenant_id");
CREATE INDEX IF NOT EXISTS "sales_expenses_tenant_id_status_idx"
  ON "sales_expenses"("tenant_id", "status");
CREATE INDEX IF NOT EXISTS "sales_expenses_tenant_id_invoice_id_idx"
  ON "sales_expenses"("tenant_id", "invoice_id");

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_counterparty_id_fkey"
    FOREIGN KEY ("counterparty_id") REFERENCES "counterparties"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_invoice_id_fkey"
    FOREIGN KEY ("invoice_id") REFERENCES "sales_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_cash_account_id_fkey"
    FOREIGN KEY ("cash_account_id") REFERENCES "cash_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_created_by_id_fkey"
    FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "sales_expenses"
    ADD CONSTRAINT "sales_expenses_posted_by_id_fkey"
    FOREIGN KEY ("posted_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
