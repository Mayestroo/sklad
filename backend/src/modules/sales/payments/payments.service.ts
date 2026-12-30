import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import { PrismaService } from '../../../common/prisma';
import { AuditService } from '../../audit/audit.service';
import { JournalService } from '../../accounting/journal/journal.service';
import { AccountsService } from '../../accounting/accounts/accounts.service';
import { CreatePaymentDto } from '../dto';
import { SalesOrdersService } from '../orders/sales-orders.service';
import {
  CounterpartySettlementSide,
  SalesPaymentStatus,
  SettlementAllocationTarget,
} from '@prisma/client';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import { SettlementAllocationService } from '../../settlements/settlement-allocation.service';
import {
  isCashAccountCompatibleWithSalesPayment,
  requiredAccountTypeForSalesPayment,
} from '../../../../../shared/types/cash-account-policy';
import {
  computePaymentAppliedAmount,
  roundMoney2,
} from '../../../../../shared/sales/order-status';
import { requireExchangeRateForCurrency } from '../../../common/utils/transaction-exchange-rate';

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly journalService: JournalService,
    private readonly salesOrdersService: SalesOrdersService,
    private readonly settlementService: CounterpartySettlementService,
    private readonly settlementAllocationService: SettlementAllocationService,
    private readonly accountsService: AccountsService,
  ) {}

  async registerPayment(
    tenantId: string,
    dto: CreatePaymentDto,
    userId: string,
  ) {
    const counterparty = await this.prisma.counterparty.findFirst({
      where: { id: dto.counterpartyId, tenantId },
    });

    if (!counterparty) {
      throw new NotFoundException('Mijoz topilmadi');
    }
    if (Boolean(dto.invoiceId) === Boolean(dto.orderId)) {
      throw new BadRequestException(
        "To'lov aynan bitta hujjatga: invoice yoki buyurtmaga biriktirilishi kerak",
      );
    }

    let appliedCurrency = dto.currency;
    let appliedAmount = Number(dto.amount);
    let effectiveRateInput = dto.exchangeRate;

    if (dto.invoiceId) {
      const invoice = await this.prisma.salesInvoice.findFirst({
        where: {
          id: dto.invoiceId,
          tenantId,
          counterpartyId: dto.counterpartyId,
          status: 'POSTED',
        },
      });
      if (!invoice) {
        throw new BadRequestException('Sotuv hujjati topilmadi');
      }
      appliedCurrency = invoice.currency;
      if (invoice.currency !== dto.currency) {
        // TZ v1.2 Section 3.4 & 15: cross-currency payment closes debt in the
        // document's native currency using the payment exchange rate (or invoice rate).
        const rateCandidate = Number(dto.exchangeRate ?? invoice.exchangeRate);
        if (!Number.isFinite(rateCandidate) || rateCandidate <= 0) {
          throw new BadRequestException(
            `Boshqa valyutada to‘lov qilish uchun kurs kiritilishi shart (${dto.currency} → ${invoice.currency})`,
          );
        }
        effectiveRateInput = rateCandidate;
        appliedAmount =
          Math.round(
            (dto.currency === 'USD'
              ? Number(dto.amount) * rateCandidate
              : Number(dto.amount) / rateCandidate) * 100,
          ) / 100;
      }
      if (
        Number(invoice.paidAmount) + appliedAmount >
        Number(invoice.totalAmount) + 0.01
      ) {
        throw new BadRequestException(
          "To'lov sotuv hujjatining qolgan qarzidan oshishi mumkin emas",
        );
      }
    }
    if (dto.orderId) {
      const order = await this.prisma.salesOrder.findFirst({
        where: {
          id: dto.orderId,
          tenantId,
          counterpartyId: dto.counterpartyId,
        },
      });
      if (!order) {
        throw new BadRequestException('Buyurtma topilmadi');
      }
      appliedCurrency = order.currency;
      if (order.currency !== dto.currency) {
        // Cross-currency order payment (TZ §5.2 & §8): convert using explicit exchange rate.
        const rateCandidate = Number(dto.exchangeRate ?? order.exchangeRate);
        if (!Number.isFinite(rateCandidate) || rateCandidate <= 0) {
          throw new BadRequestException(
            `Boshqa valyutada to‘lov qilish uchun kurs kiritilishi shart (${dto.currency} → ${order.currency})`,
          );
        }
        const computed = computePaymentAppliedAmount({
          amount: dto.amount,
          paymentCurrency: dto.currency,
          documentCurrency: order.currency,
          exchangeRate: rateCandidate,
        });
        if (computed === null) {
          throw new BadRequestException(
            `Valyuta konvertatsiyasi imkonsiz (${dto.currency} → ${order.currency})`,
          );
        }
        effectiveRateInput = rateCandidate;
        appliedAmount = roundMoney2(computed);
      }
      if (
        !dto.allowOverpayment &&
        Number(order.paidAmount) + appliedAmount >
          Number(order.totalAmount) + 0.01
      ) {
        throw new BadRequestException(
          "To'lov buyurtmaning qolgan summasidan oshishi mumkin emas. Ortiqcha to'lovni avans sifatida qabul qilish uchun tasdiqlang.",
        );
      }
    }

    // For a UZS cash payment closing a foreign-currency invoice, the cash
    // transaction's own UZS rate stays 1 while Payment stores the cross-rate.
    const exchangeRate = requireExchangeRateForCurrency(
      dto.currency,
      dto.currency === 'UZS' && appliedCurrency !== 'UZS'
        ? undefined
        : effectiveRateInput,
    );

    const paymentNumber = await this.generatePaymentNumber(tenantId);

    // Resolve target CashAccount (Dollar kassa, Naqd kassa, Hisobraqam)
    const cashAccountId = dto.cashAccountId;
    const cashAccount = await this.prisma.cashAccount.findFirst({
      where: { id: cashAccountId, tenantId, isActive: true },
    });
    if (
      !cashAccount ||
      !isCashAccountCompatibleWithSalesPayment(
        cashAccount,
        dto.method,
        dto.currency,
      )
    ) {
      const requiredType = requiredAccountTypeForSalesPayment(
        dto.method,
        dto.currency,
      );
      throw new BadRequestException(
        `To‘lov usuli (${dto.method}) uchun ${dto.currency} valyutasidagi ${requiredType} hisobini tanlang`,
      );
    }

    // Seed the chart before the transaction; the posting reads it inside.
    await this.accountsService.ensureDefaultAccounts(tenantId);

    const result = await this.prisma.$transaction(async (tx) => {
      const paymentDate = dto.paymentDate
        ? new Date(dto.paymentDate)
        : undefined;
      // 1. Create Payment record
      const payment = await tx.payment.create({
        data: {
          tenantId,
          counterpartyId: dto.counterpartyId,
          invoiceId: dto.invoiceId || null,
          orderId: dto.orderId || null,
          cashAccountId,
          paymentNumber,
          method: dto.method,
          amount: dto.amount,
          currency: dto.currency,
          exchangeRate: effectiveRateInput ?? exchangeRate,
          appliedAmount,
          ...(paymentDate && !Number.isNaN(paymentDate.getTime())
            ? { paymentDate }
            : {}),
          comment: dto.comment,
        },
        include: {
          counterparty: true,
          invoice: true,
          salesOrder: true,
          cashAccount: true,
        },
      });

      // 2. Record cash and the customer-side settlement movement once.
      await tx.cashAccount.update({
        where: { tenantId, id: cashAccountId },
        data: { balance: { increment: dto.amount } },
      });

      const financeTransaction = await tx.financeTransaction.create({
        data: {
          tenantId,
          direction: 'INCOME',
          accountId: cashAccountId,
          counterpartyId: dto.counterpartyId,
          settlementSide: CounterpartySettlementSide.CUSTOMER,
          amount: dto.amount,
          currency: dto.currency,
          exchangeRate,
          ...(paymentDate && !Number.isNaN(paymentDate.getTime())
            ? { transactionDate: paymentDate }
            : {}),
          comment: dto.comment || `To'lov ${paymentNumber} qabul qilindi`,
          docNumber: paymentNumber,
          sourceDocType: 'PAYMENT',
          sourceDocId: payment.id,
          createdById: userId,
        },
      });
      await this.settlementService.recordMovement(tx, {
        tenantId,
        counterpartyId: dto.counterpartyId,
        currency: appliedCurrency,
        side: CounterpartySettlementSide.CUSTOMER,
        amount: -appliedAmount,
        entryType: 'FINANCE_SETTLEMENT',
        effectiveAt: new Date(),
        sourceDocType: 'FinanceTransaction',
        sourceDocId: financeTransaction.id,
        idempotencyKey: `FinanceTransaction:${financeTransaction.id}:SETTLEMENT`,
      });

      // 4. If linked to an invoice, update invoice paid amount and status
      if (dto.invoiceId) {
        await this.settlementAllocationService.recordAllocation(tx, {
          tenantId,
          counterpartyId: dto.counterpartyId,
          financeTransactionId: financeTransaction.id,
          targetType: SettlementAllocationTarget.SALES_INVOICE,
          targetId: dto.invoiceId,
          amount: appliedAmount,
          idempotencyKey: `FinanceTransaction:${financeTransaction.id}:SalesInvoice:${dto.invoiceId}`,
        });
        const invoice = await tx.salesInvoice.findFirst({
          where: {
            id: dto.invoiceId,
            tenantId,
            counterpartyId: dto.counterpartyId,
          },
        });

        if (invoice) {
          const newPaidAmount =
            Math.round((Number(invoice.paidAmount) + appliedAmount) * 100) /
            100;
          const totalAmount = Number(invoice.totalAmount);
          const newPaymentStatus: SalesPaymentStatus =
            newPaidAmount >= totalAmount - 0.01 ? 'PAID' : 'PARTIALLY_PAID';

          await tx.salesInvoice.update({
            where: { tenantId, id: dto.invoiceId },
            data: {
              paidAmount: newPaidAmount,
              paymentStatus: newPaymentStatus,
            },
          });
        }
      } else if (dto.orderId) {
        // Row-lock the order so concurrent payments never lose an update (TZ §5.3 & test O).
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT "id" FROM "sales_orders"
            WHERE "id" = ${dto.orderId} AND "tenant_id" = ${tenantId}
            FOR UPDATE
          `;
        }
        await tx.salesOrder.update({
          where: { tenantId, id: dto.orderId },
          data: { paidAmount: { increment: appliedAmount } },
        });
      }

      // 5. Automatic double-entry posting (Dt 5010/5020/5110/5210 / Kt 4010) commits with the payment.
      await this.journalService.autoPostPayment(
        tenantId,
        { ...payment, currency: dto.currency, exchangeRate },
        tx,
      );

      return payment;
    });

    // 5. If linked to a Sales Order (or an invoice created from one), recalculate order payment status
    const targetOrderId =
      dto.orderId ||
      (result as { invoice?: { salesOrderId?: string | null } | null }).invoice
        ?.salesOrderId ||
      null;
    if (targetOrderId) {
      try {
        await this.salesOrdersService.onPaymentRegistered(
          tenantId,
          userId,
          targetOrderId,
        );
      } catch (err) {
        this.logger.error(
          `Order payment gate not evaluated for order ${targetOrderId}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }

    // Audit Log
    await this.auditService.logAction({
      tenantId,
      userId,
      entityType: 'Payment',
      entityId: result.id,
      action: 'CREATE',
      newValue: {
        paymentNumber,
        amount: dto.amount,
        method: dto.method,
        orderId: dto.orderId,
        cashAccountId,
      },
    });

    return result;
  }

  async findAllByTenant(tenantId: string) {
    return this.prisma.payment.findMany({
      where: { tenantId },
      include: {
        counterparty: true,
        invoice: true,
        salesOrder: true,
        cashAccount: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  private async generatePaymentNumber(tenantId: string): Promise<string> {
    return nextDocumentNumber(this.prisma, tenantId, 'PAYMENT');
  }
}
