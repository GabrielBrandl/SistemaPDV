import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, LessThan, Repository } from 'typeorm';
import {
  Card,
  CardStatus,
  CashMovementType,
  Event,
  EventMode,
  EventStatus,
  PaymentIntent,
  PaymentIntentChannel,
  PaymentIntentStatus,
  PaymentMethod,
  Recharge,
  ReserveStatus,
  SaldoReserve,
  Transaction,
  TransactionStatus,
  TransactionType,
} from '../database/entities';
import { CreateCardDto } from './dto/create-card.dto';
import {
  CreateRechargeIntentDto,
  RechargeDto,
} from './dto/recharge.dto';
import { ReserveDto } from './dto/reserve.dto';
import { ConfirmDto } from './dto/confirm.dto';
import { RefundDto } from './dto/refund.dto';
import { AuditService } from '../audit/audit.service';
import { CashService } from '../cash/cash.service';
import { PixProvider } from '../payments/pix.provider';
import { SoftPosProvider } from '../payments/softpos.provider';

const RESERVE_TTL_MS = 60_000;

/** Arredonda para centavos (evita sobras de ponto flutuante). */
const centavos = (valor: number) => Math.round(valor * 100) / 100;

@Injectable()
export class CardsService {
  constructor(
    @InjectRepository(Card) private readonly cardsRepo: Repository<Card>,
    @InjectRepository(Recharge) private readonly rechargesRepo: Repository<Recharge>,
    @InjectRepository(SaldoReserve)
    private readonly reservesRepo: Repository<SaldoReserve>,
    @InjectRepository(Transaction)
    private readonly transactionsRepo: Repository<Transaction>,
    @InjectRepository(PaymentIntent)
    private readonly intentsRepo: Repository<PaymentIntent>,
    @InjectRepository(Event)
    private readonly eventsRepo: Repository<Event>,
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly cash: CashService,
    private readonly pix: PixProvider,
    private readonly softpos: SoftPosProvider,
  ) {}

  private normalizeUid(uid: string): string {
    return uid.replace(/:/g, '').toUpperCase();
  }

  async findBySessionToken(tenantId: string, token: string): Promise<Card> {
    const card = await this.cardsRepo.findOne({
      where: { tenantId, sessionToken: token },
      relations: { event: true },
    });
    if (!card) {
      throw new NotFoundException('QR Code não encontrado ou visita encerrada');
    }
    return card;
  }

