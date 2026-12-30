import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CounterpartySettlementSide,
  Prisma,
  SalesDocStatus,
  SalesExpenseType,
  TransactionDirection,
} from '@prisma/client';
import { PrismaService } from '../../../common/prisma';
import { nextDocumentNumber } from '../../../common/sequences/document-sequence';
import { assertPeriodOpen } from '../../../common/accounting-period/period-lock';
import { assertTenantOwned } from '../../../common/prisma/assert-tenant-owned';
import { JournalService } from '../../accounting/journal/journal.service';
import type { JournalLineDto } from '../../accounting/dto';
import { CounterpartySettlementService } from '../../settlements/counterparty-settlement.service';
import {
  isCashAccountCurrencyValid,
  ledgerAccountCodeForCashAccount,
} from '../../../../../shared/types/cash-account-policy';
import { formatMoney } from '../../../../../shared/format/money';
import { LEDGER_CURRENCY } from '../../../../../shared/constants/currency';
import {
  CreateSalesExpenseDto,
  FilterSalesExpensesDto,
  UpdateSalesExpenseDto,
} from '../dto/sales-expense.dto';

const USER_SUMMARY = {
  select: { id: true, firstName: true, lastName: true },
} as const;

const EXPENSE_INCLUDE = {
  counterparty: { select: { id: true, name: true } },
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      currency: true,
      totalAmount: true,
    },
  },
  cashAccount: {
    select: { id: true, name: true, currency: true, accountType: true },
  },
  createdBy: USER_SUMMARY,
  postedBy: USER_SUMMARY,
} satisfies Prisma.SalesExpenseInclude;

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

