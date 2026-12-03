import { Global, Module } from '@nestjs/common';
import { CashController } from './cash.controller';
import { CashService } from './cash.service';
import { OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

/** Pedidos del taller: lo que se toma en el mostrador, sus cobros, la caja por día y el link de seguimiento para el cliente */
@Global()
@Module({ controllers: [OrdersController, CashController], providers: [OrdersService, CashService], exports: [OrdersService, CashService] })
export class OrdersModule {}
