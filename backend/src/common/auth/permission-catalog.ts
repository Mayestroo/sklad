import type { PermissionAction } from '@prisma/client';

/**
 * The single list of permissions that exist. Seeders create exactly these
 * `<module>:<action>` slugs, and every @RequirePermissions() must use one of
 * them (enforced by permission-catalog.spec.ts). Document lifecycle changes
 * such as post / unpost / cancel use `<module>:edit`. Closing and reopening
 * an accounting period use `accounting:close` / `accounting:reopen`.
 */
export const PERMISSION_DESCRIPTIONS: Readonly<
  Record<string, Partial<Record<PermissionAction, { uz: string; ru: string }>>>
> = {
  dashboard: {
    VIEW: { uz: "Bosh sahifani ko'rish", ru: 'Просмотр главной страницы' },
  },
  inventory: {
    VIEW: { uz: "Omborni ko'rish", ru: 'Просмотр склада' },
    CREATE: {
      uz: 'Ombor hujjatlarini yaratish',
      ru: 'Создание складских документов',
    },
    EDIT: {
      uz: 'Ombor hujjatlarini tahrirlash',
      ru: 'Редактирование складских документов',
    },
    DELETE: {
      uz: "Ombor hujjatlarini o'chirish",
      ru: 'Удаление складских документов',
    },
  },
  // Production (TZ 9.3): create, complete and cancel are separate rights.
  // Also inserted for existing databases by migration
  // 20261121000100_production_tz_data (keep the texts in sync).
  production: {
    VIEW: { uz: "Ishlab chiqarishni ko'rish", ru: 'Просмотр производства' },
    CREATE: {
      uz: 'Retseptura va ishlab chiqarish hujjatlarini yaratish',
      ru: 'Создание рецептур и производственных документов',
    },
    EDIT: {
      uz: 'Retseptura va hujjatlarni tahrirlash, ishlab chiqarishni boshlash',
      ru: 'Редактирование рецептур и документов, запуск производства',
    },
    DELETE: {
      uz: "Retsepturalarni o'chirish va arxivlash",
      ru: 'Удаление и архивирование рецептур',
    },
    COMPLETE: {
      uz: 'Ishlab chiqarishni yakunlash',
      ru: 'Завершение производства',
    },
    CANCEL: {
      uz: 'Ishlab chiqarish hujjatini bekor qilish (storno)',
      ru: 'Отмена производственного документа (сторно)',
    },
  },
  sales: {
    VIEW: { uz: "Sotuvni ko'rish", ru: 'Просмотр продаж' },
    CREATE: {
      uz: 'Sotuv hujjatlarini yaratish',
      ru: 'Создание документов продажи',
    },
    EDIT: {
      uz: 'Sotuv hujjatlarini tahrirlash',
      ru: 'Редактирование документов продажи',
    },
    DELETE: {
      uz: "Sotuv hujjatlarini o'chirish",
      ru: 'Удаление документов продажи',
    },
  },
  accounting: {
    VIEW: { uz: "Buxgalteriyani ko'rish", ru: 'Просмотр бухгалтерии' },
    CREATE: {
      uz: 'Buxgalteriya yozuvlarini yaratish',
      ru: 'Создание бухгалтерских записей',
    },
    EDIT: {
      uz: 'Buxgalteriya yozuvlarini tahrirlash',
      ru: 'Редактирование бухгалтерских записей',
    },
    DELETE: {
      uz: "Buxgalteriya yozuvlarini o'chirish",
      ru: 'Удаление бухгалтерских записей',
    },
    // D4 period closing. Also inserted for existing databases by migration
    // 20261113000100_accounting_period_permissions (keep the texts in sync).
    CLOSE: { uz: 'Hisobot davrini yopish', ru: 'Закрытие отчётного периода' },
    REOPEN: {
      uz: 'Yopilgan davrni qayta ochish',
      ru: 'Повторное открытие закрытого периода',
    },
  },
  analytics: {
    VIEW: { uz: "Tahlillarni ko'rish", ru: 'Просмотр аналитики' },
  },
  // Reports module (ADR 0031). Also inserted for existing databases by
  // migration 20261221140000_reports_module (keep the texts in sync).
  reports: {
    VIEW: {
      uz: "Hisobotlarni ko'rish va yuklab olish",
      ru: 'Просмотр и скачивание отчётов',
    },
    CREATE: {
      uz: 'Hisobotni topshirish va ulashish havolasi yaratish',
      ru: 'Отправка отчёта в архив и создание ссылок доступа',
    },
    EDIT: {
      uz: 'Hisobot jadvali va sozlamalarini boshqarish',
      ru: 'Управление расписанием и настройками отчётов',
    },
    DELETE: {
      uz: 'Arxivdagi hisobotni yashirish',
      ru: 'Скрытие архивного отчёта',
    },
  },
  finance: {
    VIEW: { uz: "Moliyani ko'rish", ru: 'Просмотр финансов' },
    CREATE: {
      uz: 'Moliya operatsiyalarini yaratish',
      ru: 'Создание финансовых операций',
    },
    EDIT: {
      uz: 'Moliya operatsiyalarini tahrirlash',
      ru: 'Редактирование финансовых операций',
    },
    DELETE: {
      uz: "Moliya operatsiyalarini o'chirish",
      ru: 'Удаление финансовых операций',
    },
  },
  billing: {
    VIEW: { uz: "Billingni ko'rish", ru: 'Просмотр биллинга' },
    EDIT: {
      uz: 'Billing sozlamalarini tahrirlash',
      ru: 'Редактирование настроек биллинга',
    },
  },
  settings: {
    VIEW: { uz: "Sozlamalarni ko'rish", ru: 'Просмотр настроек' },
    EDIT: { uz: 'Sozlamalarni tahrirlash', ru: 'Редактирование настроек' },
  },
  users: {
    VIEW: {
      uz: "Foydalanuvchilarni ko'rish",
      ru: 'Просмотр пользователей',
    },
    CREATE: { uz: 'Foydalanuvchi yaratish', ru: 'Создание пользователей' },
    EDIT: {
      uz: 'Foydalanuvchini tahrirlash',
      ru: 'Редактирование пользователей',
    },
    DELETE: {
      uz: "Foydalanuvchini o'chirish",
      ru: 'Удаление пользователей',
    },
  },
};

