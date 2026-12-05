import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { CreateOrderDto } from '../../orders/dto/order.dto';

const PHONE = /^[\d\s()+-]{8,24}$/;

export class WhatsappSettingsDto {
  @IsOptional() @IsBoolean() enabled?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsString({ each: true })
  @Matches(PHONE, { each: true, message: 'Revisá los números: sólo dígitos, con código de país y de área' })
  excludedNumbers?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Matches(PHONE, { each: true, message: 'Revisá los números: sólo dígitos, con código de país y de área' })
  staffNumbers?: string[];

  @IsOptional() @IsInt() @Min(1) @Max(180) retentionDays?: number;
  @IsOptional() @IsString() @MinLength(3, { message: 'La frase tiene que tener al menos 3 letras' }) @MaxLength(60) confirmPhrase?: string;
  @IsOptional() @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, { message: 'Hora inválida' }) digestTime?: string;
  @IsOptional() @IsBoolean() autoApply?: boolean;
}

/** Un mensaje (o un pedazo de charla) pegado en el panel para armar la sugerencia */
export class DraftFromTextDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(5, { message: 'Pegá el mensaje del cliente' })
  @MaxLength(6000, { message: 'El texto es muy largo: pegá sólo la parte del pedido' })
  text: string;
}

/** Al aprobar se puede mandar el pedido ya corregido; lo que no venga se toma de la sugerencia */
export class ApproveDraftDto extends PartialType(CreateOrderDto) {}

export class DiscardDraftDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() || null : value))
  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string | null;
}

/** Un mensaje que manda otro sistema (un flujo de n8n, el lector de chats) para que se arme la sugerencia */
/** Un campo vacío (n8n y los formularios mandan "") cuenta como que no vino */
const optionalText = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() || undefined : value);
/** En un envío multipart los sí/no llegan como texto */
const bool = ({ value }: { value: unknown }) => (value === 'true' || value === '1' ? true : value === 'false' || value === '0' || value === '' ? false : value);

export class IntakeMessageDto {
  /** El mensaje escrito. Si viene un audio (campo `audio`), puede faltar: se usa lo que dice el audio. */
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsOptional()
  @IsString()
  @MaxLength(6000)
  text?: string;

  /** Teléfono del cliente, como venga */
  @Transform(optionalText) @IsOptional() @IsString() @MaxLength(40) phone?: string;
  /** Nombre del contacto en WhatsApp */
  @Transform(optionalText) @IsOptional() @IsString() @MaxLength(80) contactName?: string;
  /** El texto salió de un audio que ya pasó a texto otro sistema (se avisa en el panel: puede tener errores) */
  @Transform(bool) @IsOptional() @IsBoolean() audio?: boolean;
  /** Id del mensaje en origen: si llega repetido no se vuelve a cargar */
  @Transform(optionalText) @IsOptional() @IsString() @MaxLength(160) externalId?: string;
  /** true: cargar la sugerencia aunque la IA no vea un pedido (o no haya IA). Sin esto, sólo entra lo que parece un pedido. */
  @Transform(bool) @IsOptional() @IsBoolean() always?: boolean;
}
