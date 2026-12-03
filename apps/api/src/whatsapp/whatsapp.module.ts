import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MetaCloudProvider } from './providers/meta-cloud.provider';
import { WHATSAPP_PROVIDER } from './providers/provider';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';

/**
 * Lectura del WhatsApp del taller para armar pedidos.
 * Viene apagado: no guarda nada hasta que se cargan las credenciales en el .env y se enciende desde el panel.
 */
@Module({
  controllers: [WhatsappController],
  providers: [
    {
      provide: WHATSAPP_PROVIDER,
      inject: [ConfigService],
      // Un solo formato por ahora (el de Meta). Para sumar otro proveedor: otra clase que cumpla WhatsappProvider y elegirla acá con WA_PROVIDER.
      useFactory: (config: ConfigService) => new MetaCloudProvider(config.get<string>('WA_APP_SECRET') || undefined, config.get<string>('WA_VERIFY_TOKEN') || undefined),
    },
    WhatsappService,
  ],
  exports: [WhatsappService],
})
export class WhatsappModule {}
