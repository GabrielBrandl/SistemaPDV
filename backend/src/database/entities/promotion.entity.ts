import {
  Column,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Tenant } from './tenant.entity';

export enum PromotionType {
  PERCENTUAL = 'percentual',
  VALOR = 'valor',
  PRECO_FIXO = 'preco_fixo',
  LEVE_PAGUE = 'leve_pague',
}

export enum PromotionScope {
  TODOS = 'todos',
  CATEGORIA = 'categoria',
  PRODUTOS = 'produtos',
}

@Entity('promotions')
export class Promotion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'tenant_id' })
  tenantId: string;

  @ManyToOne(() => Tenant)
  @JoinColumn({ name: 'tenant_id' })
  tenant: Tenant;

  @Column({ name: 'event_id', type: 'varchar', nullable: true })
  eventId: string | null;

  @Column()
  nome: string;

  @Column({ type: 'varchar', default: PromotionType.PERCENTUAL })
  tipo: PromotionType;

  /** Percentual, valor de desconto ou preço fixo, conforme o tipo */
  @Column({ type: 'decimal', precision: 12, scale: 2, default: 0 })
  valor: number;

  @Column({ name: 'leve_qtd', type: 'int', default: 2 })
  leveQtd: number;

  @Column({ name: 'pague_qtd', type: 'int', default: 1 })
  pagueQtd: number;

  @Column({ type: 'varchar', default: PromotionScope.CATEGORIA })
  escopo: PromotionScope;

  @Column({ type: 'varchar', nullable: true })
  categoria: string | null;

  @Column({ name: 'produto_ids', type: 'simple-json', nullable: true })
  produtoIds: string[] | null;

  /** 0=domingo … 6=sábado. Vazio/null = todos os dias */
  @Column({ name: 'dias_semana', type: 'simple-json', nullable: true })
  diasSemana: number[] | null;

  @Column({ name: 'hora_inicio', type: 'varchar', length: 5, nullable: true })
  horaInicio: string | null;

  @Column({ name: 'hora_fim', type: 'varchar', length: 5, nullable: true })
  horaFim: string | null;

  @Column({ name: 'data_inicio', type: 'timestamptz', nullable: true })
  dataInicio: Date | null;

  @Column({ name: 'data_fim', type: 'timestamptz', nullable: true })
  dataFim: Date | null;

  @Column({ type: 'int', default: 0 })
  prioridade: number;

  @Column({ default: true })
  ativo: boolean;
}
