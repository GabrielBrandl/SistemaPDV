import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import {
  Product,
  Promotion,
  PromotionScope,
  PromotionType,
} from '../database/entities';
import { CreatePromotionDto, UpdatePromotionDto } from './dto/promotion.dto';
import {
  applyPromotionToProduct,
  describePromotion,
  lineTotalFor,
  pickPromotion,
} from './promotion-engine';

const DEFAULT_CATEGORIES = ['Bebidas', 'Cervejas', 'Doses', 'Comidas', 'Combos'];

@Injectable()
export class PromotionsService {
  constructor(
    @InjectRepository(Promotion)
    private readonly promotionsRepo: Repository<Promotion>,
    @InjectRepository(Product)
    private readonly productsRepo: Repository<Product>,
  ) {}

  findAll(tenantId: string) {
    return this.promotionsRepo.find({
      where: { tenantId },
      order: { ativo: 'DESC', prioridade: 'DESC', nome: 'ASC' },
    });
  }

  async findActive(tenantId: string, manager?: EntityManager) {
    const repo = manager?.getRepository(Promotion) ?? this.promotionsRepo;
    return repo.find({ where: { tenantId, ativo: true } });
  }

  serialize(promo: Promotion) {
    return {
      id: promo.id,
      event_id: promo.eventId,
      nome: promo.nome,
      tipo: promo.tipo,
      valor: Number(promo.valor),
      leve_qtd: promo.leveQtd,
      pague_qtd: promo.pagueQtd,
      escopo: promo.escopo,
      categoria: promo.categoria,
      produto_ids: promo.produtoIds ?? [],
      dias_semana: promo.diasSemana ?? [],
      hora_inicio: promo.horaInicio,
      hora_fim: promo.horaFim,
      data_inicio: promo.dataInicio,
      data_fim: promo.dataFim,
      prioridade: promo.prioridade,
      ativo: promo.ativo,
      descricao: describePromotion(promo),
    };
  }

  private validate(dto: {
    tipo?: PromotionType;
    valor?: number;
    leve_qtd?: number;
    pague_qtd?: number;
    escopo?: PromotionScope;
    categoria?: string | null;
    produto_ids?: string[];
  }) {
    if (dto.tipo === PromotionType.LEVE_PAGUE) {
      const leve = dto.leve_qtd ?? 2;
      const pague = dto.pague_qtd ?? 1;
      if (pague >= leve) {
        throw new BadRequestException(
          'Na promoção leve/pague, a quantidade paga deve ser menor que a levada',
        );
      }
    } else if (dto.valor == null) {
      throw new BadRequestException('Informe o valor da promoção');
    }
    if (dto.escopo === PromotionScope.CATEGORIA && !dto.categoria?.trim()) {
      throw new BadRequestException('Informe a categoria da promoção');
    }
    if (dto.escopo === PromotionScope.PRODUTOS && !dto.produto_ids?.length) {
      throw new BadRequestException('Selecione ao menos um produto');
    }
  }

  async create(tenantId: string, dto: CreatePromotionDto) {
    this.validate(dto);
    const saved = await this.promotionsRepo.save(
      this.promotionsRepo.create({
        tenantId,
        eventId: dto.event_id ?? null,
        nome: dto.nome.trim(),
        tipo: dto.tipo,
        valor: dto.valor ?? 0,
        leveQtd: dto.leve_qtd ?? 2,
        pagueQtd: dto.pague_qtd ?? 1,
        escopo: dto.escopo,
        categoria: dto.categoria?.trim() || null,
        produtoIds: dto.produto_ids ?? null,
        diasSemana: dto.dias_semana?.length ? dto.dias_semana : null,
        horaInicio: dto.hora_inicio || null,
        horaFim: dto.hora_fim || null,
        dataInicio: dto.data_inicio ? new Date(dto.data_inicio) : null,
        dataFim: dto.data_fim ? new Date(dto.data_fim) : null,
        prioridade: dto.prioridade ?? 0,
        ativo: dto.ativo ?? true,
      }),
    );
    return this.serialize(saved);
  }

