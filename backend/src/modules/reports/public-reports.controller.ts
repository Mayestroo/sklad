import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { VerifyShareLinkPasswordDto } from './dto/reports.dto';
import { ReportsService } from './reports.service';

/**
 * Unauthenticated read-only endpoint for executive share links (TZ §8, §12).
 * Access is strictly scoped to a single cryptographically random token that
 * enforces expiry, immediate revocation, and optional password verification.
 */
@Controller('api/public/share/reports')
export class PublicReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get(':token')
  readSharedReport(@Param('token') token: string) {
    return this.reports.readPublicShareLink(token);
  }

  @Post(':token/unlock')
  unlockSharedReport(
    @Param('token') token: string,
    @Body() dto: VerifyShareLinkPasswordDto,
  ) {
    return this.reports.readPublicShareLink(token, dto.password);
  }
}
