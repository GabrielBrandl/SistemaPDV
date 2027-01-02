import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { TenantsService } from './tenants.service';
import { CreateTenantDto } from './dto/create-tenant.dto';
import { OnboardTenantDto } from './dto/onboard-tenant.dto';
import { UpdateTenantDto } from './dto/update-tenant.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { Roles, RolesGuard } from '../common/guards/roles.guard';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/types/auth-user';
import { clientKey, consumeRateLimit } from '../common/rate-limit';

@Controller('tenants')
export class TenantsController {
  constructor(private readonly tenantsService: TenantsService) {}

  @Post('onboard')
  onboard(@Body() dto: OnboardTenantDto, @Req() req: Request) {
    const ip =
      (req.headers['x-forwarded-for'] as string)?.split(',')[0] || req.ip;
    const limited = consumeRateLimit(clientKey(ip, 'onboard'), 5, 60 * 60 * 1000);
    if (!limited.ok) {
      throw new HttpException(
        {
          code: 'RATE_LIMIT',
          message: 'Muitas tentativas. Aguarde e tente novamente.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return this.tenantsService.onboard(dto);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  findAll() {
    return this.tenantsService.findAll();
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    if (!user.tenantId) {
      return { tenant: null, role: user.role };
    }
    const stats = await this.tenantsService.getStats(user.tenantId);
    return { ...stats, role: user.role };
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'admin', 'platform_admin', 'tenant_admin')
  findOne(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    if (user.role !== 'super_admin' && user.role !== 'platform_admin' && user.tenantId !== id) {
      return this.tenantsService.findOnePublic(user.tenantId!);
    }
    return this.tenantsService.findOnePublic(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin')
  async create(@Body() dto: CreateTenantDto) {
    const tenant = await this.tenantsService.create(dto);
    return this.tenantsService.findOnePublic(tenant.id);
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('super_admin', 'admin', 'platform_admin', 'tenant_admin')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateTenantDto,
    @CurrentUser() user: AuthUser,
  ) {
    const isPlatform =
      user.role === 'super_admin' || user.role === 'platform_admin';
    const targetId = isPlatform ? id : user.tenantId!;
    if (!isPlatform) {
      const {
        plano,
        status,
        max_terminais,
        max_eventos,
        max_usuarios,
        ...safe
      } = dto;
      void plano;
      void status;
      void max_terminais;
      void max_eventos;
      void max_usuarios;
      return this.tenantsService.update(targetId, safe);
    }
    return this.tenantsService.update(targetId, dto);
  }
}
