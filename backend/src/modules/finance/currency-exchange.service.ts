import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { ExchangeRateSource, TransactionStatus } from '@prisma/client';
import { PrismaService } from '../../common/prisma';
import { assertTenantOwned } from '../../common/prisma/assert-tenant-owned';
import { AccountsService } from '../accounting/accounts/accounts.service';
import { JournalService } from '../accounting/journal/journal.service';
import { DashboardCacheService } from '../dashboard/dashboard-cache.service';
import { nextDocumentNumber } from '../../common/sequences/document-sequence';
import { assertPeriodOpen } from '../../common/accounting-period/period-lock';
import { ledgerAccountCodeForCashAccount } from '../../../../shared/types/cash-account-policy';
import { formatMoney } from '../../../../shared/format/money';
import { LEDGER_CURRENCY } from '../../../../shared/constants/currency';
import {
  CreateCurrencyExchangeDto,
  UpsertExchangeRateDto,
} from './dto/currency-exchange.dto';

const EXCHANGE_JOURNAL_SOURCE = 'CurrencyExchange';
const FEE_EXPENSE_ACCOUNT_CODE = '9430';

const round2 = (v: number): number => Math.round(v * 100) / 100;
const round4 = (v: number): number => Math.round(v * 10000) / 10000;

function accountDisplayName(name: unknown): string {
  if (name && typeof name === 'object' && 'uz' in name) {
    return String((name as { uz?: string }).uz || 'Hisob');
  }
  return 'Hisob';
}

function toUzsRate(currency: string, rate: number): number {
  return currency === LEDGER_CURRENCY ? 1 : rate;
}

