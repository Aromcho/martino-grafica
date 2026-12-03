import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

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
}
