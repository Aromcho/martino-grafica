import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Track } from '../common/decorators/track.decorator';
import { AdminGuard } from '../common/guards/admin.guard';
import { AutoChangesService } from './auto-changes.service';

/** Lo que la lectura de WhatsApp hizo sola en los pedidos, para verlo y deshacerlo */
@ApiTags('whatsapp')
@Controller('admin/whatsapp/changes')
@UseGuards(AdminGuard)
export class AutoChangesController {
  constructor(private readonly changes: AutoChangesService) {}

  @Get()
  list() {
    return this.changes.list();
  }

  @Post(':id/undo')
  @HttpCode(200)
  @Track('pedido', [], 'deshizo un cambio de WhatsApp en')
  undo(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.changes.undo(id, user.id);
  }
}
