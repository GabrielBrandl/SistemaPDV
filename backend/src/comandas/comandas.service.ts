import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import {
  Card,
  Comanda,
  ComandaItem,
  ComandaPayment,
  ComandaStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
  CardStatus,
} from '../database/entities';
import { CardsService } from '../cards/cards.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PromotionsService } from '../promotions/promotions.service';
import { EventsService } from '../events/events.service';
import { can } from '../shared/permissions';
import { AuditService } from '../audit/audit.service';
import {
  AddComandaItemsDto,
  CloseComandaDto,
  NfcTapDto,
  OpenQrDto,
  OpenWalkInDto,
  PayComandaDto,
} from './dto/comanda.dto';
import { isVirtualVisitUid, qrPayload } from '../common/visit-media';

@Injectable()
export class ComandasService {
  constructor(
    @InjectRepository(Comanda) private readonly comandasRepo: Repository<Comanda>,
    @InjectRepository(ComandaItem) private readonly itemsRepo: Repository<ComandaItem>,
    @InjectRepository(ComandaPayment)
    private readonly paymentsRepo: Repository<ComandaPayment>,
    @InjectRepository(Product) private readonly productsRepo: Repository<Product>,
    private readonly cardsService: CardsService,
    private readonly integrations: IntegrationsService,
    private readonly promotions: PromotionsService,
    private readonly eventsService: EventsService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Executa `fn` em uma transação com a linha da comanda travada (FOR UPDATE).
   * Itens, fechamento, pagamento e cancelamento passam por aqui, então ações
   * simultâneas na mesma comanda entram em fila. Dentro de `fn`, use só o
   * `manager`. Ordem das travas: comanda e depois cartão.
   */
  private withLockedComanda<T>(
    tenantId: string,
    id: string,
    fn: (comanda: Comanda, manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    return this.comandasRepo.manager.transaction(async (manager) => {
      const comanda = await manager.findOne(Comanda, {
        where: { id, tenantId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!comanda) throw new NotFoundException('Comanda não encontrada');
      return fn(comanda, manager);
    });
  }

  private async nextNumero(tenantId: string): Promise<number> {
    const last = await this.comandasRepo.findOne({
      where: { tenantId },
      order: { numero: 'DESC' },
    });
    return (last?.numero ?? 0) + 1;
  }

  private modalidadeOf(comanda: Comanda): 'avulsa' | 'cpf' | 'qr' | 'pulseira' {
    if (!comanda.cardId && !comanda.customerId) return 'avulsa';
    if (isVirtualVisitUid(comanda.card?.uidNfc)) return 'cpf';
    if (comanda.cardId) return 'pulseira';
    return 'cpf';
  }

  private serialize(comanda: Comanda) {
    const totalPago = Number(comanda.totalPago);
    const total = Number(comanda.total);
    const modalidade = this.modalidadeOf(comanda);
    const token = comanda.cardToken ?? comanda.card?.sessionToken ?? null;
    return {
      id: comanda.id,
      numero: comanda.numero,
      status: comanda.status,
      card_id: comanda.cardId,
      card_uid: comanda.card?.uidNfc ?? null,
      card_token: token,
      qr_code: token ? qrPayload(token) : null,
      customer_id: comanda.customerId ?? comanda.card?.customerId ?? null,
      modalidade,
      exige_saida: modalidade !== 'avulsa',
      cliente_nome:
        comanda.card?.clienteNome ??
        comanda.customer?.nome ??
        (comanda.cardId ? null : comanda.customerId ? null : 'Venda avulsa'),
      cliente_cpf: comanda.card?.customer?.cpf ?? comanda.customer?.cpf ?? null,
      cliente_telefone:
        comanda.card?.customer?.telefone ?? comanda.customer?.telefone ?? null,
      event_id: comanda.eventId,
      subtotal: Number(comanda.subtotal),
      desconto: Number(comanda.desconto),
      total,
      total_pago: totalPago,
      restante: Math.max(0, Number((total - totalPago).toFixed(2))),
      observacao: comanda.observacao,
      criado_em: comanda.criadoEm,
      fechada_em: comanda.fechadaEm,
      paga_em: comanda.pagaEm,
      itens: (comanda.items || []).map((item) => ({
        id: item.id,
        produto_id: item.produtoId,
        nome: item.nome,
        qtd: item.qtd,
        preco_unit: Number(item.precoUnit),
        total: Number(item.total),
        observacao: item.observacao,
        criado_em: item.criadoEm,
      })),
      pagamentos: (comanda.payments || []).map((p) => ({
        id: p.id,
        forma: p.forma,
        valor: Number(p.valor),
        status: p.status,
        gateway: p.gateway,
        referencia_externa: p.referenciaExterna,
        criado_em: p.criadoEm,
      })),
    };
  }

  async findOne(tenantId: string, id: string) {
    const comanda = await this.comandasRepo.findOne({
      where: { id, tenantId },
      relations: {
        items: true,
        payments: true,
        card: { customer: true },
        customer: true,
      },
    });
    if (!comanda) throw new NotFoundException('Comanda não encontrada');
    if (comanda.items) {
      comanda.items.sort(
        (a, b) => new Date(a.criadoEm).getTime() - new Date(b.criadoEm).getTime(),
      );
    }
    return this.serialize(comanda);
  }

  async listOpen(tenantId: string) {
    const list = await this.comandasRepo.find({
      where: {
        tenantId,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      relations: { items: true, payments: true, card: true, customer: true },
      order: { atualizadoEm: 'DESC' },
    });
    return list.map((c) => this.serialize(c));
  }

  async getOpenByCard(tenantId: string, cardId: string) {
    return this.comandasRepo.findOne({
      where: {
        tenantId,
        cardId,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      relations: { items: true, payments: true, card: true },
      order: { atualizadoEm: 'DESC' },
    });
  }

  /** Aproximação NFC: localiza cartão e abre/retorna comanda ativa */
  async nfcTap(tenantId: string, dto: NfcTapDto, operadorId?: string) {
    const card = await this.cardsService.findByUid(tenantId, dto.uid_nfc);
    if (card.status !== CardStatus.ACTIVE) {
      throw new BadRequestException('Cartão bloqueado ou inativo');
    }

    let comanda = await this.getOpenByCard(tenantId, card.id);
    let created = false;

    if (!comanda) {
      comanda = await this.openComanda(tenantId, card, dto.event_id, operadorId);
      created = true;
    }

    const saldo = await this.cardsService.getAvailableBalance(card);
    const serialized = await this.findOne(tenantId, comanda.id);

    await this.integrations.emitEvent(tenantId, 'comanda.nfc_tap', {
      card_uid: card.uidNfc,
      comanda_id: comanda.id,
      created,
    });

    return {
      acao: created ? 'comanda_aberta' : 'comanda_existente',
      cartao: {
        uid: card.uidNfc,
        nome: card.clienteNome,
        status: card.status,
        saldo_disponivel: saldo,
        session_token: card.sessionToken,
        customer_id: card.customerId,
      },
      comanda: serialized,
      formas_pagamento: Object.values(PaymentMethod),
    };
  }

  /** Abre a comanda pelo QR da visita (token) ou pelo UID impresso no cartão. */
  async openByQr(tenantId: string, dto: OpenQrDto, operadorId?: string) {
    const raw = dto.codigo.trim();
    if (!raw) {
      throw new BadRequestException('Informe o QR Code');
    }

    const token = raw.toUpperCase().startsWith('PDVQR:')
      ? raw.slice(6).trim()
      : raw;

    let uid: string | null = null;
    try {
      const byToken = await this.cardsService.findBySessionToken(tenantId, token);
      uid = byToken.uidNfc;
    } catch {
      uid = null;
    }

    if (!uid) {
      const card = await this.cardsService.findByUid(tenantId, raw);
      uid = card.uidNfc;
    }

    const tap = await this.nfcTap(
      tenantId,
      { uid_nfc: uid, event_id: dto.event_id },
      operadorId,
    );
    return { ...tap, acao: tap.acao === 'comanda_aberta' ? 'venda_qr_aberta' : tap.acao };
  }

  /** Comanda identificada só pelo CPF/cadastro, sem cartão. */
  async openForCustomer(
    tenantId: string,
    customer: { id: string; nome: string },
    eventId: string | undefined,
    operadorId?: string,
  ) {
    const event = eventId
      ? await this.eventsService.findOne(tenantId, eventId)
      : await this.eventsService.ensureDefaultEvent(tenantId);

    const open = await this.comandasRepo.findOne({
      where: {
        tenantId,
        customerId: customer.id,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      order: { atualizadoEm: 'DESC' },
    });
    if (open && !open.cardId) {
      return this.findOne(tenantId, open.id);
    }

    const numero = await this.nextNumero(tenantId);
    const saved = await this.comandasRepo.save(
      this.comandasRepo.create({
        tenantId,
        cardId: null,
        customerId: customer.id,
        cardToken: null,
        eventId: event.id,
        numero,
        status: ComandaStatus.OPEN,
        subtotal: 0,
        desconto: 0,
        total: 0,
        totalPago: 0,
        abertaPor: operadorId ?? null,
      }),
    );

    await this.integrations.emitEvent(tenantId, 'comanda.opened', {
      comanda_id: saved.id,
      customer_id: customer.id,
      modalidade: 'cpf',
      numero: saved.numero,
    });

    return this.findOne(tenantId, saved.id);
  }

  /** Venda de balcão sem pulseira, CPF ou cadastro. */
  async openWalkIn(
    tenantId: string,
    dto: OpenWalkInDto,
    operadorId?: string,
  ) {
    const event = dto.event_id
      ? await this.eventsService.findOne(tenantId, dto.event_id)
      : await this.eventsService.ensureDefaultEvent(tenantId);

    const numero = await this.nextNumero(tenantId);
    const saved = await this.comandasRepo.save(
      this.comandasRepo.create({
        tenantId,
        cardId: null,
        customerId: null,
        cardToken: null,
        eventId: event.id,
        numero,
        status: ComandaStatus.OPEN,
        subtotal: 0,
        desconto: 0,
        total: 0,
        totalPago: 0,
        abertaPor: operadorId ?? null,
      }),
    );

    await this.integrations.emitEvent(tenantId, 'comanda.opened', {
      comanda_id: saved.id,
      modalidade: 'avulsa',
      numero: saved.numero,
    });

    return {
      acao: 'venda_avulsa_aberta',
      cartao: null,
      comanda: await this.findOne(tenantId, saved.id),
      formas_pagamento: Object.values(PaymentMethod).filter(
        (forma) => forma !== PaymentMethod.SALDO_PULSEIRA,
      ),
    };
  }

  private async openComanda(
    tenantId: string,
    card: {
      id: string;
      eventId: string;
      uidNfc: string;
      customerId?: string | null;
      sessionToken?: string | null;
    },
    eventId?: string,
    operadorId?: string,
  ) {
    const numero = await this.nextNumero(tenantId);
    const comanda = this.comandasRepo.create({
      tenantId,
      cardId: card.id,
      customerId: card.customerId ?? null,
      cardToken: card.sessionToken ?? null,
      eventId: eventId ?? card.eventId ?? null,
      numero,
      status: ComandaStatus.OPEN,
      subtotal: 0,
      desconto: 0,
      total: 0,
      totalPago: 0,
      abertaPor: operadorId ?? null,
    });
    const saved = await this.comandasRepo.save(comanda);
    await this.integrations.emitEvent(tenantId, 'comanda.opened', {
      comanda_id: saved.id,
      card_uid: card.uidNfc,
      numero: saved.numero,
    });
    return saved;
  }

  async addItems(
    tenantId: string,
    comandaId: string,
    dto: AddComandaItemsDto,
  ) {
    await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status !== ComandaStatus.OPEN) {
        throw new BadRequestException(
          'Só é possível adicionar itens em comanda aberta. Reabra após o pagamento.',
        );
      }

      const itens = await manager.find(ComandaItem, {
        where: { comandaId: comanda.id },
      });
      for (const input of dto.itens) {
        const product = await manager.findOne(Product, {
          where: { id: input.produto_id, tenantId, ativo: true },
        });
        if (!product) {
          throw new BadRequestException(`Produto ${input.produto_id} inválido`);
        }

        const existing = itens.find(
          (i) => i.produtoId === product.id && !i.observacao && !input.observacao,
        );

        if (existing) {
          existing.qtd += input.qtd;
          const quote = await this.promotions.quoteLine(
            tenantId,
            product,
            existing.qtd,
            manager,
          );
          existing.precoUnit = quote.precoUnit;
          existing.total = quote.total;
          await manager.save(existing);
        } else {
          const quote = await this.promotions.quoteLine(
            tenantId,
            product,
            input.qtd,
            manager,
          );
          const item = this.itemsRepo.create({
            comandaId: comanda.id,
            produtoId: product.id,
            nome: product.nome,
            qtd: input.qtd,
            precoUnit: quote.precoUnit,
            total: quote.total,
            observacao: input.observacao ?? null,
          });
          itens.push(await manager.save(item));
        }
      }

      await this.recalcTotals(comanda, manager);
    });

    const result = await this.findOne(tenantId, comandaId);
    await this.integrations.emitEvent(tenantId, 'comanda.items_added', {
      comanda_id: comandaId,
      itens: dto.itens,
      total: result.total,
    });
    return result;
  }

  async updateItemQty(
    tenantId: string,
    comandaId: string,
    itemId: string,
    qtd: number,
  ) {
    const nextQty = Math.floor(Number(qtd));
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      throw new BadRequestException('Quantidade inválida');
    }
    if (nextQty === 0) {
      return this.removeItem(tenantId, comandaId, itemId);
    }

    await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status !== ComandaStatus.OPEN) {
        throw new BadRequestException('Comanda não está aberta');
      }
      const item = await manager.findOne(ComandaItem, {
        where: { id: itemId, comandaId },
      });
      if (!item) throw new NotFoundException('Item não encontrado');

      const product = await manager.findOne(Product, {
        where: { id: item.produtoId, tenantId },
      });
      if (product) {
        const quote = await this.promotions.quoteLine(
          tenantId,
          product,
          nextQty,
          manager,
        );
        item.precoUnit = quote.precoUnit;
        item.total = quote.total;
      } else {
        item.total = Number(item.precoUnit) * nextQty;
      }
      item.qtd = nextQty;
      await manager.save(item);
      await this.recalcTotals(comanda, manager);
    });
    return this.findOne(tenantId, comandaId);
  }

