/**
 * Cobrança dupla de comanda, pedido e pagamento eletrônico.
 * Precisa de um PostgreSQL vazio e descartável (o schema é recriado):
 *   TEST_DATABASE_URL=postgres://... npm test
 * Sem a variável, estes testes são pulados.
 */
import { randomUUID } from 'crypto';
import { DataSource } from 'typeorm';
import { CardsService } from '../cards/cards.service';
import {
  Card,
  CardStatus,
  Comanda,
  ComandaItem,
  ComandaPayment,
  ComandaStatus,
  Event,
  EventStatus,
  Order,
  OrderItem,
  OrderStatus,
  PaymentIntent,
  PaymentIntentChannel,
  PaymentIntentStatus,
  PaymentMethod,
  Product,
  Promotion,
  PromotionScope,
  PromotionType,
  Recharge,
  SaldoReserve,
  Tenant,
  Transaction,
} from '../database/entities';
import { entityList } from '../database/entities/entity-list';
import { OrdersService } from '../orders/orders.service';
import { PaymentsService } from '../payments/payments.service';
import { PromotionsService } from '../promotions/promotions.service';
import { ComandasService } from './comandas.service';

// O pacote uuid é só ESM e o Jest daqui roda em CommonJS
jest.mock('uuid', () => ({ v4: () => randomUUID() }));

const url = process.env.TEST_DATABASE_URL;
const descreve = url ? describe : describe.skip;
const SCHEMA = 'teste_cobranca';

