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
import { PromotionsService } from './promotions.service';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  PermissionsGuard,
  RequirePermission,
} from '../common/guards/permissions.guard';
import { TenantId } from '../common/decorators/tenant-id.decorator';

@Controller('promotions')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class PromotionsController {
  constructor(private readonly promotionsService: PromotionsService) {}

  @Get()
  @RequirePermission('products.manage', 'pos.sell')
  async findAll(@TenantId() tenantId: string) {
    const rows = await this.promotionsService.findAll(tenantId);
    return rows.map((row) => this.promotionsService.serialize(row));
  }

  @Post()
  @RequirePermission('products.manage')
  create(@TenantId() tenantId: string, @Body() dto: CreatePromotionDto) {
    return this.promotionsService.create(tenantId, dto);
  }

  @Patch(':id')
  @RequirePermission('products.manage')
  update(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePromotionDto,
  ) {
    return this.promotionsService.update(tenantId, id, dto);
  }

  @Delete(':id')
  @RequirePermission('products.manage')
  remove(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.promotionsService.remove(tenantId, id);
  }
}