  async removeItem(tenantId: string, comandaId: string, itemId: string) {
    await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status !== ComandaStatus.OPEN) {
        throw new BadRequestException('Comanda não está aberta');
      }

      const item = await manager.findOne(ComandaItem, {
        where: { id: itemId, comandaId },
      });
      if (!item) throw new NotFoundException('Item não encontrado');
      await manager.remove(item);
      await this.recalcTotals(comanda, manager);
    });

    return this.findOne(tenantId, comandaId);
  }

  private async recalcTotals(comanda: Comanda, manager: EntityManager) {
    const itens = await manager.find(ComandaItem, {
      where: { comandaId: comanda.id },
    });
    const subtotal = itens.reduce((sum, i) => sum + Number(i.total), 0);
    await manager.update(Comanda, comanda.id, {
      subtotal,
      total: Math.max(0, subtotal - Number(comanda.desconto)),
    });
  }

  /** Solicita fechamento — comanda fica pendente de pagamento e não aceita mais itens */
  async close(
    tenantId: string,
    comandaId: string,
    dto: CloseComandaDto,
    operadorId?: string,
    actorRole?: string,
  ) {
    const descontoAnterior = await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status !== ComandaStatus.OPEN) {
        throw new BadRequestException('Comanda já foi fechada ou paga');
      }
      const itens = await manager.countBy(ComandaItem, {
        comandaId: comanda.id,
      });
      if (!itens) {
        throw new BadRequestException('Comanda sem itens');
      }

      const descontoAtual = Number(comanda.desconto);
      const mudouDesconto =
        dto.desconto != null && Number(dto.desconto) !== descontoAtual;
      if (mudouDesconto) {
        if (!can(actorRole, 'refund.approve')) {
          throw new ForbiddenException('Desconto exige aprovação de supervisor');
        }
        if (Number(dto.desconto) > Number(comanda.subtotal)) {
          throw new BadRequestException('Desconto não pode ser maior que o subtotal');
        }
      }

      comanda.desconto = dto.desconto ?? descontoAtual;
      comanda.total = Math.max(0, Number(comanda.subtotal) - Number(comanda.desconto));
      comanda.status = ComandaStatus.PENDING_PAYMENT;
      comanda.fechadaEm = new Date();
      comanda.fechadaPor = operadorId ?? null;
      comanda.observacao = dto.observacao ?? comanda.observacao;
      await manager.save(comanda);
      return mudouDesconto ? descontoAtual : null;
    });

    // Fora da trava: a auditoria usa outra conexão
    if (descontoAnterior !== null) {
      await this.audit.log({
        tenantId,
        actorUserId: operadorId,
        acao: 'comanda.desconto',
        entidadeTipo: 'comanda',
        entidadeId: comandaId,
        antes: { desconto: descontoAnterior },
        depois: { desconto: Number(dto.desconto) },
      });
    }

    const result = await this.findOne(tenantId, comandaId);
    await this.integrations.emitEvent(tenantId, 'comanda.closed', {
      comanda_id: comandaId,
      total: result.total,
    });
    return result;
  }

  /** Reabre comanda pendente de pagamento para adicionar mais itens */
  async reopen(tenantId: string, comandaId: string) {
    await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status !== ComandaStatus.PENDING_PAYMENT) {
        throw new BadRequestException('Só é possível reabrir comanda aguardando pagamento');
      }
      if (Number(comanda.totalPago) > 0) {
        throw new BadRequestException('Já houve pagamento parcial — não é possível reabrir');
      }
      comanda.status = ComandaStatus.OPEN;
      comanda.fechadaEm = null;
      comanda.fechadaPor = null;
      await manager.save(comanda);
    });

    return this.findOne(tenantId, comandaId);
  }

  /** Pagamento — só libera o cartão para nova comanda após quitação total */
  async pay(
    tenantId: string,
    comandaId: string,
    dto: PayComandaDto,
    operadorId?: string,
    opts?: { fromIntent?: boolean; actorRole?: string },
  ) {
    const desfecho = await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (
        comanda.status !== ComandaStatus.PENDING_PAYMENT &&
        comanda.status !== ComandaStatus.OPEN
      ) {
        throw new BadRequestException('Comanda não está disponível para pagamento');
      }
      const itens = await manager.find(ComandaItem, {
        where: { comandaId: comanda.id },
      });
      if (comanda.status === ComandaStatus.OPEN) {
        if (!itens.length) {
          throw new BadRequestException('Comanda sem itens');
        }
        await manager.update(
          Comanda,
          { id: comanda.id },
          {
            status: ComandaStatus.PENDING_PAYMENT,
            fechadaEm: new Date(),
            fechadaPor: operadorId ?? null,
          },
        );
        comanda.status = ComandaStatus.PENDING_PAYMENT;
      }

      // Recalcula a partir dos pagamentos já confirmados (evita inconsistência)
      const pagosAnteriores = await manager.find(ComandaPayment, {
        where: { comandaId: comanda.id, status: PaymentStatus.CONFIRMED },
      });
      const jaPago = pagosAnteriores.reduce((s, p) => s + Number(p.valor), 0);
      const total = Number(comanda.total);
      const restanteAntes = Number((total - jaPago).toFixed(2));
      const pagamentosNovos = dto.pagamentos.filter((pag) => {
        if (!pag.referencia_externa) return true;
        return !pagosAnteriores.some(
          (p) => p.referenciaExterna === pag.referencia_externa,
        );
      });
      const somaPagamentos = pagamentosNovos.reduce((s, p) => s + Number(p.valor), 0);

      if (restanteAntes <= 0) {
        await manager.update(
          Comanda,
          { id: comanda.id },
          { totalPago: total, status: ComandaStatus.PAID, pagaEm: new Date() },
        );
        return 'ja_quitada' as const;
      }

      if (!pagamentosNovos.length) return 'repetido' as const;

      if (somaPagamentos <= 0) {
        throw new BadRequestException('Informe ao menos um pagamento');
      }
      if (somaPagamentos > restanteAntes + 0.009) {
        throw new BadRequestException(
          `Valor dos pagamentos (R$ ${somaPagamentos.toFixed(2)}) excede o restante (R$ ${restanteAntes.toFixed(2)})`,
        );
      }

      const electronic = new Set([
        PaymentMethod.PIX,
        PaymentMethod.CREDITO,
        PaymentMethod.DEBITO,
      ]);
      if (!opts?.fromIntent) {
        for (const pag of pagamentosNovos) {
          if (electronic.has(pag.forma)) {
            throw new BadRequestException(
              'PIX e cartão devem ser confirmados pelo fluxo da maquininha',
            );
          }
          if (pag.forma === PaymentMethod.CORTESIA && !can(opts?.actorRole, 'refund.approve')) {
            throw new ForbiddenException('Cortesia exige aprovação de supervisor');
          }
        }
      }

      for (const pag of pagamentosNovos) {
        if (pag.forma === PaymentMethod.SALDO_PULSEIRA) {
          // Sem esta checagem, o id nulo é ignorado no filtro e viria outro cartão
          if (!comanda.cardId) {
            throw new BadRequestException(
              'Esta venda não tem pulseira. Escolha outra forma de pagamento.',
            );
          }
          const card = await manager.findOneBy(Card, { id: comanda.cardId });
          if (!card) {
            throw new BadRequestException('Cartão da comanda não encontrado');
          }
          const disponivel = await this.cardsService.getAvailableBalance(
            card,
            manager,
          );
          if (disponivel < pag.valor) {
            throw new BadRequestException(
              `Saldo da pulseira insuficiente (R$ ${disponivel.toFixed(2)})`,
            );
          }
          const reserve = await this.cardsService.reserve(tenantId, card.uidNfc, {
            valor: pag.valor,
            transacao_id: uuidv4(),
            pdv_id: 'comanda',
          }, manager);
          await this.cardsService.confirm(tenantId, card.uidNfc, {
            reserva_id: reserve.reserva_id,
            itens: itens.map((i) => ({
              produto_id: i.produtoId,
              qtd: i.qtd,
              preco_unit: Number(i.precoUnit),
            })),
            pdv_id: 'comanda',
          }, manager);
        }
      }

      for (const pag of pagamentosNovos) {
        await manager.save(
          this.paymentsRepo.create({
            comandaId: comanda.id,
            forma: pag.forma,
            valor: pag.valor,
            status: PaymentStatus.CONFIRMED,
            referenciaExterna: pag.referencia_externa ?? null,
            gateway: pag.gateway ?? String(pag.forma),
            operadorId: operadorId ?? null,
          }),
        );
      }

      const novoTotalPago = Number((jaPago + somaPagamentos).toFixed(2));
      const pagoTotal = novoTotalPago >= total - 0.009;

      await manager.update(
        Comanda,
        { id: comanda.id },
        {
          totalPago: pagoTotal ? total : novoTotalPago,
          status: pagoTotal ? ComandaStatus.PAID : ComandaStatus.PENDING_PAYMENT,
          pagaEm: pagoTotal ? new Date() : null,
        },
      );
      return 'registrado' as const;
    });

    const result = await this.findOne(tenantId, comandaId);
    if (desfecho === 'repetido') return result;

    const visitaVirtual = isVirtualVisitUid(result.card_uid);
    if (desfecho === 'ja_quitada') {
      return {
        ...result,
        liberado_para_nova_comanda: true,
        mensagem: !result.card_id
          ? 'Venda avulsa já estava paga.'
          : visitaVirtual
            ? 'Comanda já estava quitada. Encerre a visita na saída.'
            : 'Comanda já estava quitada. Cartão liberado para nova comanda.',
      };
    }
    try {
      await this.integrations.emitEvent(tenantId, 'comanda.payment', {
        comanda_id: comandaId,
        status: result.status,
        total_pago: result.total_pago,
        restante: result.restante,
        pagamentos: dto.pagamentos,
      });

      if (result.status === 'paid') {
        await this.integrations.emitEvent(tenantId, 'comanda.paid', {
          comanda_id: comandaId,
          card_uid: result.card_uid,
          total: result.total,
        });
      }
    } catch {
      // webhooks não devem falhar o pagamento
    }

    return {
      ...result,
      liberado_para_nova_comanda: result.status === 'paid',
      mensagem:
        result.status === 'paid'
          ? !result.card_id
            ? 'Venda avulsa paga.'
            : visitaVirtual
              ? 'Comanda paga. Encerre a visita na saída com CPF ou QR Code.'
              : 'Comanda paga. Cartão liberado para nova comanda.'
          : `Pagamento parcial registrado. Restante: R$ ${result.restante.toFixed(2)}`,
    };
  }

  async cancel(tenantId: string, comandaId: string) {
    await this.withLockedComanda(tenantId, comandaId, async (comanda, manager) => {
      if (comanda.status === ComandaStatus.PAID) {
        throw new BadRequestException('Não é possível cancelar comanda paga');
      }
      const pagos = await manager.countBy(ComandaPayment, {
        comandaId: comanda.id,
        status: PaymentStatus.CONFIRMED,
      });
      if (pagos) {
        throw new BadRequestException('Há pagamentos confirmados — estorne antes de cancelar');
      }
      comanda.status = ComandaStatus.CANCELLED;
      await manager.save(comanda);
    });

    await this.integrations.emitEvent(tenantId, 'comanda.cancelled', {
      comanda_id: comandaId,
    });
    return this.findOne(tenantId, comandaId);
  }

  paymentMethods() {
    return [
      { id: PaymentMethod.DINHEIRO, label: 'Dinheiro' },
      { id: PaymentMethod.PIX, label: 'PIX' },
      { id: PaymentMethod.CREDITO, label: 'Cartão de Crédito' },
      { id: PaymentMethod.DEBITO, label: 'Cartão de Débito' },
      { id: PaymentMethod.SALDO_PULSEIRA, label: 'Saldo da Pulseira' },
      { id: PaymentMethod.CORTESIA, label: 'Cortesia' },
      { id: PaymentMethod.OUTRO, label: 'Outro' },
    ];
  }
}
