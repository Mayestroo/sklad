import {
  Controller,
  Post,
  Get,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
  NotFoundException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { AuthSessionsService } from './auth-sessions.service';
import {
  RegisterCompanyDto,
  LoginDto,
  RefreshTokenDto,
  ConfirmRegistrationDto,
} from './dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AppRequest } from '../../common/auth/request-context';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { strictThrottle } from '../../common/rate-limit/rate-limit';

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly sessions: AuthSessionsService,
  ) {}

  /** Sign-up step 1 (D3): 202, the same answer for every request. */
  @Post('register')
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(strictThrottle('register'))
  register(@Body() dto: RegisterCompanyDto) {
    return this.authService.registerCompany(dto);
  }

  /** Sign-up step 2 (D3): the emailed link; creates the company, signs in. */
  @Post('register/confirm')
  @Throttle(strictThrottle('registerConfirm'))
  confirmRegistration(
    @Body() dto: ConfirmRegistrationDto,
    @Req() req: AppRequest,
  ) {
    return this.authService.confirmRegistration(dto.token, {
      platform: 'web',
      ...clientOf(req),
    });
  }

  @Post('login')
  @Throttle(strictThrottle('login'))
  login(@Body() dto: LoginDto, @Req() req: AppRequest) {
    const { ipAddress, userAgent } = clientOf(req);
    return this.authService.login(dto, ipAddress, userAgent);
  }

  /** New access token and a new refresh token (the old one stops working). */
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Throttle(strictThrottle('refresh'))
  refresh(@Body() dto: RefreshTokenDto, @Req() req: AppRequest) {
    return this.authService.refreshToken(dto, clientOf(req));
  }

  /** Signs this device out: its session is revoked. Always 200. */
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @Throttle(strictThrottle('refresh'))
  logout(@Body() dto: RefreshTokenDto) {
    return this.authService.logout(dto);
  }

  /** The caller's signed-in devices; `current` marks this one. */
  @UseGuards(JwtAuthGuard)
  @Get('sessions')
  async listSessions(
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') sessionId: string | undefined,
  ) {
    const rows = await this.sessions.listActive(userId);
    return rows.map((row) => ({ ...row, current: row.id === sessionId }));
  }

  /** Signs every other device out; this one stays signed in. */
  @UseGuards(JwtAuthGuard)
  @Delete('sessions')
  async revokeOtherSessions(
    @CurrentUser('id') userId: string,
    @CurrentUser('sessionId') sessionId: string | undefined,
  ) {
    const revoked = await this.sessions.revokeAll(
      userId,
      'REVOKED_BY_USER',
      sessionId,
    );
    return { revoked };
  }

  /** Signs one of the caller's devices out. */
  @UseGuards(JwtAuthGuard)
  @Delete('sessions/:id')
  async revokeSession(
    @CurrentUser('id') userId: string,
    @Param('id') id: string,
  ) {
    const revoked = await this.sessions.revoke(userId, id, 'REVOKED_BY_USER');
    if (!revoked) throw new NotFoundException('Session not found');
    return { revoked };
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  getProfile(@CurrentUser('id') userId: string) {
    return this.authService.getProfile(userId);
  }
}

/** Client address and user agent recorded on the session (shown in the device list). */
function clientOf(req: AppRequest): { ipAddress?: string; userAgent?: string } {
  const forwarded = req.headers['x-forwarded-for'];
  const ipAddress =
    req.ip ||
    (typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : undefined);
  const ua = req.headers['user-agent'];
  return { ipAddress, userAgent: typeof ua === 'string' ? ua : undefined };
}