export interface PermissionDefinition {
  module: string;
  action: PermissionAction;
  slug: string;
  description: { uz: string; ru: string };
}

export const PERMISSIONS: readonly PermissionDefinition[] = Object.entries(
  PERMISSION_DESCRIPTIONS,
).flatMap(([module, actions]) =>
  (
    Object.entries(actions) as [PermissionAction, { uz: string; ru: string }][]
  ).map(([action, description]) => ({
    module,
    action,
    slug: `${module}:${action.toLowerCase()}`,
    description,
  })),
);

export const ALL_PERMISSION_SLUGS: ReadonlySet<string> = new Set(
  PERMISSIONS.map((p) => p.slug),
);

export type PermissionRef = { module: string; action: PermissionAction };

export interface SystemRoleDefinition {
  slug: string;
  name: { uz: string; ru: string };
  /** Whether the role holds a permission. */
  grants: (permission: PermissionRef) => boolean;
}

/**
 * The system roles (tenantId = null) and what each holds. Used by both
 * seeders; the resulting matrix is pinned in system-roles.spec.ts.
 * super_admin and company_admin also bypass PermissionsGuard.
 */
export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    slug: 'super_admin',
    name: { uz: 'Super Admin', ru: 'Супер Администратор' },
    grants: () => true,
  },
  {
    slug: 'company_admin',
    name: { uz: 'Kompaniya Admini', ru: 'Администратор компании' },
    grants: (p) => p.module !== 'billing' || p.action === 'VIEW',
  },
  {
    slug: 'manager',
    name: { uz: 'Rahbar', ru: 'Руководитель' },
    grants: (p) =>
      [
        'dashboard',
        'analytics',
        'reports',
        'inventory',
        'production',
        'sales',
        'finance',
      ].includes(p.module) ||
      (['accounting', 'settings', 'users', 'billing'].includes(p.module) &&
        p.action === 'VIEW'),
  },
  {
    slug: 'accountant',
    name: { uz: 'Buxgalter', ru: 'Бухгалтер' },
    grants: (p) =>
      // Reopening a closed period is left to the company admin.
      (p.module === 'accounting' && p.action !== 'REOPEN') ||
      (p.module === 'reports' && p.action !== 'DELETE') ||
      ['dashboard', 'analytics', 'finance'].includes(p.module) ||
      (p.module === 'inventory' && p.action === 'VIEW') ||
      (p.module === 'production' && p.action === 'VIEW') ||
      (p.module === 'sales' && p.action === 'VIEW'),
  },
  {
    slug: 'warehouse_manager',
    name: { uz: 'Ombor mudiri', ru: 'Заведующий складом' },
    grants: (p) =>
      p.module === 'inventory' ||
      p.module === 'dashboard' ||
      (p.module === 'production' && p.action === 'VIEW') ||
      (p.module === 'reports' && ['VIEW', 'CREATE'].includes(p.action)) ||
      (p.module === 'sales' && p.action === 'VIEW'),
  },
  {
    slug: 'salesperson',
    name: { uz: 'Sotuvchi', ru: 'Продавец' },
    grants: (p) =>
      (p.module === 'sales' && p.action !== 'DELETE') ||
      p.module === 'dashboard' ||
      (p.module === 'reports' && ['VIEW', 'CREATE'].includes(p.action)) ||
      (['inventory', 'production'].includes(p.module) && p.action === 'VIEW'),
  },
  {
    slug: 'production_worker',
    name: { uz: 'Ishlab chiqarish xodimi', ru: 'Работник производства' },
    grants: (p) =>
      (p.module === 'production' &&
        ['VIEW', 'CREATE', 'EDIT', 'COMPLETE'].includes(p.action)) ||
      (p.module === 'inventory' && p.action === 'VIEW') ||
      p.module === 'dashboard',
  },
  {
    slug: 'cashier',
    name: { uz: 'Kassir', ru: 'Кассир' },
    grants: (p) =>
      (p.module === 'sales' && ['VIEW', 'CREATE'].includes(p.action)) ||
      (p.module === 'finance' && ['VIEW', 'CREATE'].includes(p.action)) ||
      (p.module === 'reports' && p.action === 'VIEW') ||
      p.module === 'dashboard',
  },
  {
    slug: 'viewer',
    name: { uz: "Faqat ko'rish", ru: 'Только просмотр' },
    grants: (p) => p.action === 'VIEW',
  },
];

/** Sorted permission slugs a system role holds. */
export function systemRolePermissionSlugs(roleSlug: string): string[] {
  const role = SYSTEM_ROLES.find((r) => r.slug === roleSlug);
  if (!role) throw new Error(`Unknown system role: ${roleSlug}`);
  return PERMISSIONS.filter((p) => role.grants(p))
    .map((p) => p.slug)
    .sort();
}
