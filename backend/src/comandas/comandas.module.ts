import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Comanda,
  ComandaItem,
  ComandaPayment,
  Product,
} from '../database/entities';
import { ComandasService } from './comandas.service';
import { ComandasController } from './comandas.controller';
import { CardsModule } from '../cards/cards.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { PromotionsModule } from '../promotions/promotions.module';
import { EventsModule } from '../events/events.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Comanda,
      ComandaItem,
      ComandaPayment,
      Product,
    ]),
    forwardRef(() => CardsModule),
    IntegrationsModule,
    PromotionsModule,
    EventsModule,
  ],
  providers: [ComandasService],
  controllers: [ComandasController],
  exports: [ComandasService],
})
export class ComandasModule {}
