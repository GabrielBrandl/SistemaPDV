import {
  IsBoolean,
  IsDateString,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
  ValidateIf,
} from 'class-validator';

export class LookupCpfDto {
  @IsString()
  @Matches(/^\d{11}$/, { message: 'CPF deve ter 11 dígitos' })
  cpf: string;
}

export class RegisterCustomerDto {
  @IsString()
  @MinLength(2)
  nome: string;

  @IsString()
  @Matches(/^\d{11}$/, { message: 'CPF deve ter 11 dígitos' })
  cpf: string;

  @IsString()
  @MinLength(8)
  telefone: string;

  @IsOptional()
  @IsString()
  uid_nfc?: string;

  @IsOptional()
  @IsString()
  qr_code?: string;

  @IsOptional()
  @IsUUID()
  event_id?: string;

  @IsOptional()
  @IsDateString()
  data_nascimento?: string;

  @IsOptional()
  @IsBoolean()
  lgpd_consent?: boolean;
}

export class CheckinCustomerDto {
  @ValidateIf((o: CheckinCustomerDto) => !o.uid_nfc && !o.qr_code)
  @IsString()
  @Matches(/^\d{11}$/, { message: 'CPF deve ter 11 dígitos' })
  cpf?: string;

  @IsOptional()
  @IsString()
  uid_nfc?: string;

  @IsOptional()
  @IsString()
  qr_code?: string;

  @IsOptional()
  @IsUUID()
  event_id?: string;
}

export class LookupMidiaDto {
  @IsOptional()
  @IsString()
  uid_nfc?: string;

  @IsOptional()
  @IsString()
  qr_code?: string;
}
