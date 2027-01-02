import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ComandasService } from './comandas.service';
import {
  AddComandaItemsDto,
  CloseComandaDto,
  UpdateComandaItemDto,
  NfcTapDto,
  OpenQrDto,
  OpenWalkInDto,
  PayComandaDto,
} from './dto/comanda.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  PermissionsGuard,
  RequirePermission,
} from '../common/guards/permissions.guard';
import { TenantId } from '../common/decorators/tenant-id.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthUser } from '../common/types/auth-user';

@Controller('comandas')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class ComandasController {
  constructor(private readonly comandasService: ComandasService) {}

  @Get('payment-methods')
  @RequirePermission('pos.sell')
  paymentMethods() {
    return this.comandasService.paymentMethods();
  }

  @Get('open')
  @RequirePermission('pos.sell')
  listOpen(@TenantId() tenantId: string) {
    return this.comandasService.listOpen(tenantId);
  }

  @Post('nfc/tap')
  @RequirePermission('pos.sell')
  nfcTap(
    @TenantId() tenantId: string,
    @Body() dto: NfcTapDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comandasService.nfcTap(tenantId, dto, user.id);
  }

  @Post('qr')
  @RequirePermission('pos.sell')
  openByQr(
    @TenantId() tenantId: string,
    @Body() dto: OpenQrDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comandasService.openByQr(tenantId, dto, user.id);
  }

  @Post('avulsa')
  @RequirePermission('pos.sell')
  openWalkIn(
    @TenantId() tenantId: string,
    @Body() dto: OpenWalkInDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comandasService.openWalkIn(tenantId, dto, user.id);
  }

  @Get(':id')
  @RequirePermission('pos.sell')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.comandasService.findOne(tenantId, id);
  }

  @Post(':id/items')
  @RequirePermission('pos.sell')
  addItems(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: AddComandaItemsDto,
  ) {
    return this.comandasService.addItems(tenantId, id, dto);
  }

  @Patch(':id/items/:itemId')
  @RequirePermission('pos.sell')
  updateItem(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateComandaItemDto,
  ) {
    return this.comandasService.updateItemQty(tenantId, id, itemId, dto.qtd);
  }

  @Delete(':id/items/:itemId')
  @RequirePermission('pos.sell')
  removeItem(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.comandasService.removeItem(tenantId, id, itemId);
  }

  @Post(':id/close')
  @RequirePermission('pos.sell')
  close(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: CloseComandaDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comandasService.close(tenantId, id, dto, user.id, user.role);
  }

  @Post(':id/reopen')
  @RequirePermission('pos.sell')
  reopen(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.comandasService.reopen(tenantId, id);
  }

  @Post(':id/pay')
  @RequirePermission('pos.sell')
  pay(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: PayComandaDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.comandasService.pay(tenantId, id, dto, user.id, {
      actorRole: user.role,
    });
  }

  @Post(':id/cancel')
  @RequirePermission('pos.sell', 'refund.approve')
  cancel(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.comandasService.cancel(tenantId, id);
  }
}
