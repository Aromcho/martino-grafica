import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Post, Put, Query, Req, UnauthorizedException, UseGuards, type RawBodyRequest } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { AdminGuard } from '../common/guards/admin.guard';
import { AnalyzerService } from './analyzer.service';
import { TranscriberService } from './transcriber.service';
import { WhatsappSettingsDto } from './dto/whatsapp.dto';
import { WhatsappService } from './whatsapp.service';

@ApiTags('whatsapp')
@Controller()
export class WhatsappController {
  constructor(
    private readonly whatsapp: WhatsappService,
    private readonly analyzer: AnalyzerService,
    private readonly transcriber: TranscriberService,
  ) {}

  /** Alta del webhook: el proveedor manda un desafío y hay que devolvérselo tal cual */
  @Get('webhooks/whatsapp')
  challenge(@Query() query: Record<string, unknown>) {
    const answer = this.whatsapp.provider.verifyChallenge(query);
    if (answer === null) throw new ForbiddenException('Verificación inválida');
    return answer;
  }

  /**
   * Avisos de mensajes. Sin credenciales cargadas la ruta no existe; con credenciales, sólo entra lo que viene firmado.
   * Si algo falla al guardar se responde con error para que el proveedor reintente (no se duplica nada).
   */
  @Post('webhooks/whatsapp')
  @HttpCode(200)
  @SkipThrottle()
  async webhook(@Req() req: RawBodyRequest<Request>) {
    const provider = this.whatsapp.provider;
    if (!provider.configured) throw new NotFoundException();
    if (!req.rawBody || !provider.verifySignature(req.rawBody, req.headers)) throw new UnauthorizedException('Firma inválida');
    await this.whatsapp.ingest(provider.parse(req.body));
    return { ok: true };
  }

  // ------------------------------------------------ admin
  @Get('admin/whatsapp/status')
  @UseGuards(AdminGuard)
  async status() {
    // ai: hay una clave de IA cargada en el servidor (sin ella, las sugerencias se completan a mano)
    // audio: qué pasa los audios a texto (vacío = no se reciben audios)
    return { ...(await this.whatsapp.status()), ai: this.analyzer.configured, audio: this.transcriber.engines };
  }

  @Put('admin/whatsapp/settings')
  @UseGuards(AdminGuard)
  @Roles('ADMIN')
  save(@Body() dto: WhatsappSettingsDto) {
    return this.whatsapp.saveSettings(dto);
  }
}
