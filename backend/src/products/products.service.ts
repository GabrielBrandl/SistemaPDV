import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ComandaItem, OrderItem, Product } from '../database/entities';
import { CreateProductDto } from './dto/create-product.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { CategoriesService } from './categories.service';
import { PromotionsService } from '../promotions/promotions.service';

@Injectable()
export class ProductsService {
  constructor(
    @InjectRepository(Product) private readonly productsRepo: Repository<Product>,
    @InjectRepository(ComandaItem)
    private readonly comandaItemsRepo: Repository<ComandaItem>,
    @InjectRepository(OrderItem)
    private readonly orderItemsRepo: Repository<OrderItem>,
    private readonly categories: CategoriesService,
    private readonly promotions: PromotionsService,
  ) {}

  async findByEvent(tenantId: string, eventId?: string) {
    const products = await this.productsRepo.find({
      where: eventId ? { tenantId, eventId } : { tenantId },
      order: { categoria: 'ASC', nome: 'ASC' },
    });
    const decorated = await this.promotions.decorateProducts(tenantId, products);
    const soldIds = await this.soldProductIds(
      tenantId,
      products.map((p) => p.id),
    );
    return decorated.map((product) => ({
      ...product,
      pode_excluir: !soldIds.has(product.id),
    }));
  }

  async findOne(tenantId: string, id: string) {
    const product = await this.productsRepo.findOne({ where: { id, tenantId } });
    if (!product) throw new NotFoundException('Produto não encontrado');
    return product;
  }

  async create(tenantId: string, dto: CreateProductDto) {
    if (!dto.event_id) {
      throw new BadRequestException(
        'Cadastre ou ative um evento antes de incluir produtos',
      );
    }
    await this.categories.ensureNamed(tenantId, dto.categoria);
    const product = this.productsRepo.create({
      tenantId,
      eventId: dto.event_id,
      nome: dto.nome,
      preco: dto.preco,
      categoria: dto.categoria ?? null,
      printStation: dto.print_station ?? null,
      ativo: dto.ativo ?? true,
      controlaEstoque: dto.controla_estoque ?? false,
      estoqueAtual: dto.estoque_atual ?? 0,
      estoqueMinimo: dto.estoque_minimo ?? 0,
      somenteAdultos: dto.somente_adultos ?? false,
    });
    return this.productsRepo.save(product);
  }

  async update(tenantId: string, id: string, dto: UpdateProductDto) {
    const product = await this.findOne(tenantId, id);
    if (dto.categoria !== undefined) {
      await this.categories.ensureNamed(tenantId, dto.categoria);
    }
    Object.assign(product, {
      nome: dto.nome ?? product.nome,
      preco: dto.preco ?? product.preco,
      categoria: dto.categoria ?? product.categoria,
      printStation:
        dto.print_station !== undefined
          ? dto.print_station
          : product.printStation,
      ativo: dto.ativo ?? product.ativo,
      controlaEstoque: dto.controla_estoque ?? product.controlaEstoque,
      estoqueAtual: dto.estoque_atual ?? product.estoqueAtual,
      estoqueMinimo: dto.estoque_minimo ?? product.estoqueMinimo,
      somenteAdultos: dto.somente_adultos ?? product.somenteAdultos,
    });
    return this.productsRepo.save(product);
  }

  async decrementStock(tenantId: string, productId: string, qty: number) {
    const product = await this.findOne(tenantId, productId);
    if (!product.controlaEstoque) return product;
    if (product.estoqueAtual < qty) {
      throw new BadRequestException(`Estoque insuficiente: ${product.nome}`);
    }
    product.estoqueAtual -= qty;
    return this.productsRepo.save(product);
  }

  lowStock(tenantId: string, eventId: string) {
    return this.productsRepo
      .createQueryBuilder('p')
      .where('p.tenant_id = :tenantId', { tenantId })
      .andWhere('p.event_id = :eventId', { eventId })
      .andWhere('p.controla_estoque = true')
      .andWhere('p.estoque_atual <= p.estoque_minimo')
      .getMany();
  }

  async remove(tenantId: string, id: string) {
    const product = await this.findOne(tenantId, id);
    const sold = await this.soldProductIds(tenantId, [id]);
    if (sold.has(id)) {
      throw new BadRequestException(
        'Este produto já foi vendido. Inative para tirar da venda e manter o histórico.',
      );
    }
    await this.productsRepo.remove(product);
    return { ...product, excluido: true };
  }

  private async soldProductIds(tenantId: string, productIds: string[]) {
    const sold = new Set<string>();
    if (!productIds.length) return sold;

    const comandaHits = await this.comandaItemsRepo
      .createQueryBuilder('item')
      .innerJoin('item.comanda', 'comanda')
      .select('item.produto_id', 'produtoId')
      .where('comanda.tenant_id = :tenantId', { tenantId })
      .andWhere('item.produto_id IN (:...productIds)', { productIds })
      .groupBy('item.produto_id')
      .getRawMany<{ produtoId: string }>();

    const orderHits = await this.orderItemsRepo
      .createQueryBuilder('item')
      .innerJoin('item.order', 'ord')
      .select('item.produto_id', 'produtoId')
      .where('ord.tenant_id = :tenantId', { tenantId })
      .andWhere('item.produto_id IN (:...productIds)', { productIds })
      .groupBy('item.produto_id')
      .getRawMany<{ produtoId: string }>();

    const takeId = (row: { produtoId?: string; produtoid?: string }) =>
      row.produtoId || row.produtoid;
    for (const row of comandaHits) {
      const id = takeId(row);
      if (id) sold.add(id);
    }
    for (const row of orderHits) {
      const id = takeId(row);
      if (id) sold.add(id);
    }
    return sold;
  }
}
