import { BadRequestException, Body, CanActivate, Controller, HttpCode, Injectable, NotFoundException, Post, ServiceUnavailableException, UnauthorizedException, UnprocessableEntityException, UploadedFile, UseGuards, UseInterceptors, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { memoryStorage } from 'multer';
import { createHash, timingSafeEqual } from 'node:crypto';
import { DraftsService } from './drafts.service';
import { IntakeMessageDto } from './dto/whatsapp.dto';
import { TranscriberService } from './transcriber.service';

const digest = (s: string) => createHash('sha256').update(s).digest();
const MAX_AUDIO_MB = 25;

/**
 * Clave INTAKE_TOKEN. Corre antes de leer el archivo: sin la clave correcta no se recibe ni un byte del audio.
 * Sin la variable en el .env la ruta no existe.
 */
@Injectable()
export class IntakeTokenGuard implements CanActivate {
  private readonly token?: string;

  constructor(config: ConfigService) {
    const token = config.get<string>('INTAKE_TOKEN')?.trim();
    // Una clave corta se adivina: se exige un mínimo
    this.token = token && token.length >= 24 ? token : undefined;
  }

  canActivate(ctx: ExecutionContext) {
    if (!this.token) throw new NotFoundException();
    const auth = ctx.switchToHttp().getRequest<Request>().headers.authorization ?? '';
    const given = /^Bearer\s+(.+)$/i.exec(auth)?.[1]?.trim() ?? '';
    if (!timingSafeEqual(digest(given), digest(this.token))) throw new UnauthorizedException('Clave inválida');
    return true;
  }
}

/**
 * Entrada para otros sistemas (un flujo de n8n, el lector de chats): mandan un mensaje en texto, o el audio
 * (campo `audio`, multipart) y acá se pasa a texto con el Whisper del servidor. Con eso se arma la sugerencia.
 */
@ApiTags('whatsapp')
@Controller('intake')
export class IntakeController {
  constructor(
    private readonly drafts: DraftsService,
    private readonly transcriber: TranscriberService,
  ) {}

  @Post('whatsapp')
  @HttpCode(200)
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @UseGuards(IntakeTokenGuard)
  @UseInterceptors(FileInterceptor('audio', { storage: memoryStorage(), limits: { fileSize: MAX_AUDIO_MB * 1024 * 1024, files: 1 } }))
  async message(@Body() dto: IntakeMessageDto, @UploadedFile() file?: Express.Multer.File) {
    const written = dto.text?.trim() ?? '';
    if (!file && written.length < 2) throw new BadRequestException('Mandá el texto del mensaje o el audio');
    if (file && !this.transcriber.configured) throw new ServiceUnavailableException('No hay un transcriptor de audios configurado en el servidor');

    // Antes de gastar procesador en el audio: contacto excluido o mensaje repetido
    const skip = await this.drafts.skipReason(dto);
    if (skip) return skip;

    let text = written;
    if (file) {
      const t = await this.transcriber.transcribe(file.buffer, file.mimetype, file.originalname);
      if (!t.ok && t.reason === 'ilegible') throw new UnprocessableEntityException('No se pudo leer el audio');
      if (!t.ok) throw new ServiceUnavailableException('El transcriptor de audios no respondió. Probá de nuevo en un rato');
      if (t.text.length < 2) throw new UnprocessableEntityException('El audio no tiene voz');
      text = written ? `${written}\n${t.text}` : t.text;
    }
    return this.drafts.fromIntake({ ...dto, text: text.slice(0, 6000), audio: !!file || dto.audio });
  }
}