descreve('Cobrança dupla', () => {
  let ds: DataSource;
  let comandas: ComandasService;
  let orders: OrdersService;
  let payments: PaymentsService;
  let tenantId: string;
  let eventId: string;
  let produtoId: string;
  let seq = 0;

  beforeAll(async () => {
    const admin = await new DataSource({ type: 'postgres', url }).initialize();
    await admin.query(`CREATE SCHEMA IF NOT EXISTS ${SCHEMA}`);
    await admin.destroy();

    ds = await new DataSource({
      type: 'postgres',
      url,
      schema: SCHEMA,
      entities: entityList,
      synchronize: true,
      dropSchema: true,
    }).initialize();

    const stub = {
      log: jest.fn(),
      emitEvent: jest.fn(),
      printOrderPaid: jest.fn(),
    } as never;
    const cards = new CardsService(
      ds.getRepository(Card),
      ds.getRepository(Recharge),
      ds.getRepository(SaldoReserve),
      ds.getRepository(Transaction),
      ds.getRepository(PaymentIntent),
      ds.getRepository(Event),
      ds,
      stub,
      stub,
      stub,
      stub,
    );
    comandas = new ComandasService(
      ds.getRepository(Comanda),
      ds.getRepository(ComandaItem),
      ds.getRepository(ComandaPayment),
      ds.getRepository(Product),
      cards,
      stub,
      new PromotionsService(
        ds.getRepository(Promotion),
        ds.getRepository(Product),
      ),
      { findOne: () => Promise.resolve({ id: eventId }) } as never,
      stub,
    );
    orders = new OrdersService(
      ds.getRepository(Order),
      ds.getRepository(OrderItem),
      ds.getRepository(Product),
      cards,
      stub,
      stub,
    );
    payments = new PaymentsService(
      ds.getRepository(PaymentIntent),
      ds.getRepository(Comanda),
      comandas,
      stub,
      stub,
    );

    tenantId = (
      await ds.getRepository(Tenant).save({ nome: 'Teste', slug: 'teste' })
    ).id;
    eventId = (
      await ds.getRepository(Event).save({
        tenantId,
        nome: 'Evento',
        dataInicio: new Date(),
        dataFim: new Date(Date.now() + 86_400_000),
        status: EventStatus.ACTIVE,
      })
    ).id;
    produtoId = (
      await ds.getRepository(Product).save({
        tenantId,
        eventId,
        nome: 'Produto',
        preco: 30,
        ativo: true,
      } as Partial<Product>)
    ).id;

    // Abre as conexões antes, para os toques simultâneos disputarem de verdade
    await Promise.all(
      Array.from({ length: 10 }, () => ds.query('SELECT pg_sleep(0.1)')),
    );
  }, 60_000);

  afterAll(async () => {
    await ds?.destroy();
  });

  /** Cartão com saldo e comanda aberta de R$ 30 */
  const cenario = async (saldo = 100) => {
    const card = await ds.getRepository(Card).save({
      tenantId,
      eventId,
      uidNfc: `UID${++seq}`,
      saldo,
      status: CardStatus.ACTIVE,
    });
    const comanda = await ds.getRepository(Comanda).save({
      tenantId,
      cardId: card.id,
      eventId,
      numero: seq,
      status: ComandaStatus.OPEN,
    });
    await comandas.addItems(tenantId, comanda.id, {
      itens: [{ produto_id: produtoId, qtd: 1 }],
    });
    return { card, comanda };
  };

  const pedido = async () => {
    const order = await orders.create(tenantId, {});
    await orders.addItems(tenantId, order.id, {
      itens: [{ produto_id: produtoId, qtd: 1 }],
    });
    return order;
  };

  const saldoDe = async (id: string) =>
    Number((await ds.getRepository(Card).findOneByOrFail({ id })).saldo);
  const pagar = (id: string, ...pagamentos: [PaymentMethod, number][]) =>
    comandas.pay(tenantId, id, {
      pagamentos: pagamentos.map(([forma, valor]) => ({ forma, valor })),
    });
  const sucessos = (r: PromiseSettledResult<unknown>[]) =>
    r.filter((x) => x.status === 'fulfilled').length;
  const { SALDO_PULSEIRA, DINHEIRO, PIX } = PaymentMethod;

  it('cobra a comanda uma vez só em toques simultâneos', async () => {
    const { card, comanda } = await cenario();
    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () => pagar(comanda.id, [SALDO_PULSEIRA, 30])),
    );
    expect(sucessos(r)).toBe(1);
    expect(await saldoDe(card.id)).toBe(70);
    const pagos = await ds
      .getRepository(ComandaPayment)
      .countBy({ comandaId: comanda.id });
    expect(pagos).toBe(1);
  });

  it('aceita pagamentos parciais simultâneos só até o total', async () => {
    const { card, comanda } = await cenario();
    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () => pagar(comanda.id, [SALDO_PULSEIRA, 15])),
    );
    expect(sucessos(r)).toBe(2);
    expect(await saldoDe(card.id)).toBe(70);
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.status).toBe(ComandaStatus.PAID);
    expect(c.total_pago).toBe(30);
  });

  it('desfaz tudo quando uma parte do pagamento falha', async () => {
    const { card, comanda } = await cenario(20);
    await expect(
      pagar(comanda.id, [SALDO_PULSEIRA, 15], [SALDO_PULSEIRA, 15]),
    ).rejects.toThrow('insuficiente');
    expect(await saldoDe(card.id)).toBe(20);
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.pagamentos).toHaveLength(0);
    expect(c.restante).toBe(30);
  });

  it('não deixa comanda paga voltar a aberta nem ser cancelada', async () => {
    for (let i = 0; i < 10; i++) {
      const { card, comanda } = await cenario();
      const [pago] = await Promise.allSettled([
        pagar(comanda.id, [SALDO_PULSEIRA, 30]),
        i % 2
          ? comandas.cancel(tenantId, comanda.id)
          : comandas.addItems(tenantId, comanda.id, {
              itens: [{ produto_id: produtoId, qtd: 1 }],
            }),
      ]);
      const c = await comandas.findOne(tenantId, comanda.id);
      const cobrado = 100 - (await saldoDe(card.id));
      expect(cobrado).toBe(pago.status === 'fulfilled' ? 30 : 0);
      expect(c.total_pago).toBe(cobrado);
      if (c.total === cobrado) expect(c.status).toBe(ComandaStatus.PAID);
      if (c.status === ComandaStatus.CANCELLED) expect(cobrado).toBe(0);
      const itens = c.itens.reduce((s, x) => s + x.total, 0);
      expect(c.total).toBe(itens);
    }
  });

  it('registra uma vez só o mesmo PIX confirmado em paralelo', async () => {
    const { comanda } = await cenario();
    const intent = await ds.getRepository(PaymentIntent).save({
      tenantId,
      purpose: 'comanda',
      comandaId: comanda.id,
      channel: PaymentIntentChannel.PIX,
      forma: PIX,
      valor: 10,
      status: PaymentIntentStatus.AWAITING_CUSTOMER,
      provider: 'demo',
    });
    await Promise.all(
      Array.from({ length: 3 }, () =>
        payments.confirm(tenantId, intent.id, {}),
      ),
    );
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.total_pago).toBe(10);
    expect(c.pagamentos).toHaveLength(1);
  });

  it('cobra o pedido uma vez só em fechamentos simultâneos', async () => {
    const { card } = await cenario();
    const order = await pedido();
    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        orders.checkout(tenantId, order.id, {
          card_uid: card.uidNfc,
          pdv_id: 'teste',
        } as never),
      ),
    );
    expect(sucessos(r)).toBe(1);
    expect(await saldoDe(card.id)).toBe(70);
    const pago = await orders.findOne(tenantId, order.id);
    expect(pago.status).toBe(OrderStatus.PAID);
    expect(pago.cardId).toBe(card.id);
  });

  it('atende muitos pagamentos ao mesmo tempo sem travar', async () => {
    const cenarios: Awaited<ReturnType<typeof cenario>>[] = [];
    for (let i = 0; i < 30; i++) cenarios.push(await cenario());
    await Promise.all(
      cenarios.map(({ comanda }, i) =>
        pagar(comanda.id, [i % 2 ? SALDO_PULSEIRA : DINHEIRO, 30]),
      ),
    );
    for (const { card } of cenarios.filter((_, i) => i % 2)) {
      expect(await saldoDe(card.id)).toBe(70);
    }
  }, 20_000);

  it('aplica a promoção em lançamentos simultâneos sem esgotar conexões', async () => {
    const promo = await ds.getRepository(Promotion).save({
      tenantId,
      nome: 'Leve 2 pague 1',
      tipo: PromotionType.LEVE_PAGUE,
      leveQtd: 2,
      pagueQtd: 1,
      escopo: PromotionScope.PRODUTOS,
      produtoIds: [produtoId],
      ativo: true,
    });
    try {
      const cenarios: Awaited<ReturnType<typeof cenario>>[] = [];
      for (let i = 0; i < 20; i++) cenarios.push(await cenario());
      // Cada comanda já tem 1 unidade e recebe mais 3 ao mesmo tempo
      await Promise.all(
        cenarios.flatMap(({ comanda }) =>
          Array.from({ length: 3 }, () =>
            comandas.addItems(tenantId, comanda.id, {
              itens: [{ produto_id: produtoId, qtd: 1 }],
            }),
          ),
        ),
      );
      for (const { comanda } of cenarios) {
        const c = await comandas.findOne(tenantId, comanda.id);
        expect(c.itens).toHaveLength(1);
        expect(c.itens[0].qtd).toBe(4);
        expect(c.total).toBe(60);
      }
    } finally {
      await ds.getRepository(Promotion).delete(promo.id);
    }
  }, 20_000);

  it('cobra venda avulsa uma vez só e nunca no saldo de outro cartão', async () => {
    const { card } = await cenario();
    const antes = await ds.getRepository(Card).sum('saldo');
    const { comanda } = await comandas.openWalkIn(tenantId, {
      event_id: eventId,
    });
    await comandas.addItems(tenantId, comanda.id, {
      itens: [{ produto_id: produtoId, qtd: 1 }],
    });

    await expect(pagar(comanda.id, [SALDO_PULSEIRA, 30])).rejects.toThrow(
      'não tem pulseira',
    );
    expect(await saldoDe(card.id)).toBe(100);
    expect(await ds.getRepository(Card).sum('saldo')).toBe(antes);

    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () => pagar(comanda.id, [DINHEIRO, 30])),
    );
    expect(sucessos(r)).toBe(1);
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.status).toBe(ComandaStatus.PAID);
    expect(c.total_pago).toBe(30);
    expect(c.pagamentos).toHaveLength(1);
  });

  it('muda a quantidade em paralelo sem perder o total nem reabrir comanda paga', async () => {
    for (let i = 0; i < 10; i++) {
      const { card, comanda } = await cenario();
      const item = (await comandas.findOne(tenantId, comanda.id)).itens[0];
      const [pago] = await Promise.allSettled([
        pagar(comanda.id, [SALDO_PULSEIRA, 30]),
        comandas.updateItemQty(tenantId, comanda.id, item.id, 2),
        comandas.addItems(tenantId, comanda.id, {
          itens: [{ produto_id: produtoId, qtd: 1 }],
        }),
      ]);
      const c = await comandas.findOne(tenantId, comanda.id);
      expect(c.total).toBe(c.itens.reduce((s, x) => s + x.total, 0));
      expect(c.total).toBe(c.itens[0].qtd * 30);
      const cobrado = 100 - (await saldoDe(card.id));
      expect(cobrado).toBe(pago.status === 'fulfilled' ? 30 : 0);
      expect(c.total_pago).toBe(cobrado);
    }
  });

  it('exige maquininha para PIX e supervisor para cortesia e desconto', async () => {
    const { comanda } = await cenario();
    await expect(pagar(comanda.id, [PIX, 30])).rejects.toThrow('maquininha');
    await expect(
      pagar(comanda.id, [PaymentMethod.CORTESIA, 30]),
    ).rejects.toThrow('supervisor');
    await expect(
      comandas.close(tenantId, comanda.id, { desconto: 5 }, undefined, 'operator'),
    ).rejects.toThrow('supervisor');
    const antes = await comandas.findOne(tenantId, comanda.id);
    expect(antes.status).toBe(ComandaStatus.OPEN);
    expect(antes.pagamentos).toHaveLength(0);

    await comandas.close(tenantId, comanda.id, { desconto: 5 }, undefined, 'admin');
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.total).toBe(25);
    expect(c.status).toBe(ComandaStatus.PENDING_PAYMENT);
  });

  it('não cobra de novo a mesma referência externa', async () => {
    const { comanda } = await cenario();
    const pix = () =>
      comandas.pay(
        tenantId,
        comanda.id,
        { pagamentos: [{ forma: PIX, valor: 10, referencia_externa: 'nsu-1' }] },
        undefined,
        { fromIntent: true },
      );
    await Promise.all([pix(), pix(), pix()]);
    const c = await comandas.findOne(tenantId, comanda.id);
    expect(c.total_pago).toBe(10);
    expect(c.pagamentos).toHaveLength(1);
  });
});
