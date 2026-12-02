import { Global, Module } from '@nestjs/common';
import { PushDevicesController } from './push-devices.controller';
import { PushService } from './push.service';

/** Global so document controllers can notify without importing this module. */
@Global()
@Module({
  controllers: [PushDevicesController],
  providers: [PushService],
  exports: [PushService],
})
export class NotificationsModule {}
