import {
  PERMISSIONS,
  SYSTEM_ROLES,
  type PermissionRef,
} from '../auth/permission-catalog';
import * as bcrypt from 'bcrypt';
import type { PrismaClient } from '@prisma/client';
import { Logger } from '@nestjs/common';

const logger = new Logger('AutoSeed');

/**
 * The demo company with its known admin password is for local development
 * and demos only. Production seeds the system reference data and nothing
 * else, unless SEED_DEMO_TENANT=true asks for the demo explicitly.
 */
export function shouldSeedDemoTenant(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (env.SEED_DEMO_TENANT !== undefined) {
    return env.SEED_DEMO_TENANT === 'true';
  }
  return env.NODE_ENV !== 'production';
}

export async function autoSeedIfEmpty(prisma: PrismaClient) {
  try {
    const userCount = await prisma.user.count();
    if (userCount > 0) {
      return;
    }

    logger.log('Database is empty: seeding system reference data.');

    // 1. Currencies
    const currencies = [
      {
        code: 'UZS',
        name: { uz: "O'zbek so'mi", ru: 'Узбекский сум' },
        symbol: "so'm",
        isDefault: true,
      },
      {
        code: 'USD',
        name: { uz: 'AQSH dollari', ru: 'Доллар США' },
        symbol: '$',
        isDefault: false,
      },
      {
        code: 'EUR',
        name: { uz: 'Yevro', ru: 'Евро' },
        symbol: '€',
        isDefault: false,
      },
      {
        code: 'RUB',
        name: { uz: 'Rossiya rubli', ru: 'Российский рубль' },
        symbol: '₽',
        isDefault: false,
      },
    ];

    for (const currency of currencies) {
      await prisma.currency.upsert({
        where: { code: currency.code },
        update: {},
        create: currency,
      });
    }

    // 2. Tax Rates
    const taxRates = [
      {
        name: { uz: 'QQS 12%', ru: 'НДС 12%' },
        rate: 12.0,
        code: 'VAT_12',
        isDefault: true,
      },
      {
        name: { uz: "QQS yo'q", ru: 'Без НДС' },
        rate: 0.0,
        code: 'NO_TAX',
        isDefault: false,
      },
    ];

    for (const tax of taxRates) {
      const existing = await prisma.taxRate.findFirst({
        where: { code: tax.code, tenantId: null },
      });
      if (!existing) {
        await prisma.taxRate.create({ data: tax });
      }
    }

    // 3. System Permissions
    for (const p of PERMISSIONS) {
      await prisma.permission.upsert({
        where: { slug: p.slug },
        update: {},
        create: {
          module: p.module,
          action: p.action,
          slug: p.slug,
          description: p.description,
        },
      });
    }

    // 4. System Roles
    const allPermissions = await prisma.permission.findMany();
    const systemRoles = SYSTEM_ROLES.map((role) => ({
      slug: role.slug,
      name: role.name,
      permissions: allPermissions
        .filter((p: PermissionRef) => role.grants(p))
        .map((p: { id: string }) => p.id),
    }));

    for (const role of systemRoles) {
      const existing = await prisma.role.findFirst({
        where: { slug: role.slug, tenantId: null },
      });
      const roleRecord =
        existing ||
        (await prisma.role.create({
          data: {
            slug: role.slug,
            name: role.name,
            isSystemRole: true,
            tenantId: null,
          },
        }));
      for (const permId of role.permissions) {
        const exists = await prisma.rolePermission.findFirst({
          where: { roleId: roleRecord.id, permissionId: permId },
        });
        if (!exists) {
          await prisma.rolePermission.create({
            data: { roleId: roleRecord.id, permissionId: permId },
          });
        }
      }
    }

    if (!shouldSeedDemoTenant()) {
      logger.log(
        'System data seeded. No demo company (create the first one with npm run create:superadmin).',
      );
      return;
    }

    // 5. Demo Company & Admin User (development and demos only)
    let company = await prisma.company.findUnique({
      where: { slug: 'orient-trading' },
    });
    if (!company) {
      company = await prisma.company.create({
        data: {
          name: { uz: 'Orient Trading MCHJ', ru: 'ООО Orient Trading' },
          slug: 'orient-trading',
          status: 'ACTIVE',
        },
      });
    }

    const hashedPassword = await bcrypt.hash('Admin123!', 10);
    let adminUser = await prisma.user.findFirst({
      where: { email: 'admin@orient.uz' },
    });
    if (!adminUser) {
      adminUser = await prisma.user.create({
        data: {
          tenantId: company.id,
          email: 'admin@orient.uz',
          passwordHash: hashedPassword,
          firstName: 'Alisher',
          lastName: 'Navoiy',
          preferredLanguage: 'uz',
          isActive: true,
        },
      });
      const companyAdminRole = await prisma.role.findFirst({
        where: { slug: 'company_admin', tenantId: null },
      });
      if (companyAdminRole) {
        await prisma.userRole.create({
          data: { userId: adminUser.id, roleId: companyAdminRole.id },
        });
      }
    } else {
      await prisma.user.update({
        where: { id: adminUser.id },
        data: { passwordHash: hashedPassword, isActive: true },
      });
    }

    logger.warn(
      'Demo company seeded with admin@orient.uz / Admin123! - for development only.',
    );
  } catch (error) {
    logger.error(
      'Auto-seed failed',
      error instanceof Error ? error.stack : String(error),
    );
  }
}
