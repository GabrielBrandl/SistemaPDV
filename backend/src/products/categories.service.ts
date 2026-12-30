import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Product, ProductCategory } from '../database/entities';
import { DEFAULT_CATEGORIES } from '../promotions/promotions.service';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(ProductCategory)
    private readonly categoriesRepo: Repository<ProductCategory>,
    @InjectRepository(Product)
    private readonly productsRepo: Repository<Product>,
  ) {}

  async ensureDefaults(tenantId: string) {
    const count = await this.categoriesRepo.count({ where: { tenantId } });
    if (count > 0) return;
    await this.categoriesRepo.save(
      DEFAULT_CATEGORIES.map((nome, ordem) =>
        this.categoriesRepo.create({ tenantId, nome, ordem, ativo: true }),
      ),
    );
  }

  async findAll(tenantId: string) {
    await this.ensureDefaults(tenantId);
    const stored = await this.categoriesRepo.find({
      where: { tenantId },
      order: { ordem: 'ASC', nome: 'ASC' },
    });
    const products = await this.productsRepo.find({ where: { tenantId } });
    const known = new Set(stored.map((c) => c.nome.toLowerCase()));
    const extras = [
      ...new Set(
        products
          .map((p) => p.categoria?.trim())
          .filter((name): name is string => !!name && !known.has(name.toLowerCase())),
      ),
    ];
    if (extras.length) {
      await this.categoriesRepo.save(
        extras.map((nome, i) =>
          this.categoriesRepo.create({
            tenantId,
            nome,
            ordem: stored.length + i,
            ativo: true,
          }),
        ),
      );
      return this.categoriesRepo.find({
        where: { tenantId },
        order: { ordem: 'ASC', nome: 'ASC' },
      });
    }
    return stored;
  }

  async ensureNamed(tenantId: string, nome?: string | null) {
    const clean = nome?.trim();
    if (!clean) return null;
    const existing = await this.categoriesRepo
      .createQueryBuilder('c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('LOWER(c.nome) = :nome', { nome: clean.toLowerCase() })
      .getOne();
    if (existing) return existing;
    const count = await this.categoriesRepo.count({ where: { tenantId } });
    return this.categoriesRepo.save(
      this.categoriesRepo.create({
        tenantId,
        nome: clean,
        ordem: count,
        ativo: true,
      }),
    );
  }

  async create(tenantId: string, dto: CreateCategoryDto) {
    await this.ensureDefaults(tenantId);
    const nome = dto.nome.trim();
    const exists = await this.categoriesRepo
      .createQueryBuilder('c')
      .where('c.tenant_id = :tenantId', { tenantId })
      .andWhere('LOWER(c.nome) = :nome', { nome: nome.toLowerCase() })
      .getOne();
    if (exists) throw new ConflictException('Categoria já cadastrada');
    return this.categoriesRepo.save(
      this.categoriesRepo.create({
        tenantId,
        nome,
        ordem: dto.ordem ?? 0,
        ativo: true,
      }),
    );
  }

  async update(tenantId: string, id: string, dto: UpdateCategoryDto) {
    const category = await this.categoriesRepo.findOne({
      where: { id, tenantId },
    });
    if (!category) throw new NotFoundException('Categoria não encontrada');
    const previous = category.nome;
    if (dto.nome !== undefined) category.nome = dto.nome.trim();
    if (dto.ordem !== undefined) category.ordem = dto.ordem;
    if (dto.ativo !== undefined) category.ativo = dto.ativo;
    const saved = await this.categoriesRepo.save(category);
    if (dto.nome && dto.nome.trim() !== previous) {
      await this.productsRepo
        .createQueryBuilder()
        .update(Product)
        .set({ categoria: saved.nome })
        .where('tenant_id = :tenantId', { tenantId })
        .andWhere('categoria = :previous', { previous })
        .execute();
    }
    return saved;
  }

  async remove(tenantId: string, id: string) {
    const category = await this.categoriesRepo.findOne({
      where: { id, tenantId },
    });
    if (!category) throw new NotFoundException('Categoria não encontrada');
    category.ativo = false;
    return this.categoriesRepo.save(category);
  }
}