@Injectable()
export class CurrencyExchangeService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CurrencyExchangeService.name);
  private cbuTimer: NodeJS.Timeout | null = null;
  private lastCbuSyncDate: string | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly accountsService: AccountsService,
    private readonly journalService: JournalService,
    @Optional() private readonly dashboardCache?: DashboardCacheService,
  ) {}

  onModuleInit(): void {
    // Skip background network polling inside unit/integration tests.
    if (process.env.NODE_ENV === 'test') return;
    const DAILY_MS = 24 * 60 * 60 * 1000;
    this.cbuTimer = setInterval(() => {
      void this.syncCbuRateIfNeeded('USD');
    }, DAILY_MS);
    this.cbuTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.cbuTimer) {
      clearInterval(this.cbuTimer);
      this.cbuTimer = null;
    }
  }

  private async syncCbuRateIfNeeded(currency: string): Promise<void> {
    const today = new Date().toISOString().slice(0, 10);
    if (this.lastCbuSyncDate === today) return;
    try {
      await this.syncCbuRate(currency);
      this.lastCbuSyncDate = today;
    } catch (err) {
      this.logger.warn(
        `CBU rate auto-sync failed for ${currency}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  /**
   * Fetches the official daily rate from the Central Bank of Uzbekistan (TZ 3.4 & 14.3)
   * and stores it as a global CBU rate (`tenantId: null, source: 'CBU'`).
   */
  async syncCbuRate(currency = 'USD') {
    const code = currency.trim().toUpperCase();
    if (!code || code === LEDGER_CURRENCY) {
      throw new BadRequestException(`CBU kursi ${code} uchun olinmaydi`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8_000);
    try {
      const response = await fetch(
        `https://cbu.uz/uz/arkhiv-kursov-valyut/json/${encodeURIComponent(code)}/`,
        { signal: controller.signal },
      );
      if (!response.ok) {
        throw new BadRequestException(
          `CBU API javob bermadi (${response.status})`,
        );
      }
      const payload = (await response.json()) as Array<{
        Rate?: string;
        Date?: string;
        Nominal?: string;
      }>;
      const entry = Array.isArray(payload) ? payload[0] : null;
      const rawRate = Number(entry?.Rate);
      const nominal = Number(entry?.Nominal || 1);
      if (
        !Number.isFinite(rawRate) ||
        rawRate <= 0 ||
        !Number.isFinite(nominal) ||
        nominal <= 0
      ) {
        throw new BadRequestException(`CBU javobida ${code} kursi topilmadi`);
      }
      const rate = round4(rawRate / nominal);
      // CBU date format: "dd.mm.yyyy"
      const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(entry?.Date ?? '');
      const isoDate = match
        ? `${match[3]}-${match[2]}-${match[1]}`
        : new Date().toISOString().slice(0, 10);
      const date = new Date(`${isoDate}T00:00:00.000Z`);

      const existing = await this.prisma.exchangeRate.findFirst({
        where: {
          tenantId: null,
          currency: code,
          date,
          source: ExchangeRateSource.CBU,
        },
      });
      const saved = existing
        ? await this.prisma.exchangeRate.update({
            where: { id: existing.id, tenantId: null },
            data: { rate },
          })
        : await this.prisma.exchangeRate.create({
            data: {
              tenantId: null,
              currency: code,
              date,
              rate,
              source: ExchangeRateSource.CBU,
            },
          });
      this.dashboardCache?.invalidateAll();
      return {
        ...saved,
        rate: Number(saved.rate),
        date: saved.date.toISOString().slice(0, 10),
      };
    } finally {
      clearTimeout(timer);
    }
  }

  // ─── Exchange Rates ──────────────────────────────────────────────

  async listRates(tenantId: string, currency?: string, date?: string) {
    const normalized = currency?.trim().toUpperCase();
    const targetDate = date
      ? new Date(`${date.slice(0, 10)}T00:00:00.000Z`)
      : undefined;
    const rows = await this.prisma.exchangeRate.findMany({
      where: {
        OR: [{ tenantId }, { tenantId: null }],
        ...(normalized ? { currency: normalized } : {}),
        ...(targetDate ? { date: { lte: targetDate } } : {}),
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    });
    return rows.map((r) => ({
      ...r,
      rate: Number(r.rate),
      date: r.date.toISOString().slice(0, 10),
    }));
  }

  async upsertRate(tenantId: string, dto: UpsertExchangeRateDto) {
    const currency = dto.currency.trim().toUpperCase();
    if (!currency || currency === LEDGER_CURRENCY) {
      throw new BadRequestException(
        `Kurs faqat chet el valyutasi uchun kiritiladi (${LEDGER_CURRENCY} dan tashqari)`,
      );
    }
    const rate = round4(Number(dto.rate));
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new BadRequestException("Kurs musbat son bo'lishi kerak");
    }
    const date = new Date(`${dto.date.slice(0, 10)}T00:00:00.000Z`);
    const source = dto.source ?? ExchangeRateSource.MANUAL;

    const existing = await this.prisma.exchangeRate.findFirst({
      where: { tenantId, currency, date, source },
    });
    const saved = existing
      ? await this.prisma.exchangeRate.update({
          where: { id: existing.id, tenantId },
          data: { rate },
        })
      : await this.prisma.exchangeRate.create({
          data: { tenantId, currency, date, rate, source },
        });
    this.dashboardCache?.invalidate(tenantId);
    return {
      ...saved,
      rate: Number(saved.rate),
      date: saved.date.toISOString().slice(0, 10),
    };
  }

  // ─── Currency Exchanges («Konvertatsiya», TZ 14) ─────────────────

  async list(
    tenantId: string,
    filters: { from?: string; to?: string; status?: TransactionStatus } = {},
  ) {
    const rows = await this.prisma.currencyExchange.findMany({
      where: {
        tenantId,
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.from || filters.to
          ? {
              date: {
                ...(filters.from
                  ? { gte: new Date(`${filters.from}T00:00:00.000+05:00`) }
                  : {}),
                ...(filters.to
                  ? { lte: new Date(`${filters.to}T23:59:59.999+05:00`) }
                  : {}),
              },
            }
          : {}),
      },
      include: {
        fromAccount: {
          select: { id: true, name: true, currency: true, accountType: true },
        },
        toAccount: {
          select: { id: true, name: true, currency: true, accountType: true },
        },
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });

    const userIds = Array.from(
      new Set(
        rows
          .map((r) => r.responsibleUserId || r.createdById)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const users = userIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: userIds }, tenantId },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const userNames = new Map(
      users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
    );

    return rows.map((row) => ({
      ...row,
      fromAmount: Number(row.fromAmount),
      toAmount: Number(row.toAmount),
      rate: Number(row.rate),
      feeAmount: row.feeAmount != null ? Number(row.feeAmount) : null,
      date: row.date.toISOString(),
      responsibleName:
        userNames.get(row.responsibleUserId || row.createdById || '') ?? null,
    }));
  }

  async create(
    tenantId: string,
    dto: CreateCurrencyExchangeDto,
    createdById?: string,
  ) {
    if (dto.fromAccountId === dto.toAccountId) {
      throw new BadRequestException(
        "Manba va maqsad hisoblar har xil bo'lishi shart",
      );
    }

    const fromAmount = round2(Number(dto.fromAmount));
    if (!Number.isFinite(fromAmount) || fromAmount <= 0) {
      throw new BadRequestException("Manba summa musbat bo'lishi kerak");
    }

    const docDate = dto.date ? new Date(dto.date) : new Date();
    if (Number.isNaN(docDate.getTime())) {
      throw new BadRequestException("Sana noto'g'ri");
    }

    await this.accountsService.ensureDefaultAccounts(tenantId);

    const created = await this.prisma.$transaction(async (tx) => {
      await assertPeriodOpen(tx, tenantId, docDate, 'post');
      await assertTenantOwned(tx, tenantId, {
        cashAccount: [dto.fromAccountId, dto.toAccountId],
        user: dto.responsibleUserId,
      });

      const [fromAccount, toAccount] = await Promise.all([
        tx.cashAccount.findFirst({
          where: { id: dto.fromAccountId, tenantId, isActive: true },
        }),
        tx.cashAccount.findFirst({
          where: { id: dto.toAccountId, tenantId, isActive: true },
        }),
      ]);
      if (!fromAccount) {
        throw new NotFoundException('Manba hisob topilmadi');
      }
      if (!toAccount) {
        throw new NotFoundException('Maqsad hisob topilmadi');
      }
      if (fromAccount.currency === toAccount.currency) {
        throw new BadRequestException(
          "Bir xil valyutadagi hisoblar uchun «O'tkazma» hujjatidan foydalaning",
        );
      }

      const fromCurrency = fromAccount.currency;
      const toCurrency = toAccount.currency;

      // Resolve any two of (fromAmount, toAmount, rate) -> third (TZ 14.3)
      const hasToAmount =
        dto.toAmount != null &&
        Number.isFinite(Number(dto.toAmount)) &&
        Number(dto.toAmount) > 0;
      const hasRate =
        dto.rate != null &&
        Number.isFinite(Number(dto.rate)) &&
        Number(dto.rate) > 0;

      if (!hasToAmount && !hasRate) {
        throw new BadRequestException(
          `Maqsad summa yoki kurs kiritilishi shart (${fromCurrency} -> ${toCurrency})`,
        );
      }

      let toAmount: number;
      let rate: number;
      if (hasToAmount && hasRate) {
        toAmount = round2(Number(dto.toAmount));
        rate = round4(Number(dto.rate));
        const expectedTo = round2(
          toCurrency === LEDGER_CURRENCY
            ? fromAmount * rate
            : fromCurrency === LEDGER_CURRENCY
              ? fromAmount / rate
              : fromAmount * rate,
        );
        if (Math.abs(toAmount - expectedTo) > 1) {
          throw new BadRequestException(
            'Manba summa, maqsad summa va kurs bir-biriga mos kelmayapti',
          );
        }
      } else if (hasRate) {
        rate = round4(Number(dto.rate));
        toAmount = round2(
          toCurrency === LEDGER_CURRENCY
            ? fromAmount * rate
            : fromCurrency === LEDGER_CURRENCY
              ? fromAmount / rate
              : fromAmount * rate,
        );
      } else {
        toAmount = round2(Number(dto.toAmount));
        rate = round4(
          toCurrency === LEDGER_CURRENCY
            ? toAmount / fromAmount
            : fromCurrency === LEDGER_CURRENCY
              ? fromAmount / toAmount
              : toAmount / fromAmount,
        );
      }

      const feeAmount =
        dto.feeAmount != null && Number(dto.feeAmount) > 0
          ? round2(Number(dto.feeAmount))
          : 0;
      const feeCurrency =
        feeAmount > 0
          ? (dto.feeCurrency || fromCurrency).trim().toUpperCase()
          : null;
      if (
        feeAmount > 0 &&
        feeCurrency !== fromCurrency &&
        feeCurrency !== toCurrency
      ) {
        throw new BadRequestException(
          `Komissiya valyutasi manba (${fromCurrency}) yoki maqsad (${toCurrency}) valyutasiga mos bo'lishi kerak`,
        );
      }

      // Check sufficient balance (TZ 14.3 & Test P)
      const requiredFrom = round2(
        fromAmount +
          (feeAmount > 0 && feeCurrency === fromCurrency ? feeAmount : 0),
      );
      const fromBalance = round2(Number(fromAccount.balance));
      if (fromBalance < requiredFrom) {
        throw new BadRequestException(
          `${accountDisplayName(fromAccount.name)} da ${formatMoney(fromBalance, fromCurrency)} bor, ${formatMoney(requiredFrom, fromCurrency)} kerak`,
        );
      }

      const deltaTo = round2(
        toAmount -
          (feeAmount > 0 && feeCurrency === toCurrency ? feeAmount : 0),
      );
      if (deltaTo < 0) {
        throw new BadRequestException(
          'Komissiya maqsad summadan katta bo‘lishi mumkin emas',
        );
      }

      // Atomic balance update
      await tx.cashAccount.update({
        where: { id: fromAccount.id, tenantId },
        data: { balance: { decrement: requiredFrom } },
      });
      await tx.cashAccount.update({
        where: { id: toAccount.id, tenantId },
        data: { balance: { increment: deltaTo } },
      });

      const docNumber = await nextDocumentNumber(
        tx,
        tenantId,
        'CURRENCY_EXCHANGE',
        docDate,
      );

      const exchange = await tx.currencyExchange.create({
        data: {
          tenantId,
          docNumber,
          date: docDate,
          fromAccountId: fromAccount.id,
          fromAmount,
          toAccountId: toAccount.id,
          toAmount,
          rate,
          rateSource: dto.rateSource ?? ExchangeRateSource.MANUAL,
          feeAmount: feeAmount > 0 ? feeAmount : null,
          feeCurrency,
          comment: dto.comment?.trim() || null,
          responsibleUserId: dto.responsibleUserId || createdById || null,
          status: TransactionStatus.POSTED,
          createdById: createdById || null,
        },
        include: {
          fromAccount: {
            select: { id: true, name: true, currency: true, accountType: true },
          },
          toAccount: {
            select: { id: true, name: true, currency: true, accountType: true },
          },
        },
      });

      // Balanced double-entry journal posting in UZS equivalent (TZ 14.4)
      const uzsEquivalent = round2(
        toCurrency === LEDGER_CURRENCY
          ? toAmount
          : fromCurrency === LEDGER_CURRENCY
            ? fromAmount
            : fromAmount * rate,
      );
      const fromLedgerCode = ledgerAccountCodeForCashAccount(fromAccount);
      const toLedgerCode = ledgerAccountCodeForCashAccount(toAccount);
      const [fromLedger, toLedger, feeLedger] = await Promise.all([
        fromLedgerCode
          ? tx.account.findFirst({ where: { tenantId, code: fromLedgerCode } })
          : Promise.resolve(null),
        toLedgerCode
          ? tx.account.findFirst({ where: { tenantId, code: toLedgerCode } })
          : Promise.resolve(null),
        feeAmount > 0
          ? tx.account.findFirst({
              where: { tenantId, code: FEE_EXPENSE_ACCOUNT_CODE },
            })
          : Promise.resolve(null),
      ]);

      if (fromLedger && toLedger) {
        const lines: Array<{
          debitAccountId: string;
          creditAccountId: string;
          amount: number;
          currency: string;
          amountOrig: number;
          description: string;
        }> = [
          {
            debitAccountId: toLedger.id,
            creditAccountId: fromLedger.id,
            amount: uzsEquivalent,
            currency: LEDGER_CURRENCY,
            amountOrig: uzsEquivalent,
            description: `${formatMoney(fromAmount, fromCurrency)} → ${formatMoney(toAmount, toCurrency)} (kurs: ${rate})`,
          },
        ];

        if (feeAmount > 0 && feeLedger && feeCurrency) {
          const feeCreditAccount =
            feeCurrency === fromCurrency ? fromLedger : toLedger;
          const feeUzs = round2(feeAmount * toUzsRate(feeCurrency, rate));
          lines.push({
            debitAccountId: feeLedger.id,
            creditAccountId: feeCreditAccount.id,
            amount: feeUzs,
            currency: feeCurrency,
            amountOrig: feeAmount,
            description: `Konvertatsiya komissiyasi (${docNumber})`,
          });
        }

        await this.journalService.createJournalEntry(
          tenantId,
          {
            entryDate: docDate,
            description: `${formatMoney(fromAmount, fromCurrency)} ${formatMoney(toAmount, toCurrency)} ga almashtirildi`,
            sourceDocType: EXCHANGE_JOURNAL_SOURCE,
            sourceDocId: exchange.id,
            lines,
          },
          tx,
        );
      }

      return exchange;
    });

    this.dashboardCache?.invalidate(tenantId);
    return {
      ...created,
      fromAmount: Number(created.fromAmount),
      toAmount: Number(created.toAmount),
      rate: Number(created.rate),
      feeAmount: created.feeAmount != null ? Number(created.feeAmount) : null,
      date: created.date.toISOString(),
    };
  }

  /**
   * Cancels a posted currency exchange using a storno reversal (TZ 14.3 & Test Q).
   * Nothing is deleted silently: both accounts return to their previous balances,
   * a reversal record is created with `reversedOfId`, and the journal entry is stornoed.
   */
  async cancel(tenantId: string, id: string, cancelledById?: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.currencyExchange.findFirst({
        where: { id, tenantId },
        include: { fromAccount: true, toAccount: true },
      });
      if (!existing) {
        throw new NotFoundException('Konvertatsiya hujjati topilmadi');
      }
      if (
        existing.status === TransactionStatus.CANCELLED ||
        existing.reversedOfId
      ) {
        throw new BadRequestException(
          'Bu konvertatsiya allaqachon bekor qilingan',
        );
      }

      await assertPeriodOpen(tx, tenantId, existing.date, 'cancel');

      const fromAmount = round2(Number(existing.fromAmount));
      const toAmount = round2(Number(existing.toAmount));
      const feeAmount =
        existing.feeAmount != null ? round2(Number(existing.feeAmount)) : 0;
      const feeCurrency = existing.feeCurrency;

      const refundFrom = round2(
        fromAmount +
          (feeAmount > 0 && feeCurrency === existing.fromAccount.currency
            ? feeAmount
            : 0),
      );
      const revertTo = round2(
        toAmount -
          (feeAmount > 0 && feeCurrency === existing.toAccount.currency
            ? feeAmount
            : 0),
      );

      // Claim atomically
      const claimed = await tx.currencyExchange.updateMany({
        where: { id: existing.id, tenantId, status: TransactionStatus.POSTED },
        data: { status: TransactionStatus.CANCELLED },
      });
      if (claimed.count === 0) {
        throw new BadRequestException(
          'Bu konvertatsiya allaqachon bekor qilingan',
        );
      }

      await tx.cashAccount.update({
        where: { id: existing.fromAccountId, tenantId },
        data: { balance: { increment: refundFrom } },
      });
      await tx.cashAccount.update({
        where: { id: existing.toAccountId, tenantId },
        data: { balance: { decrement: revertTo } },
      });

      const docNumber = await nextDocumentNumber(
        tx,
        tenantId,
        'CURRENCY_EXCHANGE',
        existing.date,
      );
      const storno = await tx.currencyExchange.create({
        data: {
          tenantId,
          docNumber,
          date: existing.date,
          fromAccountId: existing.toAccountId,
          fromAmount: toAmount,
          toAccountId: existing.fromAccountId,
          toAmount: fromAmount,
          rate: existing.rate,
          rateSource: existing.rateSource,
          feeAmount: existing.feeAmount,
          feeCurrency: existing.feeCurrency,
          comment: `Storno (${existing.docNumber})`,
          status: TransactionStatus.CANCELLED,
          reversedOfId: existing.id,
          createdById: cancelledById || null,
        },
      });

      await this.journalService.reverseEntriesForSource(
        tx,
        tenantId,
        EXCHANGE_JOURNAL_SOURCE,
        existing.id,
        'cancel',
      );

      return storno;
    });

    this.dashboardCache?.invalidate(tenantId);
    return {
      ...result,
      fromAmount: Number(result.fromAmount),
      toAmount: Number(result.toAmount),
      rate: Number(result.rate),
      feeAmount: result.feeAmount != null ? Number(result.feeAmount) : null,
      date: result.date.toISOString(),
    };
  }
}
