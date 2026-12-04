import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser } from '../common/decorators/current-user.decorator';
import { Track } from '../common/decorators/track.decorator';
import { AdminGuard } from '../common/guards/admin.guard';
import { CreateSupplierDto, SupplierEntryDto, UpdateSupplierDto } from './dto/supplier.dto';
import { SuppliersService } from './suppliers.service';

/** Proveedores del taller y su cuenta: compras, pagos y lo que se les debe */
@ApiTags('proveedores')
@Controller('admin/suppliers')
@UseGuards(AdminGuard)
export class SuppliersController {
  constructor(private readonly suppliers: SuppliersService) {}

  @Get()
  list() {
    return this.suppliers.list();
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.detail(id);
  }

  @Post()
  @Track('proveedor', [])
  create(@Body() dto: CreateSupplierDto) {
    return this.suppliers.create(dto);
  }

  @Patch(':id')
  @Track('proveedor', [])
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto) {
    return this.suppliers.update(id, dto);
  }

  @Delete(':id')
  @Track('proveedor', [])
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.suppliers.remove(id);
  }

  /** Anotar una compra o un pago */
  @Post(':id/entries')
  @Track('proveedor', [], 'anotó')
  addEntry(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SupplierEntryDto, @CurrentUser() user: AuthUser) {
    return this.suppliers.addEntry(id, dto, user.id);
  }

  @Delete(':id/entries/:entryId')
  @Track('proveedor', [], 'borró')
  removeEntry(@Param('id', ParseUUIDPipe) id: string, @Param('entryId', ParseUUIDPipe) entryId: string) {
    return this.suppliers.removeEntry(id, entryId);
  }
}