  async update(tenantId: string, id: string, dto: UpdatePromotionDto) {
    const promo = await this.promotionsRepo.findOne({ where: { id, tenantId } });
    if (!promo) throw new NotFoundException('Promoção não encontrada');
    this.validate({
      tipo: dto.tipo ?? promo.tipo,
      valor: dto.valor ?? Number(promo.valor),
      leve_qtd: dto.leve_qtd ?? promo.leveQtd,
      pague_qtd: dto.pague_qtd ?? promo.pagueQtd,
      escopo: dto.escopo ?? promo.escopo,
      categoria: dto.categoria !== undefined ? dto.categoria : promo.categoria,
      produto_ids: dto.produto_ids ?? promo.produtoIds ?? [],
    });
    Object.assign(promo, {
      nome: dto.nome?.trim() ?? promo.nome,
      tipo: dto.tipo ?? promo.tipo,
      valor: dto.valor ?? promo.valor,
      leveQtd: dto.leve_qtd ?? promo.leveQtd,
      pagueQtd: dto.pague_qtd ?? promo.pagueQtd,
      escopo: dto.escopo ?? promo.escopo,
      categoria:
        dto.categoria !== undefined
          ? dto.categoria?.trim() || null
          : promo.categoria,
      produtoIds: dto.produto_ids ?? promo.produtoIds,
      diasSemana:
        dto.dias_semana !== undefined
          ? dto.dias_semana.length
            ? dto.dias_semana
            : null
          : promo.diasSemana,
      horaInicio:
        dto.hora_inicio !== undefined ? dto.hora_inicio || null : promo.horaInicio,
      horaFim: dto.hora_fim !== undefined ? dto.hora_fim || null : promo.horaFim,
      dataInicio:
        dto.data_inicio !== undefined
          ? dto.data_inicio
            ? new Date(dto.data_inicio)
            : null
          : promo.dataInicio,
      dataFim:
        dto.data_fim !== undefined
          ? dto.data_fim
            ? new Date(dto.data_fim)
            : null
          : promo.dataFim,
      eventId: dto.event_id !== undefined ? dto.event_id : promo.eventId,
      prioridade: dto.prioridade ?? promo.prioridade,
      ativo: dto.ativo ?? promo.ativo,
    });
    return this.serialize(await this.promotionsRepo.save(promo));
  }

  async remove(tenantId: string, id: string) {
    const promo = await this.promotionsRepo.findOne({ where: { id, tenantId } });
    if (!promo) throw new NotFoundException('Promoção não encontrada');
    promo.ativo = false;
    return this.serialize(await this.promotionsRepo.save(promo));
  }

  async decorateProducts(tenantId: string, products: Product[]) {
    const promotions = await this.findActive(tenantId);
    return products.map((product) => {
      const applied = applyPromotionToProduct(
        {
          id: product.id,
          nome: product.nome,
          preco: product.preco,
          categoria: product.categoria,
          eventId: product.eventId,
        },
        promotions,
      );
      return {
        ...product,
        preco: applied.preco,
        preco_original: applied.preco_original,
        promocao: applied.promocao,
      };
    });
  }

  /** Dentro de uma transação, passe o `manager` para não abrir outra conexão. */
  async quoteLine(
    tenantId: string,
    product: Product,
    qty: number,
    manager?: EntityManager,
  ) {
    const promotions = await this.findActive(tenantId, manager);
    const promo = pickPromotion(
      promotions,
      {
        id: product.id,
        nome: product.nome,
        preco: product.preco,
        categoria: product.categoria,
        eventId: product.eventId,
      },
    );
    const original = Number(product.preco);
    return {
      precoUnit: original,
      total: lineTotalFor(original, qty, promo),
      promocao: promo,
    };
  }
}

export { DEFAULT_CATEGORIES };
