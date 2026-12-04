import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { supplierEntryKindEnum, type SupplierEntryKind } from '../../db/schema';
import { PAYMENT_METHODS, type PaymentMethod } from '../../orders/dto/order.dto';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Texto opcional: vacío = null (así se puede borrar un dato desde el panel) */
const textOrNull = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || null : value);

const PHONE = /^[\d\s()+-]{6,24}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MAX_MONEY = 2_000_000_000;

export class CreateSupplierDto {
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Anotá el nombre del proveedor' })
  @MaxLength(80)
  name: string;

  @Transform(textOrNull) @IsOptional() @Matches(PHONE, { message: 'Revisá el teléfono: sólo números, con código de área' }) phone?: string | null;
  @Transform(textOrNull) @IsOptional() @IsString() @MaxLength(500) notes?: string | null;
}

export class UpdateSupplierDto {
  @Transform(trim) @IsOptional() @IsString() @MinLength(2, { message: 'Anotá el nombre del proveedor' }) @MaxLength(80) name?: string;
  @Transform(textOrNull) @IsOptional() @Matches(PHONE, { message: 'Revisá el teléfono: sólo números, con código de área' }) phone?: string | null;
  @Transform(textOrNull) @IsOptional() @IsString() @MaxLength(500) notes?: string | null;
  @IsOptional() @IsBoolean() archived?: boolean;
}

/** Una compra (lo que se le debe) o un pago (lo que se le saldó) */
export class SupplierEntryDto {
  @IsIn(supplierEntryKindEnum.enumValues, { message: 'Elegí si es una compra o un pago' }) kind: SupplierEntryKind;
  @Matches(DAY, { message: 'Fecha inválida' }) day: string;
  @IsInt({ message: 'Importe inválido' }) @Min(1, { message: 'El importe tiene que ser mayor a cero' }) @Max(MAX_MONEY) amount: number;
  /** Compra: qué se compró (obligatorio). Pago: nota opcional. */
  @Transform(textOrNull) @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  /** Sólo pagos */
  @IsOptional() @IsIn(PAYMENT_METHODS) method?: PaymentMethod;
}
