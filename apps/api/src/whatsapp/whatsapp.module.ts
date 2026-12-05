import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AnalyzerService } from './analyzer.service';
import { AutoChangesController } from './auto-changes.controller';
import { AutoChangesService } from './auto-changes.service';
import { DraftsController } from './drafts.controller';
import { DraftsService } from './drafts.service';
import { IntakeController, IntakeTokenGuard } from './intake.controller';
import { ChatReaderService } from './chat-reader.service';
import { TranscriberService } from './transcriber.service';
import { MetaCloudProvider } from './providers/meta-cloud.provider';
import { WHATSAPP_PROVIDER } from './providers/provider';
import { YCloudProvider } from './providers/ycloud.provider';
import { WhatsappController } from './whatsapp.controller';
import { WhatsappService } from './whatsapp.service';

/**
 * Lectura del WhatsApp del taller para armar pedidos.
 * La lectura automática viene apagada: no guarda nada hasta que se cargan las credenciales en el .env y se enciende desde el panel.
 * La bandeja de sugerencias funciona igual: se puede pegar un mensaje en el panel y aprobarlo como pedido.
 */
@Module({
  controllers: [WhatsappController, DraftsController, IntakeController, AutoChangesController],
  providers: [
    {
      provide: WHATSAPP_PROVIDER,
      inject: [ConfigService],
      // WA_PROVIDER elige el formato de los avisos: "ycloud" (proveedor con plan gratis) o "meta" (Cloud API directa, por defecto)
      useFactory: (config: ConfigService) =>
        config.get<string>('WA_PROVIDER') === 'ycloud'
          ? new YCloudProvider(config.get<string>('YCLOUD_WEBHOOK_SECRET') || undefined, config.get<string>('YCLOUD_API_KEY') || undefined)
          : new MetaCloudProvider(config.get<string>('WA_APP_SECRET') || undefined, config.get<string>('WA_VERIFY_TOKEN') || undefined),
    },
    WhatsappService,
    AnalyzerService,
    DraftsService,
    TranscriberService,
    ChatReaderService,
    AutoChangesService,
    IntakeTokenGuard,
  ],
  exports: [WhatsappService, DraftsService],
})
export class WhatsappModule {}
