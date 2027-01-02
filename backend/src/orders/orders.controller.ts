import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { AddItemsDto } from './dto/add-items.dto';
import { CheckoutDto } from './dto/checkout.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  PermissionsGuard,
  RequirePermission,
} from '../common/guards/permissions.guard';
import { TenantId } from '../common/decorators/tenant-id.decorator';

@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @RequirePermission('pos.sell')
  create(@TenantId() tenantId: string, @Body() dto: CreateOrderDto) {
    return this.ordersService.create(tenantId, dto);
  }

  @Get(':id')
  @RequirePermission('pos.sell')
  findOne(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.ordersService.findOne(tenantId, id);
  }

  @Post(':id/items')
  @RequirePermission('pos.sell')
  addItems(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: AddItemsDto,
  ) {
    return this.ordersService.addItems(tenantId, id, dto);
  }

  @Post(':id/checkout')
  @RequirePermission('pos.sell')
  checkout(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: CheckoutDto,
  ) {
    return this.ordersService.checkout(tenantId, id, dto);
  }
}
