import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyzerService } from './analyzer.service';
import { DraftsController } from './drafts.controller';
import { DraftsService } from './drafts.service';
import { IntakeController, IntakeTokenGuard } from './intake.controller';
import { TranscriberService } from './transcriber.service';
import { MetaCloudProvider } from './providers/meta-cloud.provider';
import { WHATSAPP_PROVIDER } from './providers/provider';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';

/**
 * Lectura del WhatsApp del taller para armar pedidos.
 * La lectura automática viene apagada: no guarda nada hasta que se cargan las credenciales en el .env y se enciende desde el panel.
 * La bandeja de sugerencias funciona igual: se puede pegar un mensaje en el panel y aprobarlo como pedido.
 */
@Module({
  controllers: [WhatsappController, DraftsController, IntakeController],
  providers: [
    {
      provide: WHATSAPP_PROVIDER,
      inject: [ConfigService],
      // Un solo formato por ahora (el de Meta). Para sumar otro proveedor: otra clase que cumpla WhatsappProvider y elegirla acá con WA_PROVIDER.
      useFactory: (config: ConfigService) => new MetaCloudProvider(config.get<string>('WA_APP_SECRET') || undefined, config.get<string>('WA_VERIFY_TOKEN') || undefined),
    },
    WhatsappService,
    AnalyzerService,
    DraftsService,
    TranscriberService,
    IntakeTokenGuard,
  ],
  exports: [WhatsappService, DraftsService],
})
export class WhatsappModule {}
