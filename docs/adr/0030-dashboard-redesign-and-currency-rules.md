# 30. Dashboard Redesign & Multi-Currency Operational Rules (TZ v1.2)

## Status
Accepted (2026-12-21)

## Context
TZ v1.2 («Bosh sahifa» moduli) identified cross-currency mixing on the home screen (sales shown in USD alongside UZS profit), duplicate «Hisobotlar» navigation between the sidebar and Accounting, missing currency-conversion separation, and ambiguity around cross-currency payments and FX-converted batch costs.

## Decisions

1. **Single source of truth & consistency (`Test G`)**:
   - Both Bosh sahifa (`GET /api/dashboard/summary`) and Buxgalteriya «Valyuta bo'yicha» (`GET /api/accounting/reports/by-currency`) read from the same shared aggregate functions (`backend/src/common/finance/currency-aggregates.ts`).
   - Official accounting reports remain in UZS per statutory rules; the «Valyuta bo'yicha» view mirrors Bosh sahifa per currency.

2. **Strict currency segregation**:
   - Cash (`Pul`), Sales (`Sotuv`), Profit (`Foyda`), and Debts (`Qarzlar`) are always reported per currency (`UZS`, then `USD`). Cross-currency totals are never summed, and customer/supplier debts are never netted.
   - Optional approximate UZS equivalents appear strictly inside hover tooltips when `Company.settings.dashboard.showUzsEquivalentTooltip` is enabled.

3. **Batch cost currency conversion on sale**:
   - Purchase receipts populate `unitCostOrig`, `costCurrency`, and `unitCostUzs` on `ProductBatch`.
   - When a batch cost is denominated in UZS and consumed by a USD sale, profit converts COGS at the sale invoice's exchange rate and flags the row with `costFxConverted: true` («kurs bilan hisoblangan»).

4. **Cross-currency payment rule**:
   - Standard payments match the source document currency.
   - When a payment is accepted in another currency, the payment records `currency`, `exchangeRate`, and `appliedAmount` (converted into the document's currency), and closes the debt/invoice allocation in the document's currency while crediting cash in the payment's native currency.

5. **Currency conversion (`Konvertatsiya`)**:
   - Currency changes happen exclusively via `CurrencyExchange` documents (atomic two-account update, optional fee expensed to account `9430`, storno-only cancellation).
   - Exchange rates are synced daily from the Central Bank of Uzbekistan (`CBU`) with manual/bank override allowed per document. Revaluation/FX gain-loss accounting is deferred to v2.

6. **Single Reports Hub**:
   - `/accounting/reports` is the single canonical Reports center («Hisobotlar»).
   - The sidebar `/analytics` link is named «Analitika» (UZ) / «Аналитика» (RU) and links directly to `/accounting/reports`.

7. **Configurable attention thresholds**:
   - `Company.settings.dashboard` holds `overdueCustomerDays` (default `30`), `upcomingSupplierDays` (default `3`), and `showUzsEquivalentTooltip` (default `true`), configurable via `GET/PUT /api/dashboard/settings`.
