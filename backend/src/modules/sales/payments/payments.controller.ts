import { Controller, Get, Post, Body, UseGuards } from '@nestjs/common';
import { PaymentsService } from './payments.service';
import { PushService } from '../../notifications/push.service';
import { CreatePaymentDto } from '../dto';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { TenantGuard } from '../../../common/guards/tenant.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { RequirePermissions } from '../../../common/decorators/require-permissions.decorator';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';

@UseGuards(JwtAuthGuard, TenantGuard, PermissionsGuard)
@Controller('api/sales/payments')
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly push: PushService,
  ) {}

  @Post()
  @RequirePermissions('sales:create')
  async register(
    @CurrentTenant() tenantId: string,
    @CurrentUser('id') userId: string,
    @Body() dto: CreatePaymentDto,
  ) {
    const payment = await this.paymentsService.registerPayment(
      tenantId,
      dto,
      userId,
    );
    void this.push.notifyCustomerPayment(tenantId, payment.id, userId);
    return payment;
  }

  @Get()
  @RequirePermissions('sales:view')
  findAll(@CurrentTenant() tenantId: string) {
    return this.paymentsService.findAllByTenant(tenantId);
  }
}
