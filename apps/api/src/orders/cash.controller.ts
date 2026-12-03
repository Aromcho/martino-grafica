import { Controller, Get, Query, Res, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AdminGuard } from '../common/guards/admin.guard';
import { CashService } from './cash.service';

@ApiTags('caja')
@Controller()
export class CashController {
  constructor(private readonly cash: CashService) {}

  /** La plata que entró entre dos días (señas y cobros), día por día. Sin fechas: lo que va del mes. */
  @Get('admin/cash')
  @UseGuards(AdminGuard)
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.cash.report({ from, to });
  }

  /** Lo mismo, para descargar en Excel */
  @Get('admin/cash.xlsx')
  @UseGuards(AdminGuard)
  async xlsx(@Res({ passthrough: true }) res: Response, @Query('from') from?: string, @Query('to') to?: string) {
    const f = await this.cash.xlsx({ from, to });
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${f.name}"`,
      'Cache-Control': 'private, no-store',
    });
    return new StreamableFile(f.buffer);
  }
}
