/**
 * One-time / nightly reconciliation script for Sales Orders payment totals (TZ §5.3 & §5.4).
 *
 * Compares every order's stored `paidAmount` against effective (non-cancelled)
 * payments linked directly to the order or to its sales invoices (deduplicated).
 * Reports how many orders were fixed, unchanged, or skipped due to missing FX rate.
 *
 * Usage:
 *   npx ts-node -r tsconfig-paths/register scripts/reconcile-sales-orders.ts [--apply]
 */
import { PrismaService } from '../src/common/prisma';
import {
  computeOrderPaymentMetrics,
  sumOrderEffectivePayments,
} from '../../shared/sales/order-status';

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaService();
  await prisma.$connect();

  try {
    const orders = await prisma.salesOrder.findMany({
      include: {
        payments: {
          select: {
            id: true,
            amount: true,
            currency: true,
            exchangeRate: true,
            appliedAmount: true,
            cancelledAt: true,
          },
        },
        salesInvoices: {
          where: { status: { not: 'CANCELLED' } },
          select: {
            id: true,
            payments: {
              select: {
                id: true,
                amount: true,
                currency: true,
                exchangeRate: true,
                appliedAmount: true,
                cancelledAt: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    let fixed = 0;
    let unchanged = 0;
    let skipped = 0;

    for (const order of orders) {
      const invoicePayments = order.salesInvoices.flatMap(
        (inv) => inv.payments,
      );
      const effective = sumOrderEffectivePayments({
        orderCurrency: order.currency,
        orderExchangeRate: order.exchangeRate,
        orderPayments: order.payments,
        invoicePayments,
      });

      const missingRate = effective.skippedPayments.some(
        (p) => p.reason === 'MISSING_RATE',
      );
      if (missingRate) {
        skipped++;
        console.warn(
          `[SKIP] ${order.orderNumber} (${order.id}): missing FX rate for cross-currency payment`,
        );
        continue;
      }

      const prevPaid = Number(order.paidAmount);
      const diff = Math.abs(prevPaid - effective.paidAmount);
      if (diff <= 0.009) {
        unchanged++;
        continue;
      }

      const metrics = computeOrderPaymentMetrics({
        totalAmount: order.totalAmount,
        paidAmount: effective.paidAmount,
        currency: order.currency,
      });

      console.log(
        `[${apply ? 'FIX' : 'DRY-RUN'}] ${order.orderNumber} (${order.currency}): ${prevPaid} -> ${effective.paidAmount} (${metrics.paymentStatus})`,
      );

      if (apply) {
        await prisma.$transaction(async (tx) => {
          await tx.salesOrder.update({
            where: { id: order.id },
            data: { paidAmount: effective.paidAmount },
          });
          await tx.auditLog.create({
            data: {
              tenantId: order.tenantId,
              entityType: 'SalesOrder',
              entityId: order.id,
              action: 'UPDATE',
              oldValue: { paidAmount: prevPaid },
              newValue: {
                source: 'RECONCILE_PAYMENT',
                paidAmount: effective.paidAmount,
                paymentStatus: metrics.paymentStatus,
              },
            },
          });
        });
      }
      fixed++;
    }

    console.log(
      `\nSummary (${apply ? 'APPLIED' : 'DRY-RUN'}): total=${orders.length}, fixed=${fixed}, unchanged=${unchanged}, skipped=${skipped}`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