  async findByUid(
    tenantId: string,
    uid: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<Card> {
    const normalized = this.normalizeUid(uid);
    const card = await manager.findOne(Card, {
      where: [
        { tenantId, uidNfc: uid },
        { tenantId, uidNfc: normalized },
      ],
      relations: { event: true },
    });
    if (!card) {
      throw new NotFoundException(`Cartão NFC ${uid} não encontrado`);
    }
    return card;
  }

  /**
   * Executa `fn` em uma transação com a linha do cartão travada (FOR UPDATE).
   * Toda alteração de saldo ou de reserva passa por aqui: o saldo é lido depois
   * da trava, então operações simultâneas no mesmo cartão entram em fila.
   * Com `outer`, participa da transação de quem chamou (ex.: pagar comanda).
   */
  private withLockedCard<T>(
    cardId: string,
    fn: (card: Card, manager: EntityManager) => Promise<T>,
    outer?: EntityManager,
  ): Promise<T> {
    const run = async (manager: EntityManager) =>
      fn(await this.lockCard(manager, cardId), manager);
    return outer ? run(outer) : this.dataSource.transaction(run);
  }

  private async lockCard(manager: EntityManager, cardId: string): Promise<Card> {
    const card = await manager.findOne(Card, {
      where: { id: cardId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!card) {
      throw new NotFoundException('Cartão não encontrado');
    }
    return card;
  }

  async expireOldReserves(
    cardId: string,
    manager: EntityManager = this.dataSource.manager,
  ) {
    await manager.update(
      SaldoReserve,
      {
        cardId,
        status: ReserveStatus.ACTIVE,
        expiraEm: LessThan(new Date()),
      },
      { status: ReserveStatus.EXPIRED },
    );
  }

  async getReservedAmount(
    cardId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<number> {
    await this.expireOldReserves(cardId, manager);
    const reserves = await manager.find(SaldoReserve, {
      where: { cardId, status: ReserveStatus.ACTIVE },
    });
    return reserves.reduce((sum, r) => sum + Number(r.valor), 0);
  }

  async getAvailableBalance(
    card: Card,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<number> {
    const reserved = await this.getReservedAmount(card.id, manager);
    return centavos(Number(card.saldo) - reserved);
  }

  async getStatus(tenantId: string, uid: string) {
    const card = await this.findByUid(tenantId, uid);
    const saldoDisponivel = await this.getAvailableBalance(card);
    const historico = await this.transactionsRepo.find({
      where: { cardId: card.id },
      order: { criadoEm: 'DESC' },
      take: 5,
    });

    return {
      uid: card.uidNfc,
      status: card.status,
      saldo_disponivel: saldoDisponivel,
      saldo_total: Number(card.saldo),
      nome_cliente: card.clienteNome,
      historico_recente: historico.map((t) => ({
        id: t.id,
        valor: Number(t.valor),
        tipo: t.tipo,
        status: t.status,
        criado_em: t.criadoEm,
      })),
    };
  }

  async create(tenantId: string, dto: CreateCardDto) {
    const uid = this.normalizeUid(dto.uid_nfc);
    const existing = await this.cardsRepo.findOne({
      where: { tenantId, uidNfc: uid },
    });
    if (existing) {
      throw new BadRequestException('Cartão já vinculado');
    }
    const card = this.cardsRepo.create({
      tenantId,
      uidNfc: uid,
      eventId: dto.event_id,
      clienteNome: dto.cliente_nome ?? null,
      saldo: dto.saldo_inicial ?? 0,
      status: CardStatus.ACTIVE,
    });
    return this.cardsRepo.save(card);
  }

  async createRechargeIntent(
    tenantId: string,
    uid: string,
    dto: CreateRechargeIntentDto,
    operadorId?: string,
  ) {
    const card = await this.findByUid(tenantId, uid);
    if (card.status !== CardStatus.ACTIVE) {
      throw new BadRequestException('Cartão bloqueado ou inativo');
    }

    const forma = dto.forma_pagamento;
    const isPix = forma === 'pix';
    const channel = isPix
      ? PaymentIntentChannel.PIX
      : PaymentIntentChannel.CARD_CONTACTLESS;

    let provider = dto.provider || 'demo';
    let pixCopiaCola: string | null = null;
    let qrPayload: string | null = null;
    let providerRef: string | null = null;
    let softposInstruction: string | null = null;
    let softposRequest: Record<string, unknown> | null = null;

    if (isPix) {
      const charge = await this.pix.createCharge({
        valor: dto.valor,
        comandaId: `recharge:${card.id}`,
        descricao: `Recarga pulseira ${card.uidNfc}`,
        provider: dto.provider,
      });
      provider = charge.provider;
      pixCopiaCola = charge.copiaCola;
      qrPayload = charge.qrPayload;
      providerRef = charge.providerRef;
    } else if (forma !== 'dinheiro') {
      const softForma =
        forma === 'cartao_credito' ? ('credito' as const) : ('debito' as const);
      const session = await this.softpos.createSession({
        valor: dto.valor,
        forma: softForma,
        comandaId: `recharge:${card.id}`,
        provider: dto.provider,
      });
      provider = session.provider;
      providerRef = session.providerRef;
      softposInstruction = session.instruction;
      softposRequest = session.softposRequest as Record<string, unknown>;
    } else {
      throw new BadRequestException(
        'Para dinheiro, use POST /recharge diretamente com caixa aberto',
      );
    }

    const paymentForma =
      forma === 'pix'
        ? PaymentMethod.PIX
        : forma === 'cartao_credito'
          ? PaymentMethod.CREDITO
          : PaymentMethod.DEBITO;

    const intent = await this.intentsRepo.save(
      this.intentsRepo.create({
        tenantId,
        purpose: 'recharge',
        comandaId: null,
        cardId: card.id,
        channel,
        forma: paymentForma,
        valor: dto.valor,
        status: PaymentIntentStatus.AWAITING_CUSTOMER,
        provider,
        providerRef,
        pixCopiaCola,
        qrPayload,
        softposInstruction,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000),
        operadorId: operadorId ?? null,
      }),
    );

    return {
      id: intent.id,
      purpose: 'recharge',
      card_uid: card.uidNfc,
      valor: Number(intent.valor),
      status: intent.status,
      provider: intent.provider,
      pix_copia_cola: intent.pixCopiaCola,
      qr_payload: intent.qrPayload,
      softpos_instruction: intent.softposInstruction,
      softpos_request: softposRequest,
      demo_mode: intent.provider === 'demo',
      expires_at: intent.expiresAt,
      mensagem:
        intent.provider === 'demo'
          ? 'Modo demo: confirme o pagamento e depois aplique a recarga'
          : 'Aguardando pagamento',
    };
  }

  async recharge(tenantId: string, uid: string, dto: RechargeDto, operadorId?: string) {
    const card = await this.findByUid(tenantId, uid);
    if (card.status !== CardStatus.ACTIVE) {
      throw new BadRequestException('Cartão bloqueado ou inativo');
    }

    const event =
      card.event ||
      (await this.eventsRepo.findOne({ where: { id: card.eventId, tenantId } }));
    if (!event || event.status !== EventStatus.ACTIVE) {
      throw new BadRequestException('Evento inativo — não é possível recarregar');
    }
    if (event.modo === EventMode.POSTPAID) {
      throw new BadRequestException('Evento pós-pago não usa recarga prévia');
    }

    let intent: PaymentIntent | null = null;
    let cashSessionId: string | null = null;

    if (dto.forma_pagamento === 'dinheiro') {
      const cash = await this.cash.requireOpen(
        tenantId,
        dto.event_id || card.eventId,
        dto.pdv_id,
      );
      cashSessionId = cash?.id ?? null;
      intent = await this.intentsRepo.save(
        this.intentsRepo.create({
          tenantId,
          purpose: 'recharge',
          comandaId: null,
          cardId: card.id,
          channel: PaymentIntentChannel.PIX,
          forma: PaymentMethod.DINHEIRO,
          valor: dto.valor,
          status: PaymentIntentStatus.APPROVED,
          provider: 'cash',
          providerRef: cashSessionId,
          approvedAt: new Date(),
          operadorId: operadorId ?? null,
        }),
      );
    } else {
      if (!dto.payment_intent_id) {
        throw new BadRequestException({
          code: 'PAYMENT_REQUIRED',
          message: 'Informe payment_intent_id de um pagamento aprovado',
        });
      }
      intent = await this.intentsRepo.findOne({
        where: { id: dto.payment_intent_id, tenantId },
      });
      if (!intent || intent.purpose !== 'recharge') {
        throw new BadRequestException('Intent de recarga inválido');
      }
      if (intent.cardId && intent.cardId !== card.id) {
        throw new BadRequestException('Intent não pertence a esta pulseira');
      }
      if (intent.status !== PaymentIntentStatus.APPROVED) {
        throw new BadRequestException({
          code: 'PAYMENT_NOT_APPROVED',
          message: 'Pagamento ainda não aprovado',
        });
      }
      if (Math.abs(Number(intent.valor) - Number(dto.valor)) > 0.009) {
        throw new BadRequestException('Valor diverge do pagamento aprovado');
      }
    }
    const intentId = intent.id;

    const { saldo, rechargeId } = await this.withLockedCard(
      card.id,
      async (locked, manager) => {
        if (locked.status !== CardStatus.ACTIVE) {
          throw new BadRequestException('Cartão bloqueado ou inativo');
        }
        // Verificado com o cartão travado: o mesmo pagamento só credita uma vez
        const already = await manager.findOne(Recharge, {
          where: { paymentIntentId: intentId },
        });
        if (already) {
          throw new BadRequestException('Esta recarga já foi creditada');
        }

        const novoSaldo = centavos(Number(locked.saldo) + dto.valor);
        await manager.update(Card, locked.id, { saldo: novoSaldo });

        const recharge = await manager.save(
          this.rechargesRepo.create({
            cardId: locked.id,
            valor: dto.valor,
            formaPagamento: dto.forma_pagamento,
            status: 'completed',
            paymentIntentId: intentId,
            operadorId: operadorId ?? null,
          }),
        );
        await manager.save(
          this.transactionsRepo.create({
            cardId: locked.id,
            valor: dto.valor,
            tipo: TransactionType.CREDIT,
            gateway: dto.forma_pagamento,
            status: TransactionStatus.COMPLETED,
          }),
        );
        return { saldo: novoSaldo, rechargeId: recharge.id };
      },
    );

    if (cashSessionId && dto.forma_pagamento === 'dinheiro') {
      await this.cash.addMovement(tenantId, cashSessionId, {
        tipo: CashMovementType.RECHARGE,
        valor: dto.valor,
        forma: 'dinheiro',
        referenciaTipo: 'recharge',
        referenciaId: rechargeId,
        operadorId,
        isEntrada: true,
      });
    }

    await this.audit.log({
      tenantId,
      actorUserId: operadorId,
      acao: 'card.recharge',
      entidadeTipo: 'card',
      entidadeId: card.id,
      depois: {
        valor: dto.valor,
        forma: dto.forma_pagamento,
        payment_intent_id: intentId,
        saldo,
      },
    });

    return {
      card_id: card.id,
      uid: card.uidNfc,
      saldo,
      recharge_id: rechargeId,
      payment_intent_id: intentId,
    };
  }

  async reserve(
    tenantId: string,
    uid: string,
    dto: ReserveDto,
    outer?: EntityManager,
  ) {
    const { id } = await this.findByUid(tenantId, uid, outer);

    return this.withLockedCard(id, async (card, manager) => {
      if (card.status !== CardStatus.ACTIVE) {
        throw new BadRequestException('Cartão bloqueado ou inativo');
      }

      const saldoAnterior = await this.getAvailableBalance(card, manager);
      if (saldoAnterior < dto.valor) {
        throw new BadRequestException('Saldo insuficiente');
      }

      const saved = await manager.save(
        this.reservesRepo.create({
          cardId: card.id,
          valor: dto.valor,
          transacaoId: dto.transacao_id,
          pdvId: dto.pdv_id ?? null,
          expiraEm: new Date(Date.now() + RESERVE_TTL_MS),
          status: ReserveStatus.ACTIVE,
        }),
      );

      return {
        reserva_id: saved.id,
        saldo_anterior: saldoAnterior,
        saldo_apos: centavos(saldoAnterior - dto.valor),
        expira_em: saved.expiraEm,
      };
    }, outer);
  }

  async confirm(
    tenantId: string,
    uid: string,
    dto: ConfirmDto,
    outer?: EntityManager,
  ) {
    const { id } = await this.findByUid(tenantId, uid, outer);

    return this.withLockedCard(id, async (card, manager) => {
      const reserve = await manager.findOne(SaldoReserve, {
        where: { id: dto.reserva_id, cardId: card.id },
      });
      if (!reserve || reserve.status !== ReserveStatus.ACTIVE) {
        throw new BadRequestException('Reserva inválida ou expirada');
      }
      // A reserva vencida é marcada como EXPIRED na próxima leitura do saldo
      if (reserve.expiraEm < new Date()) {
        throw new BadRequestException('Reserva expirada');
      }

      const novoSaldo = centavos(Number(card.saldo) - Number(reserve.valor));
      if (novoSaldo < 0) {
        throw new BadRequestException('Saldo insuficiente');
      }
      await manager.update(Card, card.id, { saldo: novoSaldo });
      await manager.update(SaldoReserve, reserve.id, {
        status: ReserveStatus.CONFIRMED,
      });

      const savedTx = await manager.save(
        this.transactionsRepo.create({
          cardId: card.id,
          valor: reserve.valor,
          tipo: TransactionType.DEBIT,
          gateway: 'nfc_pulseira',
          status: TransactionStatus.COMPLETED,
        }),
      );

      return {
        transacao_id: savedTx.id,
        status: 'completed',
        comprovante_url: `/api/v1/receipts/${savedTx.id}`,
        itens: dto.itens,
        pdv_id: dto.pdv_id,
      };
    }, outer);
  }

  async rollback(tenantId: string, reservaId: string) {
    const found = await this.reservesRepo.findOne({
      where: { id: reservaId },
      relations: { card: true },
    });
    if (!found || found.card?.tenantId !== tenantId) {
      throw new NotFoundException('Reserva não encontrada');
    }

    return this.withLockedCard(found.cardId, async (_card, manager) => {
      const reserve = await manager.findOneByOrFail(SaldoReserve, {
        id: reservaId,
      });
      if (reserve.status === ReserveStatus.CONFIRMED) {
        throw new BadRequestException('Reserva já confirmada');
      }
      await manager.update(SaldoReserve, reserve.id, {
        status: ReserveStatus.ROLLED_BACK,
      });
      return { reserva_id: reservaId, status: 'rolled_back' };
    });
  }

  async refund(
    tenantId: string,
    uid: string,
    dto: RefundDto,
    operadorId?: string,
    supervisorPinUserId?: string,
  ) {
    const { id, uidNfc } = await this.findByUid(tenantId, uid);

    const { valor, before, after } = await this.withLockedCard(
      id,
      async (card, manager) => {
        const disponivel = await this.getAvailableBalance(card, manager);
        const valor = dto.valor ?? disponivel;
        if (valor <= 0) {
          throw new BadRequestException('Nada a devolver');
        }
        if (valor > disponivel) {
          throw new BadRequestException('Devolução maior que o saldo disponível');
        }

        const before = Number(card.saldo);
        const after = centavos(before - valor);
        await manager.update(Card, card.id, { saldo: after });
        await manager.save(
          this.transactionsRepo.create({
            cardId: card.id,
            valor,
            tipo: TransactionType.REFUND,
            gateway: dto.forma_devolucao ?? 'pix',
            status: TransactionStatus.COMPLETED,
          }),
        );
        return { valor, before, after };
      },
    );

    await this.audit.log({
      tenantId,
      actorUserId: operadorId,
      acao: 'card.refund',
      entidadeTipo: 'card',
      entidadeId: id,
      antes: { saldo: before },
      depois: {
        valor_devolvido: valor,
        saldo: after,
        supervisor: supervisorPinUserId,
      },
    });

    return {
      uid: uidNfc,
      valor_devolvido: valor,
      saldo_restante: after,
      operador_id: operadorId,
    };
  }

  async block(tenantId: string, uid: string, operadorId?: string) {
    const card = await this.findByUid(tenantId, uid);
    const before = card.status;
    card.status = CardStatus.BLOCKED;
    // Só o status: salvar o cartão inteiro regravaria um saldo antigo
    await this.cardsRepo.update(card.id, { status: card.status });
    await this.audit.log({
      tenantId,
      actorUserId: operadorId,
      acao: 'card.block',
      entidadeTipo: 'card',
      entidadeId: card.id,
      antes: { status: before },
      depois: { status: card.status },
    });
    return card;
  }

  async unblock(tenantId: string, uid: string, operadorId?: string) {
    const card = await this.findByUid(tenantId, uid);
    const before = card.status;
    card.status = CardStatus.ACTIVE;
    // Só o status: salvar o cartão inteiro regravaria um saldo antigo
    await this.cardsRepo.update(card.id, { status: card.status });
    await this.audit.log({
      tenantId,
      actorUserId: operadorId,
      acao: 'card.unblock',
      entidadeTipo: 'card',
      entidadeId: card.id,
      antes: { status: before },
      depois: { status: card.status },
    });
    return card;
  }

  async transfer(
    tenantId: string,
    fromUid: string,
    toUid: string,
    operadorId?: string,
  ) {
    const from = await this.findByUid(tenantId, fromUid);
    const toNormalized = this.normalizeUid(toUid);
    let to = await this.cardsRepo.findOne({
      where: [
        { tenantId, uidNfc: toUid },
        { tenantId, uidNfc: toNormalized },
      ],
    });
    if (!to) {
      to = await this.cardsRepo.save(
        this.cardsRepo.create({
          tenantId,
          uidNfc: toNormalized,
          eventId: from.eventId,
          clienteNome: from.clienteNome,
          customerId: from.customerId,
          saldo: 0,
          status: CardStatus.ACTIVE,
        }),
      );
    }
    if (to.id === from.id) {
      throw new BadRequestException('Informe um cartão de destino diferente');
    }
    const fromId = from.id;
    const toId = to.id;

    const amount = await this.dataSource.transaction(async (manager) => {
      // Trava sempre na mesma ordem para transferências cruzadas não se bloquearem
      const locked = new Map<string, Card>();
      for (const id of [fromId, toId].sort()) {
        locked.set(id, await this.lockCard(manager, id));
      }
      const origem = locked.get(fromId)!;
      const destino = locked.get(toId)!;

      const valor = await this.getAvailableBalance(origem, manager);
      if (valor <= 0) throw new BadRequestException('Sem saldo para transferir');

      await manager.update(Card, fromId, {
        saldo: centavos(Number(origem.saldo) - valor),
        status: CardStatus.BLOCKED,
      });
      await manager.update(Card, toId, {
        saldo: centavos(Number(destino.saldo) + valor),
      });
      await manager.save([
        this.transactionsRepo.create({
          cardId: fromId,
          valor,
          tipo: TransactionType.DEBIT,
          gateway: 'transfer_out',
          status: TransactionStatus.COMPLETED,
        }),
        this.transactionsRepo.create({
          cardId: toId,
          valor,
          tipo: TransactionType.CREDIT,
          gateway: 'transfer_in',
          status: TransactionStatus.COMPLETED,
        }),
      ]);
      return valor;
    });

    await this.audit.log({
      tenantId,
      actorUserId: operadorId,
      acao: 'card.transfer',
      entidadeTipo: 'card',
      entidadeId: fromId,
      depois: { to: to.uidNfc, valor: amount },
    });
    return {
      from_uid: from.uidNfc,
      to_uid: to.uidNfc,
      valor: amount,
    };
  }

  async getHistory(tenantId: string, uid: string) {
    const card = await this.findByUid(tenantId, uid);
    const transactions = await this.transactionsRepo.find({
      where: { cardId: card.id },
      order: { criadoEm: 'DESC' },
    });
    const recharges = await this.rechargesRepo.find({
      where: { cardId: card.id },
      order: { criadoEm: 'DESC' },
    });
    return { transactions, recharges };
  }

  async listByEvent(tenantId: string, eventId: string) {
    return this.cardsRepo.find({ where: { tenantId, eventId } });
  }
}
