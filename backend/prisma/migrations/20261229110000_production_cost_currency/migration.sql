-- Store native currency, original amount, and exchange rate on
-- production_document_costs while keeping `amount` in the UZS ledger currency.
-- Idempotent: safe to run again.

ALTER TABLE "production_document_costs"
  ADD COLUMN IF NOT EXISTS "original_amount" DECIMAL(15, 2),
  ADD COLUMN IF NOT EXISTS "currency" TEXT NOT NULL DEFAULT 'UZS',
  ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(15, 4) NOT NULL DEFAULT 1;

UPDATE "production_document_costs"
   SET "original_amount" = "amount"
 WHERE "original_amount" IS NULL;
