import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { SyncService } from './sync.service';
import { SyncDto } from './dto/sync.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  PermissionsGuard,
  RequirePermission,
} from '../common/guards/permissions.guard';
import { TenantId } from '../common/decorators/tenant-id.decorator';

@Controller('sync')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post()
  @RequirePermission('pos.sell')
  sync(@TenantId() tenantId: string, @Body() dto: SyncDto) {
    return this.syncService.enqueue(tenantId, dto);
  }

  @Post('process')
  @RequirePermission('pos.sell')
  process(@TenantId() tenantId: string, @Body('pdv_id') pdvId?: string) {
    return this.syncService.processPending(tenantId, pdvId);
  }

  @Get('pending/:pdvId')
  @RequirePermission('pos.sell')
  pending(@TenantId() tenantId: string, @Param('pdvId') pdvId: string) {
    return this.syncService.getPending(tenantId, pdvId);
  }
}
