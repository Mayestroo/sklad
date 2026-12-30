-- Add SALES_AGENT (Sotuv agenti) and DEALER (Diller) to CounterpartyType.
-- Idempotent: safe to run again.

ALTER TYPE "CounterpartyType" ADD VALUE IF NOT EXISTS 'SALES_AGENT';
ALTER TYPE "CounterpartyType" ADD VALUE IF NOT EXISTS 'DEALER';
