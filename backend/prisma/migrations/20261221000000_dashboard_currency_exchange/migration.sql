-- TZ v1.2 Stage 1: ExchangeRate, CurrencyExchange, and additive currency columns on payments & product_batches.

-- CreateEnum
CREATE TYPE "ExchangeRateSource" AS ENUM ('CBU', 'BANK', 'MANUAL');

-- AlterTable: payments (additive nullable columns for cross-currency settlements)
ALTER TABLE "payments"
  ADD COLUMN IF NOT EXISTS "currency" TEXT,
  ADD COLUMN IF NOT EXISTS "exchange_rate" DECIMAL(15,4),
  ADD COLUMN IF NOT EXISTS "applied_amount" DECIMAL(15,2);

-- AlterTable: product_batches (additive nullable columns for native batch cost currency)
ALTER TABLE "product_batches"
  ADD COLUMN IF NOT EXISTS "unit_cost_orig" DECIMAL(17,4),
  ADD COLUMN IF NOT EXISTS "cost_currency" TEXT,
  ADD COLUMN IF NOT EXISTS "unit_cost_uzs" DECIMAL(17,4);

-- CreateTable: exchange_rates
CREATE TABLE "exchange_rates" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT,
    "currency" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "rate" DECIMAL(15,4) NOT NULL,
    "source" "ExchangeRateSource" NOT NULL DEFAULT 'CBU',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable: currency_exchanges
CREATE TABLE "currency_exchanges" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "doc_number" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "from_account_id" TEXT NOT NULL,
    "from_amount" DECIMAL(15,2) NOT NULL,
    "to_account_id" TEXT NOT NULL,
    "to_amount" DECIMAL(15,2) NOT NULL,
    "rate" DECIMAL(15,4) NOT NULL,
    "rate_source" "ExchangeRateSource" NOT NULL DEFAULT 'CBU',
    "fee_amount" DECIMAL(15,2),
    "fee_currency" TEXT,
    "comment" TEXT,
    "responsible_user_id" TEXT,
    "status" "TransactionStatus" NOT NULL DEFAULT 'POSTED',
    "reversed_of_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "currency_exchanges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "exchange_rates_tenant_id_currency_date_source_key" ON "exchange_rates"("tenant_id", "currency", "date", "source");
CREATE INDEX "exchange_rates_currency_date_idx" ON "exchange_rates"("currency", "date");

CREATE UNIQUE INDEX "currency_exchanges_reversed_of_id_key" ON "currency_exchanges"("reversed_of_id");
CREATE UNIQUE INDEX "currency_exchanges_tenant_id_doc_number_key" ON "currency_exchanges"("tenant_id", "doc_number");
CREATE INDEX "currency_exchanges_tenant_id_date_idx" ON "currency_exchanges"("tenant_id", "date");
CREATE INDEX "currency_exchanges_tenant_id_status_idx" ON "currency_exchanges"("tenant_id", "status");

-- AddForeignKey
ALTER TABLE "exchange_rates" ADD CONSTRAINT "exchange_rates_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "currency_exchanges" ADD CONSTRAINT "currency_exchanges_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "currency_exchanges" ADD CONSTRAINT "currency_exchanges_from_account_id_fkey" FOREIGN KEY ("from_account_id") REFERENCES "cash_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "currency_exchanges" ADD CONSTRAINT "currency_exchanges_to_account_id_fkey" FOREIGN KEY ("to_account_id") REFERENCES "cash_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "currency_exchanges" ADD CONSTRAINT "currency_exchanges_reversed_of_id_fkey" FOREIGN KEY ("reversed_of_id") REFERENCES "currency_exchanges"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
