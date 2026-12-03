import { Body, Controller, Headers, HttpCode, NotFoundException, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DraftsService } from './drafts.service';
import { IntakeMessageDto } from './dto/whatsapp.dto';

const digest = (s: string) => createHash('sha256').update(s).digest();

/**
 * Entrada para otros sistemas (un flujo de n8n, el lector de chats): mandan un mensaje ya en texto
 * y acá se arma la sugerencia. Pide la clave INTAKE_TOKEN; sin esa variable en el .env la ruta no existe.
 */
@ApiTags('whatsapp')
@Controller('intake')
export class IntakeController {
  private readonly token?: string;

  constructor(
    config: ConfigService,
    private readonly drafts: DraftsService,
  ) {
    const token = config.get<string>('INTAKE_TOKEN')?.trim();
    // Una clave corta se adivina: se exige un mínimo
    this.token = token && token.length >= 24 ? token : undefined;
  }

  @Post('whatsapp')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  message(@Headers('authorization') auth: string | undefined, @Body() dto: IntakeMessageDto) {
    if (!this.token) throw new NotFoundException();
    const given = /^Bearer\s+(.+)$/i.exec(auth ?? '')?.[1]?.trim() ?? '';
    if (!timingSafeEqual(digest(given), digest(this.token))) throw new UnauthorizedException('Clave inválida');
    return this.drafts.fromIntake(dto);
  }
}