@Injectable()
export class SalesExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journalService: JournalService,
    private readonly settlementService: CounterpartySettlementService,
  ) {}

  private validateCurrencyAndRate(currency: string, exchangeRate?: number) {
    if (currency === 'USD') {
      const rate = Number(exchangeRate);
      if (!Number.isFinite(rate) || rate <= 0) {
        throw new BadRequestException(
          'USD sotuv xarajati uchun 0 dan katta kurs kiriting / Укажите курс больше 0 для расхода в USD',
        );
      }
      return rate;
    }
    return 1;
  }

  private addByCurrency(
    map: Map<string, number>,
    currency: string,
    amount: number,
  ) {
    if (!Number.isFinite(amount) || amount === 0) return;
    map.set(currency, round2((map.get(currency) ?? 0) + amount));
  }

  private mapToList(map: Map<string, number>) {
    return [...map.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([currency, amount]) => ({ currency, amount }));
  }

  async findAll(tenantId: string, filters: FilterSalesExpensesDto) {
    const page = filters.page ?? 1;
    const limit = filters.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.SalesExpenseWhereInput = { tenantId };
    if (filters.status) where.status = filters.status;
    if (filters.expenseType) {
      where.expenseType = filters.expenseType;
    }
    if (filters.invoiceId) where.invoiceId = filters.invoiceId;
    if (filters.search?.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { docNumber: { contains: q, mode: 'insensitive' } },
        { comment: { contains: q, mode: 'insensitive' } },
        { counterparty: { name: { contains: q, mode: 'insensitive' } } },
        { invoice: { invoiceNumber: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const [items, total, postedRows] = await Promise.all([
      this.prisma.salesExpense.findMany({
        where,
        include: EXPENSE_INCLUDE,
        orderBy: [{ docDate: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      this.prisma.salesExpense.count({ where }),
      this.prisma.salesExpense.findMany({
        where: { tenantId, status: SalesDocStatus.POSTED },
        select: {
          expenseType: true,
          currency: true,
          amount: true,
          vatAmount: true,
        },
      }),
    ]);

    const delivery = new Map<string, number>();
    const commission = new Map<string, number>();
    const marketing = new Map<string, number>();
    const all = new Map<string, number>();

    for (const row of postedRows) {
      const rowTotal = Number(row.amount) + Number(row.vatAmount);
      this.addByCurrency(all, row.currency, rowTotal);
      if (
        row.expenseType === SalesExpenseType.DELIVERY ||
        row.expenseType === SalesExpenseType.LOADING
      ) {
        this.addByCurrency(delivery, row.currency, rowTotal);
      } else if (row.expenseType === SalesExpenseType.COMMISSION) {
        this.addByCurrency(commission, row.currency, rowTotal);
      } else if (row.expenseType === SalesExpenseType.MARKETING) {
        this.addByCurrency(marketing, row.currency, rowTotal);
      }
    }

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats: {
        delivery: this.mapToList(delivery),
        commission: this.mapToList(commission),
        marketing: this.mapToList(marketing),
        all: this.mapToList(all),
      },
    };
  }

  async findOne(tenantId: string, id: string) {
    const expense = await this.prisma.salesExpense.findFirst({
      where: { id, tenantId },
      include: EXPENSE_INCLUDE,
    });
    if (!expense) {
      throw new NotFoundException('Sotuv xarajati hujjati topilmadi');
    }
    return expense;
  }

  async create(tenantId: string, userId: string, dto: CreateSalesExpenseDto) {
    const exchangeRate = this.validateCurrencyAndRate(
      dto.currency,
      dto.exchangeRate,
    );
    const vatRate = Number(dto.vatRate ?? 0);
    const amount = round2(Number(dto.amount));
    const vatAmount = round2((amount * vatRate) / 100);
    const isPaid = Boolean(dto.isPaid);

    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId ?? undefined,
    });
    if (dto.invoiceId) {
      const inv = await this.prisma.salesInvoice.findFirst({
        where: { id: dto.invoiceId, tenantId },
        select: { id: true },
      });
      if (!inv) throw new NotFoundException('Sotuv hujjati topilmadi');
    }
    if (isPaid) {
      if (!dto.cashAccountId) {
        throw new BadRequestException(
          "To'langan xarajat uchun kassa yoki bank hisobini tanlang",
        );
      }
      const cash = await this.prisma.cashAccount.findFirst({
        where: { id: dto.cashAccountId, tenantId },
      });
      if (
        !cash ||
        !isCashAccountCurrencyValid(cash) ||
        cash.currency !== dto.currency
      ) {
        throw new BadRequestException(
          `Tanlangan kassa valyutasi xarajat valyutasiga (${dto.currency}) mos kelmaydi`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const docNumber = await nextDocumentNumber(tx, tenantId, 'SALES_EXPENSE');
      return tx.salesExpense.create({
        data: {
          tenantId,
          docNumber,
          docDate: dto.docDate ? new Date(dto.docDate) : new Date(),
          status: SalesDocStatus.DRAFT,
          expenseType: dto.expenseType,
          counterpartyId: dto.counterpartyId || null,
          invoiceId: dto.invoiceId || null,
          amount,
          currency: dto.currency,
          exchangeRate,
          vatRate,
          vatAmount,
          isPaid,
          cashAccountId: isPaid ? dto.cashAccountId || null : null,
          comment: dto.comment?.trim() || null,
          createdById: userId,
        },
        include: EXPENSE_INCLUDE,
      });
    });
  }

  async update(tenantId: string, id: string, dto: UpdateSalesExpenseDto) {
    const existing = await this.findOne(tenantId, id);
    if (existing.status !== SalesDocStatus.DRAFT) {
      throw new BadRequestException(
        'Faqat qoralama holatdagi sotuv xarajatini tahrirlash mumkin',
      );
    }

    const currency = dto.currency ?? existing.currency;
    const exchangeRate = this.validateCurrencyAndRate(
      currency,
      dto.exchangeRate ?? Number(existing.exchangeRate),
    );
    const amount = round2(Number(dto.amount ?? existing.amount));
    const vatRate = Number(dto.vatRate ?? existing.vatRate);
    const vatAmount = round2((amount * vatRate) / 100);
    const isPaid = dto.isPaid ?? existing.isPaid;
    const cashAccountId = isPaid
      ? dto.cashAccountId !== undefined
        ? dto.cashAccountId
        : existing.cashAccountId
      : null;

    await assertTenantOwned(this.prisma, tenantId, {
      counterparty: dto.counterpartyId ?? undefined,
    });
    if (dto.invoiceId) {
      const inv = await this.prisma.salesInvoice.findFirst({
        where: { id: dto.invoiceId, tenantId },
        select: { id: true },
      });
      if (!inv) throw new NotFoundException('Sotuv hujjati topilmadi');
    }

    if (isPaid) {
      if (!cashAccountId) {
        throw new BadRequestException(
          "To'langan xarajat uchun kassa yoki bank hisobini tanlang",
        );
      }
      const cash = await this.prisma.cashAccount.findFirst({
        where: { id: cashAccountId, tenantId },
      });
      if (
        !cash ||
        !isCashAccountCurrencyValid(cash) ||
        cash.currency !== currency
      ) {
        throw new BadRequestException(
          `Tanlangan kassa valyutasi xarajat valyutasiga (${currency}) mos kelmaydi`,
        );
      }
    }

    return this.prisma.salesExpense.update({
      where: { tenantId, id },
      data: {
        docDate: dto.docDate ? new Date(dto.docDate) : undefined,
        expenseType: dto.expenseType,
        counterpartyId:
          dto.counterpartyId !== undefined
            ? dto.counterpartyId || null
            : undefined,
        invoiceId:
          dto.invoiceId !== undefined ? dto.invoiceId || null : undefined,
        amount,
        currency,
        exchangeRate,
        vatRate,
        vatAmount,
        isPaid,
        cashAccountId,
        comment:
          dto.comment !== undefined ? dto.comment?.trim() || null : undefined,
      },
      include: EXPENSE_INCLUDE,
    });
  }

  async post(tenantId: string, userId: string, id: string) {
    const expense = await this.findOne(tenantId, id);
    if (expense.status !== SalesDocStatus.DRAFT) {
      throw new BadRequestException(
        'Faqat qoralama holatdagi sotuv xarajatini tasdiqlash mumkin',
      );
    }

    const totalAmount = round2(
      Number(expense.amount) + Number(expense.vatAmount),
    );
    const rate =
      expense.currency === LEDGER_CURRENCY ? 1 : Number(expense.exchangeRate);

    return this.prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, tenantId, expense.docDate, 'post');

      let paidCashAccount: {
        id: string;
        accountType: string;
        currency: string;
      } | null = null;
      if (expense.isPaid) {
        if (!expense.cashAccountId) {
          throw new BadRequestException(
            "To'langan xarajat uchun kassa hisobi ko'rsatilmagan",
          );
        }
        const cash = await tx.cashAccount.findFirst({
          where: { id: expense.cashAccountId, tenantId },
        });
        if (
          !cash ||
          !isCashAccountCurrencyValid(cash) ||
          cash.currency !== expense.currency
        ) {
          throw new BadRequestException(
            `Tanlangan kassa valyutasi xarajat valyutasiga (${expense.currency}) mos kelmaydi`,
          );
        }
        if (Number(cash.balance) < totalAmount) {
          throw new BadRequestException(
            `Kassada mablag' yetarli emas. Mavjud: ${formatMoney(Number(cash.balance), cash.currency)}, Xarajat: ${formatMoney(totalAmount, expense.currency)}`,
          );
        }
        await tx.cashAccount.update({
          where: { tenantId, id: cash.id },
          data: { balance: { decrement: totalAmount } },
        });
        const txNumber = await nextDocumentNumber(
          tx,
          tenantId,
          'FINANCE_TRANSACTION',
        );
        await tx.financeTransaction.create({
          data: {
            tenantId,
            docNumber: txNumber,
            direction: TransactionDirection.EXPENSE,
            amount: totalAmount,
            currency: cash.currency,
            exchangeRate: rate,
            transactionDate: expense.docDate,
            comment:
              expense.comment || `Sotuv xarajati to‘lovi: ${expense.docNumber}`,
            accountId: cash.id,
            counterpartyId: expense.counterpartyId,
            sourceDocType: 'SalesExpense',
            sourceDocId: expense.id,
            createdById: userId,
          },
        });
        paidCashAccount = cash;
      } else if (expense.counterpartyId) {
        await this.settlementService.recordMovement(tx, {
          tenantId,
          counterpartyId: expense.counterpartyId,
          currency: expense.currency,
          side: CounterpartySettlementSide.SUPPLIER,
          amount: totalAmount,
          entryType: 'SALES_EXPENSE_POSTED',
          effectiveAt: expense.docDate,
          sourceDocType: 'SalesExpense',
          sourceDocId: expense.id,
          idempotencyKey: `SalesExpense:${expense.id}:POSTED`,
        });
      }

      // NAS Double-Entry: Debit 9410 (Sotish xarajatlari), Debit 4410 (Input VAT), Credit 5010/5110/6010
      const sellingExpAcc = await tx.account.findFirst({
        where: { tenantId, code: '9410' },
      });
      const vatAcc = await tx.account.findFirst({
        where: { tenantId, code: '4410' },
      });
      const cashCode = paidCashAccount
        ? ledgerAccountCodeForCashAccount(paidCashAccount)
        : null;
      const creditAcc = expense.isPaid
        ? await tx.account.findFirst({
            where: { tenantId, code: cashCode ?? '__INVALID_CASH_ACCOUNT__' },
          })
        : await tx.account.findFirst({ where: { tenantId, code: '6010' } });

      if (creditAcc && sellingExpAcc) {
        const netUzs = round2(Number(expense.amount) * rate);
        const vatUzs = round2(Number(expense.vatAmount) * rate);
        const lines: JournalLineDto[] = [
          {
            debitAccountId: sellingExpAcc.id,
            creditAccountId: creditAcc.id,
            amount: netUzs,
            description: `Sotuv xarajati (${expense.expenseType})`,
          },
        ];
        if (vatAcc && vatUzs > 0) {
          lines.push({
            debitAccountId: vatAcc.id,
            creditAccountId: creditAcc.id,
            amount: vatUzs,
            description: 'Sotuv xarajati bo‘yicha kiruvchi QQS',
          });
        }
        await this.journalService.createJournalEntry(
          tenantId,
          {
            entryDate: expense.docDate,
            description: `Sotuv xarajati: ${expense.docNumber}`,
            sourceDocType: 'SalesExpense',
            sourceDocId: expense.id,
            lines,
          },
          tx,
        );
      }

      return tx.salesExpense.update({
        where: { tenantId, id },
        data: {
          status: SalesDocStatus.POSTED,
          postedById: userId,
          postedAt: new Date(),
        },
        include: EXPENSE_INCLUDE,
      });
    });
  }

  async cancel(tenantId: string, userId: string, id: string) {
    const expense = await this.findOne(tenantId, id);
    if (expense.status !== SalesDocStatus.POSTED) {
      throw new BadRequestException(
        'Faqat tasdiqlangan sotuv xarajatini bekor qilish mumkin',
      );
    }

    const totalAmount = round2(
      Number(expense.amount) + Number(expense.vatAmount),
    );

    return this.prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, tenantId, expense.docDate, 'cancel');

      if (expense.isPaid && expense.cashAccountId) {
        await tx.cashAccount.update({
          where: { tenantId, id: expense.cashAccountId },
          data: { balance: { increment: totalAmount } },
        });
        await tx.financeTransaction.updateMany({
          where: {
            tenantId,
            sourceDocType: 'SalesExpense',
            sourceDocId: expense.id,
            isDeleted: false,
          },
          data: { isDeleted: true },
        });
      } else if (!expense.isPaid && expense.counterpartyId) {
        await this.settlementService.recordMovement(tx, {
          tenantId,
          counterpartyId: expense.counterpartyId,
          currency: expense.currency,
          side: CounterpartySettlementSide.SUPPLIER,
          amount: -totalAmount,
          entryType: 'SALES_EXPENSE_CANCELLED',
          effectiveAt: expense.docDate,
          sourceDocType: 'SalesExpense',
          sourceDocId: expense.id,
          idempotencyKey: `SalesExpense:${expense.id}:CANCELLED`,
        });
      }

      await this.journalService.reverseEntriesForSource(
        tx,
        tenantId,
        'SalesExpense',
        expense.id,
        'cancel',
      );

      return tx.salesExpense.update({
        where: { tenantId, id },
        data: { status: SalesDocStatus.CANCELLED },
        include: EXPENSE_INCLUDE,
      });
    });
  }

  async remove(tenantId: string, id: string) {
    const expense = await this.findOne(tenantId, id);
    if (expense.status === SalesDocStatus.POSTED) {
      throw new BadRequestException(
        'Tasdiqlangan sotuv xarajatini o‘chirishdan oldin bekor qiling',
      );
    }
    await this.prisma.salesExpense.delete({ where: { tenantId, id } });
    return { success: true };
  }
}
