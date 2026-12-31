import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { PdvService } from './pdv.service';
import { OpenSessionDto } from './dto/open-session.dto';
import { CloseSessionDto } from './dto/close-session.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  PermissionsGuard,
  RequirePermission,
} from '../common/guards/permissions.guard';
import { TenantId } from '../common/decorators/tenant-id.decorator';

@Controller('pdv')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PdvController {
  constructor(private readonly pdvService: PdvService) {}

  @Post('sessions/open')
  @RequirePermission('pos.sell', 'cash.open')
  openSession(@TenantId() tenantId: string, @Body() dto: OpenSessionDto) {
    return this.pdvService.openSession(tenantId, dto);
  }

  @Post('sessions/close')
  @RequirePermission('pos.sell', 'cash.close')
  closeSession(@TenantId() tenantId: string, @Body() dto: CloseSessionDto) {
    return this.pdvService.closeSession(tenantId, dto);
  }

  @Get('terminals')
  @RequirePermission('pos.sell', 'terminals.manage')
  listTerminals(@TenantId() tenantId: string) {
    return this.pdvService.listTerminals(tenantId);
  }

  @Get(':id/status')
  @RequirePermission('pos.sell', 'terminals.manage')
  getStatus(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.pdvService.getTerminalStatus(tenantId, id);
  }
}
