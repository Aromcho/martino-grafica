import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Track } from '../common/decorators/track.decorator';
import { AdminGuard } from '../common/guards/admin.guard';
import { DraftsService } from './drafts.service';
import { ApproveDraftDto, DiscardDraftDto, DraftFromTextDto } from './dto/whatsapp.dto';

/** Bandeja de sugerencias de pedido (lo que sale de los chats de WhatsApp) */
@ApiTags('whatsapp')
@Controller('admin/whatsapp/drafts')
@UseGuards(AdminGuard)
export class DraftsController {
  constructor(private readonly drafts: DraftsService) {}

  @Get()
  list() {
    return this.drafts.list();
  }

  /** Pegar un mensaje del cliente para que se arme la sugerencia */
  @Post()
  fromText(@Body() dto: DraftFromTextDto, @CurrentUser() user: AuthUser) {
    return this.drafts.fromText(dto.text, user.id);
  }

  /** Aprobar: pasa a ser un pedido del tablero. Devuelve el pedido creado. */
  @Post(':id/approve')
  @Track('pedido', [], 'tomó de WhatsApp')
  approve(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ApproveDraftDto, @CurrentUser() user: AuthUser) {
    return this.drafts.approve(id, dto, user.id);
  }

  @Post(':id/discard')
  @HttpCode(200)
  discard(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DiscardDraftDto, @CurrentUser() user: AuthUser) {
    return this.drafts.discard(id, dto.reason, user.id);
  }

  @Post(':id/restore')
  @HttpCode(200)
  restore(@Param('id', ParseUUIDPipe) id: string) {
    return this.drafts.restore(id);
  }
}
