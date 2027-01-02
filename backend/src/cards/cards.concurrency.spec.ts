/**
 * Movimentações simultâneas no saldo da pulseira.
 * Precisa de um PostgreSQL vazio e descartável (o schema é recriado):
 *   TEST_DATABASE_URL=postgres://... npm test
 * Sem a variável, estes testes são pulados.
 */
import { DataSource } from 'typeorm';
import {
  Card,
  CardStatus,
  Event,
  EventStatus,
  PaymentIntent,
  PaymentIntentChannel,
  PaymentIntentStatus,
  PaymentMethod,
  Recharge,
  ReserveStatus,
  SaldoReserve,
  Tenant,
  Transaction,
} from '../database/entities';
import { entityList } from '../database/entities/entity-list';
import { CardsService } from './cards.service';

const url = process.env.TEST_DATABASE_URL;
const descreve = url ? describe : describe.skip;

descreve('CardsService: saldo sob concorrência', () => {
  let ds: DataSource;
  let service: CardsService;
  let tenantId: string;
  let eventId: string;
  let seq = 0;

  beforeAll(async () => {
    ds = await new DataSource({
      type: 'postgres',
      url,
      entities: entityList,
      synchronize: true,
      dropSchema: true,
    }).initialize();

    const stub = { log: jest.fn(), addMovement: jest.fn() } as never;
    service = new CardsService(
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

    const tenant = await ds
      .getRepository(Tenant)
      .save({ nome: 'Teste', slug: 'teste' });
    tenantId = tenant.id;
    const event = await ds.getRepository(Event).save({
      tenantId,
      nome: 'Evento',
      dataInicio: new Date(),
      dataFim: new Date(Date.now() + 86_400_000),
      status: EventStatus.ACTIVE,
    });
    eventId = event.id;
  }, 60_000);

  afterAll(async () => {
    await ds?.destroy();
  });

  const novoCartao = (saldo: number) =>
    ds.getRepository(Card).save({
      tenantId,
      eventId,
      uidNfc: `UID${++seq}`,
      saldo,
      status: CardStatus.ACTIVE,
    });

  const saldoDe = async (id: string) =>
    Number((await ds.getRepository(Card).findOneByOrFail({ id })).saldo);

  const reservar = (uid: string, valor: number) =>
    service.reserve(tenantId, uid, { valor, transacao_id: `t${++seq}` });

  const confirmar = (uid: string, reserva_id: string) =>
    service.confirm(tenantId, uid, { reserva_id, itens: [], pdv_id: 'teste' });

  const recarregar = async (card: Card, valor: number, intentId?: string) => {
    const id =
      intentId ??
      (
        await ds.getRepository(PaymentIntent).save({
          tenantId,
          purpose: 'recharge',
          cardId: card.id,
          channel: PaymentIntentChannel.PIX,
          forma: PaymentMethod.PIX,
          valor,
          status: PaymentIntentStatus.APPROVED,
          provider: 'demo',
        })
      ).id;
    return service.recharge(tenantId, card.uidNfc, {
      valor,
      forma_pagamento: 'pix',
      payment_intent_id: id,
    });
  };

  const sucessos = (r: PromiseSettledResult<unknown>[]) =>
    r.filter((x) => x.status === 'fulfilled').length;

  it('desconta todas as cobranças simultâneas', async () => {
    const card = await novoCartao(100);
    const reservas: string[] = [];
    for (let i = 0; i < 8; i++) {
      reservas.push((await reservar(card.uidNfc, 10)).reserva_id);
    }
    await Promise.all(reservas.map((id) => confirmar(card.uidNfc, id)));
    expect(await saldoDe(card.id)).toBe(20);
  });

  it('cobra uma vez só quando a mesma reserva é confirmada em paralelo', async () => {
    const card = await novoCartao(100);
    const { reserva_id } = await reservar(card.uidNfc, 30);
    const r = await Promise.allSettled(
      Array.from({ length: 5 }, () => confirmar(card.uidNfc, reserva_id)),
    );
    expect(sucessos(r)).toBe(1);
    expect(await saldoDe(card.id)).toBe(70);
    const debitos = await ds
      .getRepository(Transaction)
      .countBy({ cardId: card.id });
    expect(debitos).toBe(1);
  });

  it('não reserva mais do que o saldo', async () => {
    const card = await novoCartao(100);
    const r = await Promise.allSettled(
      Array.from({ length: 6 }, () => reservar(card.uidNfc, 40)),
    );
    expect(sucessos(r)).toBe(2);
  });

  it('não perde recarga feita junto com cobrança', async () => {
    const card = await novoCartao(100);
    const { reserva_id } = await reservar(card.uidNfc, 30);
    await Promise.all([
      confirmar(card.uidNfc, reserva_id),
      recarregar(card, 50),
      recarregar(card, 50),
    ]);
    expect(await saldoDe(card.id)).toBe(170);
  });

  it('credita uma vez só o mesmo pagamento aprovado', async () => {
    const card = await novoCartao(0);
    const intent = await ds.getRepository(PaymentIntent).save({
      tenantId,
      purpose: 'recharge',
      cardId: card.id,
      channel: PaymentIntentChannel.PIX,
      forma: PaymentMethod.PIX,
      valor: 50,
      status: PaymentIntentStatus.APPROVED,
      provider: 'demo',
    });
    const r = await Promise.allSettled(
      Array.from({ length: 4 }, () => recarregar(card, 50, intent.id)),
    );
    expect(sucessos(r)).toBe(1);
    expect(await saldoDe(card.id)).toBe(50);
  });

  it('devolve o saldo uma vez só e nunca além do disponível', async () => {
    const card = await novoCartao(80);
    const r = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        service.refund(tenantId, card.uidNfc, {}),
      ),
    );
    expect(sucessos(r)).toBe(1);
    expect(await saldoDe(card.id)).toBe(0);

    const outro = await novoCartao(50);
    await expect(
      service.refund(tenantId, outro.uidNfc, { valor: 60 }),
    ).rejects.toThrow();
    expect(await saldoDe(outro.id)).toBe(50);
  });

  it('transfere sem criar nem perder dinheiro', async () => {
    const a = await novoCartao(60);
    const b = await novoCartao(40);
    await Promise.allSettled([
      service.transfer(tenantId, a.uidNfc, b.uidNfc),
      service.transfer(tenantId, b.uidNfc, a.uidNfc),
      service.transfer(tenantId, a.uidNfc, b.uidNfc),
    ]);
    expect((await saldoDe(a.id)) + (await saldoDe(b.id))).toBe(100);

    const c = await novoCartao(25);
    await expect(
      service.transfer(tenantId, c.uidNfc, c.uidNfc),
    ).rejects.toThrow();
    expect(await saldoDe(c.id)).toBe(25);
  });

  it('bloquear o cartão não sobrescreve uma recarga simultânea', async () => {
    for (let i = 0; i < 10; i++) {
      const card = await novoCartao(100);
      await Promise.allSettled([
        service.block(tenantId, card.uidNfc),
        recarregar(card, 50),
      ]);
      const recargas = await ds
        .getRepository(Recharge)
        .countBy({ cardId: card.id });
      expect(await saldoDe(card.id)).toBe(100 + 50 * recargas);
    }
  });

  it('recusa reserva vencida e não confirma reserva cancelada', async () => {
    const card = await novoCartao(100);
    const vencida = await reservar(card.uidNfc, 10);
    await ds
      .getRepository(SaldoReserve)
      .update(vencida.reserva_id, { expiraEm: new Date(Date.now() - 1000) });
    await expect(confirmar(card.uidNfc, vencida.reserva_id)).rejects.toThrow(
      'Reserva expirada',
    );

    const outra = await reservar(card.uidNfc, 10);
    const [conf, canc] = await Promise.allSettled([
      confirmar(card.uidNfc, outra.reserva_id),
      service.rollback(tenantId, outra.reserva_id),
    ]);
    expect(sucessos([conf, canc])).toBe(1);
    const reserva = await ds
      .getRepository(SaldoReserve)
      .findOneByOrFail({ id: outra.reserva_id });
    const confirmou = reserva.status === ReserveStatus.CONFIRMED;
    expect(await saldoDe(card.id)).toBe(confirmou ? 90 : 100);
  });
});
