import {
  ForbiddenException,
  GoneException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import type { PrismaService } from '../../common/prisma';
import type { AuditService } from '../audit/audit.service';
import type { ReportPdfService } from './exporters/pdf-exporter';
import type { ReportStorageAdapter } from './exporters/storage.adapter';
import type { ReportsRunnerService } from './reports-runner.service';
import { ReportsService } from './reports.service';

const salesperson: AuthenticatedUser = {
  id: 'u-sales',
  email: 'sales@example.com',
  firstName: 'Sotuv',
  lastName: 'Menejer',
  preferredLanguage: 'uz',
  tenantId: 't-1',
  roles: ['salesperson'],
  permissions: [
    'sales:view',
    'reports:view',
    'reports:create',
    'dashboard:view',
  ],
  company: null,
};

const admin: AuthenticatedUser = {
  id: 'u-admin',
  email: 'admin@example.com',
  firstName: 'Direktor',
  lastName: 'Ali',
  preferredLanguage: 'uz',
  tenantId: 't-1',
  roles: ['company_admin'],
  permissions: [
    'reports:view',
    'reports:create',
    'reports:edit',
    'reports:delete',
  ],
  company: null,
};

function makeHarness() {
  const prisma = {
    reportUserPreference: {
      findMany: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({}),
    },
    reportArchive: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    reportShareLink: {
      create: jest.fn(),
      findFirst: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    user: { findMany: jest.fn().mockResolvedValue([]) },
    company: { findFirst: jest.fn(), update: jest.fn() },
  };
  const runner = {
    run: jest.fn().mockResolvedValue({
      meta: {
        code: 'sales-journal',
        department: 'sales',
        title: { uz: 'Sotuv jurnali', ru: 'Журнал продаж' },
        question: { uz: '?', ru: '?' },
        companyName: { uz: 'Test Co', ru: 'Test Co' },
        periodFrom: '2026-11-01',
        periodTo: '2026-11-30',
        previousPeriodFrom: null,
        previousPeriodTo: null,
        currencyMode: 'ALL_SEPARATED',
        locale: 'uz',
        asOf: '2026-12-21T08:00:00.000Z',
        timezone: 'Asia/Tashkent',
        preparedBy: 'Direktor Ali',
        isConfidential: false,
        requiresSignature: false,
        showPoweredByFooter: true,
        confidentialWatermark: false,
      },
      summaryText: 'Jami yozuvlar: 1 ta.',
      kpis: [],
      columns: [
        { key: 'docNumber', label: { uz: 'Raqam', ru: 'Номер' }, type: 'text' },
        {
          key: 'currency',
          label: { uz: 'Valyuta', ru: 'Валюта' },
          type: 'text',
        },
        {
          key: 'totalAmount',
          label: { uz: 'Summa', ru: 'Сумма' },
          type: 'money',
          currencyKey: 'currency',
          summable: true,
        },
      ],
      rows: [
        {
          id: '1',
          cells: { docNumber: 'INV-1', currency: 'UZS', totalAmount: 1000 },
        },
      ],
      totalsByCurrency: { UZS: { totalAmount: 1000 } },
      numericTotals: {},
      rowCount: 1,
      isEmpty: false,
      payloadHash: 'hash-original',
    }),
  };
  const storage = {
    put: jest.fn().mockResolvedValue({
      storageKey: 't-1/archive/sales-journal/file.xlsx',
      sizeBytes: 123,
      sha256: 'abc',
    }),
    get: jest.fn(),
  };
  const audit = { logAction: jest.fn().mockResolvedValue(undefined) };
  const pdf = {
    renderPdf: jest.fn().mockResolvedValue(Buffer.from('%PDF-1.4')),
  };
  const service = new ReportsService(
    prisma as unknown as PrismaService,
    runner as unknown as ReportsRunnerService,
    storage as unknown as ReportStorageAdapter,
    audit as unknown as AuditService,
    pdf as unknown as ReportPdfService,
  );
  return { service, prisma, runner, storage, audit, pdf };
}

describe('ReportsService', () => {
  it('hides confidential profit reports from salesperson (Test J)', async () => {
    const { service } = makeHarness();
    const catalog = await service.getCatalog('t-1', salesperson, {});
    const codes = catalog.map((c) => c.code);
    expect(codes).toContain('sales-journal');
    expect(codes).not.toContain('sales-by-product-profit');
    expect(codes).not.toContain('accounting-pnl');
    expect(codes).not.toContain('executive-monthly');
    expect(codes).not.toContain('production-cost-breakdown');
    expect(codes).not.toContain('accounting-balance');
    expect(codes).not.toContain('accounting-osv');

    await expect(
      service.runReport('t-1', salesperson, 'sales-by-product-profit', {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.exportReport('t-1', salesperson, 'accounting-pnl', {
        format: 'XLSX',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('flags archived report as stale when live payload hash changes (Test H)', async () => {
    const { service, prisma, runner } = makeHarness();
    prisma.reportArchive.findMany.mockResolvedValue([
      {
        id: 'arch-1',
        tenantId: 't-1',
        reportCode: 'sales-journal',
        version: 1,
        parentId: null,
        titleUz: 'Sotuv jurnali',
        titleRu: 'Журнал продаж',
        locale: 'uz',
        periodFrom: new Date('2026-11-01T00:00:00.000Z'),
        periodTo: new Date('2026-11-30T00:00:00.000Z'),
        currencyMode: 'ALL_SEPARATED',
        preparedById: 'u-admin',
        submittedTo: 'Direktor',
        submittedAt: new Date('2026-12-01T00:00:00.000Z'),
        hiddenAt: null,
        payloadHash: 'hash-original',
        filesJson: [],
      },
    ]);
    runner.run.mockResolvedValueOnce({
      ...(await runner.run()),
      payloadHash: 'hash-changed-after-cancellation',
    });

    const list = await service.listArchive('t-1', admin, {});
    expect(list[0].isStale).toBe(true);
  });

  it('enforces expiry, revocation, and password on public share links (Tests F, G)', async () => {
    const { service, prisma } = makeHarness();

    // Expired link
    prisma.reportShareLink.findUnique.mockResolvedValueOnce({
      id: 'l-1',
      token: 'tok-expired',
      expiresAt: new Date(Date.now() - 60_000),
      revokedAt: null,
      passwordHash: null,
      archive: {},
    });
    await expect(
      service.readPublicShareLink('tok-expired'),
    ).rejects.toBeInstanceOf(GoneException);

    // Revoked link
    prisma.reportShareLink.findUnique.mockResolvedValueOnce({
      id: 'l-2',
      token: 'tok-revoked',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
      passwordHash: null,
      archive: {},
    });
    await expect(
      service.readPublicShareLink('tok-revoked'),
    ).rejects.toBeInstanceOf(GoneException);

    // Password-protected link
    const passwordHash = await bcrypt.hash('secret123', 4);
    prisma.reportShareLink.findUnique.mockResolvedValue({
      id: 'l-3',
      token: 'tok-pw',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      passwordHash,
      archive: {
        summaryText: 'Test summary',
        preparerNote: null,
        submittedAt: new Date('2026-12-01T00:00:00.000Z'),
        payloadJson: { meta: { code: 'sales-journal' } },
      },
    });
    expect(await service.readPublicShareLink('tok-pw')).toEqual({
      requiresPassword: true,
    });
    await expect(
      service.readPublicShareLink('tok-pw', 'wrong'),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    prisma.reportShareLink.update.mockResolvedValueOnce({});
    const ok = await service.readPublicShareLink('tok-pw', 'secret123');
    expect(ok.requiresPassword).toBe(false);
  });

  it('writes audit log entries on export and submit (Test N)', async () => {
    const { service, prisma, audit } = makeHarness();
    await service.exportReport('t-1', admin, 'sales-journal', {
      format: 'XLSX',
    });
    expect(audit.logAction).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't-1',
        entityType: 'Report',
        entityId: 'sales-journal',
      }),
    );

    prisma.reportArchive.create.mockResolvedValueOnce({
      id: 'arch-new',
      reportCode: 'sales-journal',
      version: 1,
      parentId: null,
      titleUz: 'Sotuv jurnali',
      titleRu: 'Журнал продаж',
      locale: 'uz',
      periodFrom: new Date('2026-11-01T00:00:00.000Z'),
      periodTo: new Date('2026-11-30T00:00:00.000Z'),
      currencyMode: 'ALL_SEPARATED',
      preparedById: 'u-admin',
      submittedTo: 'Rahbar',
      submittedAt: new Date('2026-12-21T08:00:00.000Z'),
      hiddenAt: null,
      summaryText: 'Jami yozuvlar: 1 ta.',
      preparerNote: null,
    });

    await service.submitToArchive('t-1', admin, 'sales-journal', {
      submittedTo: 'Rahbar',
    });
    expect(audit.logAction).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 't-1',
        entityType: 'ReportArchive',
        entityId: 'arch-new',
      }),
    );
  });
});
