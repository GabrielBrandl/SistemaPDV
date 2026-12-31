import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import {
  Card,
  CardStatus,
  Event,
  EventStatus,
  PdvTerminal,
  Product,
  ProductCategory,
  Tenant,
  TenantPlan,
  TenantStatus,
  User,
  UserRole,
} from './entities';

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    @InjectRepository(Tenant) private readonly tenantsRepo: Repository<Tenant>,
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(Event) private readonly eventsRepo: Repository<Event>,
    @InjectRepository(Product) private readonly productsRepo: Repository<Product>,
    @InjectRepository(ProductCategory)
    private readonly categoriesRepo: Repository<ProductCategory>,
    @InjectRepository(Card) private readonly cardsRepo: Repository<Card>,
    @InjectRepository(PdvTerminal)
    private readonly terminalsRepo: Repository<PdvTerminal>,
  ) {}

  async onModuleInit() {
    const production = (process.env.NODE_ENV || '').toLowerCase() === 'production';
    if (production) {
      this.logger.log('Seed de contas demo desativado em produção');
      await this.ensureCatalogForTenants();
      return;
    }

    const userCount = await this.usersRepo.count();
    if (userCount === 0) {
      await this.fullSeed();
    }
    await this.ensureExitUser();
    await this.ensureSuperAdmin();
    await this.ensureHomologCard();
    await this.ensureCatalogForTenants();
  }

  /** Empresas antigas sem evento/categoria passam a conseguir cadastrar o cardápio. */
  private async ensureCatalogForTenants() {
    const tenants = await this.tenantsRepo.find();
    const defaults = ['Bebidas', 'Cervejas', 'Doses', 'Comidas', 'Combos'];
    for (const tenant of tenants) {
      const events = await this.eventsRepo.count({ where: { tenantId: tenant.id } });
      if (events === 0) {
        const now = new Date();
        const end = new Date(now);
        end.setFullYear(end.getFullYear() + 1);
        await this.eventsRepo.save(
          this.eventsRepo.create({
            tenantId: tenant.id,
            nome: 'Operação da casa',
            dataInicio: now,
            dataFim: end,
            status: EventStatus.ACTIVE,
            exigeCaixaAberto: false,
          }),
        );
        this.logger.log(`Evento padrão criado para ${tenant.slug}`);
      }
      const catCount = await this.categoriesRepo.count({
        where: { tenantId: tenant.id },
      });
      if (catCount === 0) {
        await this.categoriesRepo.save(
          defaults.map((nome, ordem) =>
            this.categoriesRepo.create({
              tenantId: tenant.id,
              nome,
              ordem,
              ativo: true,
            }),
          ),
        );
      }
    }
  }

  /** Pulseira de certificação (Cielo/N950) — UID digitável sem NFC físico. */
  private async ensureHomologCard() {
    const tenant = await this.tenantsRepo.findOne({ where: { slug: 'bar-demo' } });
    if (!tenant) return;
    const event = await this.eventsRepo.findOne({
      where: { tenantId: tenant.id, status: EventStatus.ACTIVE },
      order: { dataInicio: 'DESC' },
    });
    if (!event) return;

    for (const uid of ['HOMOLOG01', '04A3B2112233']) {
      const exists = await this.cardsRepo.findOne({
        where: { tenantId: tenant.id, uidNfc: uid },
      });
      if (exists) {
        if (exists.status !== CardStatus.ACTIVE) {
          exists.status = CardStatus.ACTIVE;
          await this.cardsRepo.save(exists);
        }
        continue;
      }
      await this.cardsRepo.save(
        this.cardsRepo.create({
          tenantId: tenant.id,
          uidNfc: uid,
          eventId: event.id,
          clienteNome: uid === 'HOMOLOG01' ? 'Pulseira Homologacao' : 'Cliente Demo',
          saldo: 200,
          status: CardStatus.ACTIVE,
        }),
      );
      this.logger.log(`Pulseira homolog criada: ${uid}`);
    }
  }

  private async ensureSuperAdmin() {
    const exists = await this.usersRepo.findOne({
      where: { email: 'super@pdv.local' },
    });
    if (exists) return;
    const password = await bcrypt.hash('super123', 10);
    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'super@pdv.local',
        password,
        name: 'Super Admin SaaS',
        role: UserRole.SUPER_ADMIN,
        tenantId: null,
        ativo: true,
      }),
    );
    this.logger.log('Super admin de desenvolvimento criado');
  }

  private async ensureExitUser() {
    const exists = await this.usersRepo.findOne({
      where: { email: 'saida@pdv.local' },
    });
    if (exists) return;

    const tenant = await this.tenantsRepo.findOne({ where: { slug: 'bar-demo' } });
    if (!tenant) return;

    const password = await bcrypt.hash('saida123', 10);
    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'saida@pdv.local',
        password,
        name: 'Controle de Saída',
        role: UserRole.EXIT,
        tenantId: tenant.id,
      }),
    );
    this.logger.log('Usuário de saída de desenvolvimento criado');
  }

  private async fullSeed() {
    this.logger.log('Populando banco SaaS multi-tenant...');

    const trialAte = new Date();
    trialAte.setDate(trialAte.getDate() + 30);

    const tenant = await this.tenantsRepo.save(
      this.tenantsRepo.create({
        nome: 'Bar Demo',
        slug: 'bar-demo',
        razaoSocial: 'Bar Demo LTDA',
        cnpj: '12345678000199',
        plano: TenantPlan.PRO,
        status: TenantStatus.ACTIVE,
        focusNfeAmbiente: 'homologacao',
        empresaUfCodigo: '13',
        nfceSerie: 1,
        maxTerminais: 10,
        maxEventos: 20,
        maxUsuarios: 50,
        emailContato: 'admin@pdv.local',
        telefone: '11999990000',
        cidade: 'São Paulo',
        uf: 'SP',
        valorMensal: 797,
        cicloCobranca: 'monthly',
        trialAte,
      }),
    );

    const superPassword = await bcrypt.hash('super123', 10);
    const adminPassword = await bcrypt.hash('admin123', 10);
    const operatorPassword = await bcrypt.hash('operador123', 10);
    const exitPassword = await bcrypt.hash('saida123', 10);

    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'super@pdv.local',
        password: superPassword,
        name: 'Super Admin SaaS',
        role: UserRole.SUPER_ADMIN,
        tenantId: null,
      }),
    );

    const admin = await this.usersRepo.save(
      this.usersRepo.create({
        email: 'admin@pdv.local',
        password: adminPassword,
        name: 'Admin Bar Demo',
        role: UserRole.ADMIN,
        tenantId: tenant.id,
      }),
    );

    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'operador@pdv.local',
        password: operatorPassword,
        name: 'Operador Bar',
        role: UserRole.OPERATOR,
        tenantId: tenant.id,
      }),
    );

    const cashierPassword = await bcrypt.hash('caixa123', 10);
    const cashierPin = await bcrypt.hash('1234', 10);
    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'caixa@pdv.local',
        password: cashierPassword,
        name: 'Caixa Recarga',
        role: UserRole.CASHIER,
        tenantId: tenant.id,
        pinHash: cashierPin,
      }),
    );

    await this.usersRepo.save(
      this.usersRepo.create({
        email: 'saida@pdv.local',
        password: exitPassword,
        name: 'Controle de Saída',
        role: UserRole.EXIT,
        tenantId: tenant.id,
      }),
    );

    const event = await this.eventsRepo.save(
      this.eventsRepo.create({
        tenantId: tenant.id,
        nome: 'Festival Demo 2026',
        dataInicio: new Date('2026-07-10T18:00:00Z'),
        dataFim: new Date('2026-07-11T06:00:00Z'),
        status: EventStatus.ACTIVE,
      }),
    );

    const products = [
      { nome: 'Cerveja Lata', preco: 12, categoria: 'Bebidas' },
      { nome: 'Refrigerante', preco: 8, categoria: 'Bebidas' },
      { nome: 'Água', preco: 5, categoria: 'Bebidas' },
      { nome: 'Hambúrguer', preco: 25, categoria: 'Comidas' },
      { nome: 'Porção Batata', preco: 18, categoria: 'Comidas' },
      { nome: 'Combo Bar', preco: 35, categoria: 'Combos' },
    ];

    for (const p of products) {
      await this.productsRepo.save(
        this.productsRepo.create({
          ...p,
          tenantId: tenant.id,
          eventId: event.id,
          ativo: true,
        }),
      );
    }

    await this.cardsRepo.save(
      this.cardsRepo.create({
        tenantId: tenant.id,
        uidNfc: '04A3B2112233',
        eventId: event.id,
        clienteNome: 'Cliente Demo',
        saldo: 100,
        status: CardStatus.ACTIVE,
      }),
    );

    await this.terminalsRepo.save(
      this.terminalsRepo.create({
        tenantId: tenant.id,
        serial: 'PDV-001',
        adquirente: 'stone',
        modelo: 'PAX A920',
      }),
    );

    this.logger.log(`Tenant demo: ${tenant.slug}`);
    this.logger.log('Contas demo criadas para desenvolvimento local');
  }
}
