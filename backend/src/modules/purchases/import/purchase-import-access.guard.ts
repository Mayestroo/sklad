import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import type { AppRequest } from '../../../common/auth/request-context';

/**
 * TZ §14 RBAC matrix for Excel purchase import:
 * - super_admin / company_admin: allowed
 * - accountant (Buxgalter): allowed (without granting full manual inventory:create)
 * - users with inventory:create (e.g. warehouse_manager, purchase manager): allowed
 * - salesperson / cashier / viewer: forbidden
 */
@Injectable()
export class PurchaseImportAccessGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<AppRequest>();
    if (!user) {
      throw new ForbiddenException('User authentication context missing');
    }

    const roles = user.roles ?? [];
    if (
      roles.includes('super_admin') ||
      roles.includes('company_admin') ||
      roles.includes('accountant')
    ) {
      return true;
    }

    const permissions = new Set<string>(user.permissions ?? []);
    if (permissions.has('inventory:create')) {
      return true;
    }

    throw new ForbiddenException(
      "Import uchun ruxsat yo'q / Нет прав на импорт из Excel",
    );
  }
}
