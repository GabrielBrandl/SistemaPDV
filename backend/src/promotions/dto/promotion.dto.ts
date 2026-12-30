import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
import {
  PromotionScope,
  PromotionType,
} from '../../database/entities/promotion.entity';

export class CreatePromotionDto {
  @IsString()
  nome: string;

  @IsEnum(PromotionType)
  tipo: PromotionType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  valor?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  leve_qtd?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  pague_qtd?: number;

  @IsEnum(PromotionScope)
  escopo: PromotionScope;

  @IsOptional()
  @IsString()
  categoria?: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  produto_ids?: string[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  dias_semana?: number[];

  @IsOptional()
  @IsString()
  hora_inicio?: string;

  @IsOptional()
  @IsString()
  hora_fim?: string;

  @IsOptional()
  @IsString()
  data_inicio?: string;

  @IsOptional()
  @IsString()
  data_fim?: string;

  @IsOptional()
  @IsUUID()
  event_id?: string;

  @IsOptional()
  @IsInt()
  prioridade?: number;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}

export class UpdatePromotionDto {
  @IsOptional()
  @IsString()
  nome?: string;

  @IsOptional()
  @IsEnum(PromotionType)
  tipo?: PromotionType;

  @IsOptional()
  @IsNumber()
  @Min(0)
  valor?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  leve_qtd?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  pague_qtd?: number;

  @IsOptional()
  @IsEnum(PromotionScope)
  escopo?: PromotionScope;

  @IsOptional()
  @IsString()
  categoria?: string | null;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  produto_ids?: string[];

  @IsOptional()
  @IsArray()
  @IsInt({ each: true })
  dias_semana?: number[];

  @IsOptional()
  @IsString()
  hora_inicio?: string | null;

  @IsOptional()
  @IsString()
  hora_fim?: string | null;

  @IsOptional()
  @IsString()
  data_inicio?: string | null;

  @IsOptional()
  @IsString()
  data_fim?: string | null;

  @IsOptional()
  @IsUUID()
  event_id?: string | null;

  @IsOptional()
  @IsInt()
  prioridade?: number;

  @IsOptional()
  @IsBoolean()
  ativo?: boolean;
}
