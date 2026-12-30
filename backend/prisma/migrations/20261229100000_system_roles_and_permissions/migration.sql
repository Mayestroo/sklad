-- System roles update: add Rahbar (manager) and Ishlab chiqarish xodimi
-- (production_worker), and sync permissions for accountant, warehouse_manager,
-- and salesperson to match SYSTEM_ROLES in permission-catalog.ts.
-- Idempotent: safe to run again.

-- 1. Create new system roles (tenant_id IS NULL, is_system_role = true).
--    Note: PostgreSQL treats NULLs as distinct in UNIQUE(tenant_id, slug), so
--    use WHERE NOT EXISTS instead of ON CONFLICT.
INSERT INTO "roles" ("id", "tenant_id", "slug", "name", "is_system_role")
SELECT gen_random_uuid()::text, NULL, 'manager',
       '{"uz": "Rahbar", "ru": "Руководитель"}'::jsonb, true
 WHERE NOT EXISTS (
   SELECT 1 FROM "roles" WHERE "tenant_id" IS NULL AND "slug" = 'manager'
 );

INSERT INTO "roles" ("id", "tenant_id", "slug", "name", "is_system_role")
SELECT gen_random_uuid()::text, NULL, 'production_worker',
       '{"uz": "Ishlab chiqarish xodimi", "ru": "Работник производства"}'::jsonb, true
 WHERE NOT EXISTS (
   SELECT 1 FROM "roles" WHERE "tenant_id" IS NULL AND "slug" = 'production_worker'
 );

-- Keep warehouse_manager display name in sync with permission-catalog.ts.
UPDATE "roles"
   SET "name" = '{"uz": "Ombor mudiri", "ru": "Заведующий складом"}'::jsonb
 WHERE "tenant_id" IS NULL AND "is_system_role" = true AND "slug" = 'warehouse_manager';

-- 2. Sync role_permissions for manager (Rahbar).
DELETE FROM "role_permissions" rp
 USING "roles" r, "permissions" p
 WHERE rp."role_id" = r."id"
   AND rp."permission_id" = p."id"
   AND r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'manager'
   AND NOT (
     p."module" IN ('dashboard', 'analytics', 'reports', 'inventory', 'production', 'sales', 'finance')
     OR (p."module" IN ('accounting', 'settings', 'users', 'billing') AND p."action" = 'VIEW')
   );

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p
    ON p."module" IN ('dashboard', 'analytics', 'reports', 'inventory', 'production', 'sales', 'finance')
    OR (p."module" IN ('accounting', 'settings', 'users', 'billing') AND p."action" = 'VIEW')
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'manager'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 3. Sync role_permissions for accountant (Buxgalter): adds finance:*.
DELETE FROM "role_permissions" rp
 USING "roles" r, "permissions" p
 WHERE rp."role_id" = r."id"
   AND rp."permission_id" = p."id"
   AND r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'accountant'
   AND NOT (
     (p."module" = 'accounting' AND p."action" <> 'REOPEN')
     OR (p."module" = 'reports' AND p."action" <> 'DELETE')
     OR p."module" IN ('dashboard', 'analytics', 'finance')
     OR (p."module" IN ('inventory', 'production', 'sales') AND p."action" = 'VIEW')
   );

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p
    ON (p."module" = 'accounting' AND p."action" <> 'REOPEN')
    OR (p."module" = 'reports' AND p."action" <> 'DELETE')
    OR p."module" IN ('dashboard', 'analytics', 'finance')
    OR (p."module" IN ('inventory', 'production', 'sales') AND p."action" = 'VIEW')
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'accountant'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 4. Sync role_permissions for warehouse_manager (Ombor mudiri): narrows production to VIEW.
DELETE FROM "role_permissions" rp
 USING "roles" r, "permissions" p
 WHERE rp."role_id" = r."id"
   AND rp."permission_id" = p."id"
   AND r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'warehouse_manager'
   AND NOT (
     p."module" IN ('inventory', 'dashboard')
     OR (p."module" = 'production' AND p."action" = 'VIEW')
     OR (p."module" = 'reports' AND p."action" IN ('VIEW', 'CREATE'))
     OR (p."module" = 'sales' AND p."action" = 'VIEW')
   );

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p
    ON p."module" IN ('inventory', 'dashboard')
    OR (p."module" = 'production' AND p."action" = 'VIEW')
    OR (p."module" = 'reports' AND p."action" IN ('VIEW', 'CREATE'))
    OR (p."module" = 'sales' AND p."action" = 'VIEW')
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'warehouse_manager'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 5. Sync role_permissions for salesperson (Sotuvchi): removes sales:delete.
DELETE FROM "role_permissions" rp
 USING "roles" r, "permissions" p
 WHERE rp."role_id" = r."id"
   AND rp."permission_id" = p."id"
   AND r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'salesperson'
   AND NOT (
     (p."module" = 'sales' AND p."action" <> 'DELETE')
     OR p."module" = 'dashboard'
     OR (p."module" = 'reports' AND p."action" IN ('VIEW', 'CREATE'))
     OR (p."module" IN ('inventory', 'production') AND p."action" = 'VIEW')
   );

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p
    ON (p."module" = 'sales' AND p."action" <> 'DELETE')
    OR p."module" = 'dashboard'
    OR (p."module" = 'reports' AND p."action" IN ('VIEW', 'CREATE'))
    OR (p."module" IN ('inventory', 'production') AND p."action" = 'VIEW')
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'salesperson'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;

-- 6. Sync role_permissions for production_worker (Ishlab chiqarish xodimi).
DELETE FROM "role_permissions" rp
 USING "roles" r, "permissions" p
 WHERE rp."role_id" = r."id"
   AND rp."permission_id" = p."id"
   AND r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'production_worker'
   AND NOT (
     (p."module" = 'production' AND p."action" IN ('VIEW', 'CREATE', 'EDIT', 'COMPLETE'))
     OR (p."module" = 'inventory' AND p."action" = 'VIEW')
     OR p."module" = 'dashboard'
   );

INSERT INTO "role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, r."id", p."id"
  FROM "roles" r
  JOIN "permissions" p
    ON (p."module" = 'production' AND p."action" IN ('VIEW', 'CREATE', 'EDIT', 'COMPLETE'))
    OR (p."module" = 'inventory' AND p."action" = 'VIEW')
    OR p."module" = 'dashboard'
 WHERE r."tenant_id" IS NULL AND r."is_system_role" = true AND r."slug" = 'production_worker'
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
