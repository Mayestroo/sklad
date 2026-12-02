import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Put,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../common/auth/request-context';
import { PushTokenDto, RegisterPushDeviceDto } from './dto/push-device.dto';
import { PUSH_EVENTS } from './push-events';
import { PushService } from './push.service';

/**
 * The caller's own phone and its notification switches. Like the device list
 * (/auth/sessions) it acts only on the signed-in user, so it needs no tenant
 * permission; the device is bound to the session of the access token.
 */
@UseGuards(JwtAuthGuard)
@Controller('api/auth/push-devices')
export class PushDevicesController {
  constructor(private readonly push: PushService) {}

  /** The notification kinds this server can send. */
  @Get('events')
  events() {
    return PUSH_EVENTS;
  }

  @Put()
  register(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegisterPushDeviceDto,
  ) {
    if (!user.tenantId) {
      throw new BadRequestException('Notifications need a company account');
    }
    if (!user.sessionId) {
      throw new BadRequestException(
        'Sign in again to turn on notifications on this device',
      );
    }
    return this.push.register(
      { id: user.id, tenantId: user.tenantId },
      user.sessionId,
      dto,
    );
  }

  @Delete()
  unregister(@CurrentUser('id') userId: string, @Body() dto: PushTokenDto) {
    return this.push.unregister(userId, dto.token);
  }
}
