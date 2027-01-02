import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { In, IsNull, Repository } from 'typeorm';
import {
  Card,
  CardStatus,
  Comanda,
  ComandaStatus,
  Customer,
  ExitRelease,
  ExitStatus,
} from '../database/entities';
import { CardsService } from '../cards/cards.service';
import {
  extractQrToken,
  isVirtualVisitUid,
  onlyDigits,
  virtualVisitUid,
} from '../common/visit-media';

@Injectable()
export class ExitService {
  constructor(
    @InjectRepository(ExitRelease)
    private readonly exitsRepo: Repository<ExitRelease>,
    @InjectRepository(Comanda)
    private readonly comandasRepo: Repository<Comanda>,
    @InjectRepository(Card)
    private readonly cardsRepo: Repository<Card>,
    @InjectRepository(Customer)
    private readonly customersRepo: Repository<Customer>,
    private readonly cardsService: CardsService,
  ) {}

  /**
   * Identifica a visita por NFC, QR da entrada ou CPF.
   * O APK Cielo continua enviando o valor no campo uid_nfc.
   */
  async resolveVisitCard(tenantId: string, raw: string): Promise<Card> {
    const codigo = raw.trim();
    if (!codigo) {
      throw new BadRequestException('Informe o cartão NFC, o QR Code ou o CPF');
    }

    const qrToken = extractQrToken(codigo);
    if (qrToken) {
      try {
        return await this.cardsService.findBySessionToken(tenantId, qrToken);
      } catch {
        throw new NotFoundException('QR Code não encontrado ou visita encerrada');
      }
    }

    const digits = onlyDigits(codigo);
    const looksLikeCpf =
      digits.length === 11 &&
      (digits === codigo.replace(/\D/g, '') || /^[\d.\-\s]+$/.test(codigo));
    if (looksLikeCpf || /^CPF\d{11}$/i.test(codigo.replace(/:/g, ''))) {
      const cpf = digits.length === 11 ? digits : codigo.replace(/\D/g, '');
      return this.findOrAttachCustomerVisit(tenantId, cpf);
    }

    try {
      return await this.cardsService.findByUid(tenantId, codigo);
    } catch {
      try {
        return await this.cardsService.findBySessionToken(tenantId, codigo);
      } catch {
        throw new NotFoundException(
          'Visita não encontrada. Use o cartão NFC, o QR Code ou o CPF.',
        );
      }
    }
  }

  private async findOrAttachCustomerVisit(tenantId: string, cpf: string) {
    if (cpf.length !== 11) {
      throw new BadRequestException('CPF inválido');
    }
    const customer = await this.customersRepo.findOne({
      where: { tenantId, cpf },
    });
    if (!customer) {
      throw new NotFoundException('Cliente não encontrado para este CPF');
    }

    const activeCards = await this.cardsRepo.find({
      where: { tenantId, customerId: customer.id, status: CardStatus.ACTIVE },
    });
    const physical = activeCards.find((card) => !isVirtualVisitUid(card.uidNfc));
    let card: Card | null = physical ?? activeCards[0] ?? null;

    if (!card) {
      const virtualUid = virtualVisitUid(cpf);
      const existingVirtual = await this.cardsRepo.findOne({
        where: { tenantId, uidNfc: virtualUid },
      });
      if (existingVirtual) {
        existingVirtual.customerId = customer.id;
        existingVirtual.clienteNome = customer.nome;
        existingVirtual.status = CardStatus.ACTIVE;
        if (!existingVirtual.sessionToken) {
          existingVirtual.sessionToken = randomBytes(24).toString('hex');
        }
        await this.cardsRepo.update(existingVirtual.id, {
          customerId: existingVirtual.customerId,
          clienteNome: existingVirtual.clienteNome,
          status: existingVirtual.status,
          sessionToken: existingVirtual.sessionToken,
        });
        card = existingVirtual;
      }
    }

    if (!card) {
      throw new NotFoundException(
        'Não há visita aberta para este CPF. Faça o check-in na entrada.',
      );
    }

    await this.comandasRepo.update(
      {
        tenantId,
        customerId: customer.id,
        cardId: IsNull(),
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      { cardId: card.id, customerId: customer.id },
    );

    return card;
  }

  async check(tenantId: string, identificador: string) {
    const card = await this.resolveVisitCard(tenantId, identificador);

    const openOrPending = await this.comandasRepo.find({
      where: {
        tenantId,
        cardId: card.id,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      relations: { items: true, payments: true },
      order: { criadoEm: 'DESC' },
    });

    const relevantPending = openOrPending.filter((c) => {
      if (c.status === ComandaStatus.PENDING_PAYMENT) {
        return Math.max(0, Number(c.total) - Number(c.totalPago)) > 0.009;
      }
      return Number(c.total) > 0.009 || (c.items?.length ?? 0) > 0;
    });

    const paidComandas = await this.comandasRepo.find({
      where: { tenantId, cardId: card.id, status: ComandaStatus.PAID },
    });

    const totalConsumido = paidComandas.reduce((s, c) => s + Number(c.total), 0);
    const pendencia = relevantPending.reduce((s, c) => {
      if (c.status === ComandaStatus.OPEN) return s + Number(c.total);
      return s + Math.max(0, Number(c.total) - Number(c.totalPago));
    }, 0);

    const lastExit = await this.exitsRepo.findOne({
      where: {
        tenantId,
        cardId: card.id,
        status: In([ExitStatus.RELEASED, ExitStatus.FORCED]),
      },
      order: { liberadoEm: 'DESC' },
    });

    const hasDebt = pendencia > 0.009 || relevantPending.length > 0;
    const alreadyExited = card.status === CardStatus.EXITED;
    const virtual = isVirtualVisitUid(card.uidNfc);

    let decisao: 'liberar' | 'bloquear' | 'ja_liberado' = 'liberar';
    let mensagem = virtual
      ? 'Conta quitada. Pode liberar a saída do cliente.'
      : 'Conta quitada. Pode liberar a saída e recolher o cartão.';

    if (alreadyExited && !hasDebt) {
      decisao = 'ja_liberado';
      mensagem = 'Esta visita já foi liberada na saída.';
    } else if (hasDebt) {
      decisao = 'bloquear';
      const abertas = relevantPending.filter((c) => c.status === ComandaStatus.OPEN).length;
      const pendentes = relevantPending.filter(
        (c) => c.status === ComandaStatus.PENDING_PAYMENT,
      ).length;
      mensagem = `NÃO LIBERAR — há pendência de R$ ${pendencia.toFixed(2)}.`;
      if (abertas) mensagem += ` ${abertas} comanda(s) ainda aberta(s).`;
      if (pendentes) mensagem += ` ${pendentes} aguardando pagamento.`;
      mensagem += ' Oriente o cliente a pagar no caixa antes de sair.';
    }

    return {
      decisao,
      pode_liberar: decisao === 'liberar',
      mensagem,
      cartao: {
        id: card.id,
        uid: card.uidNfc,
        nome: card.clienteNome,
        status: card.status,
        midia: virtual ? 'qr' : 'nfc',
      },
      resumo: {
        total_consumido: totalConsumido,
        pendencia,
        comandas_pagas: paidComandas.length,
        comandas_abertas: relevantPending.filter((c) => c.status === ComandaStatus.OPEN)
          .length,
        comandas_aguardando_pagamento: relevantPending.filter(
          (c) => c.status === ComandaStatus.PENDING_PAYMENT,
        ).length,
      },
      comandas_pendentes: relevantPending.map((c) => ({
        id: c.id,
        numero: c.numero,
        status: c.status,
        total: Number(c.total),
        total_pago: Number(c.totalPago),
        restante: Math.max(0, Number(c.total) - Number(c.totalPago)),
        itens: (c.items || []).map((i) => ({
          nome: i.nome,
          qtd: i.qtd,
          total: Number(i.total),
        })),
      })),
      ultima_liberacao: lastExit
        ? {
            id: lastExit.id,
            liberado_em: lastExit.liberadoEm,
            status: lastExit.status,
          }
        : null,
    };
  }

  async release(
    tenantId: string,
    identificador: string,
    operadorId?: string,
    opts?: { forcar?: boolean; observacao?: string },
  ) {
    const check = await this.check(tenantId, identificador);

    if (check.decisao === 'ja_liberado' && !opts?.forcar) {
      throw new BadRequestException('Visita já foi liberada na saída');
    }

    if (check.decisao === 'bloquear' && !opts?.forcar) {
      throw new BadRequestException(check.mensagem);
    }

    if (opts?.forcar && check.decisao === 'bloquear' && !opts.observacao) {
      throw new BadRequestException(
        'Informe uma observação para liberação forçada com pendência',
      );
    }

    const card = await this.cardsRepo.findOne({ where: { id: check.cartao.id } });
    if (!card) throw new NotFoundException('Visita não encontrada');

    await this.comandasRepo
      .createQueryBuilder()
      .update(Comanda)
      .set({ status: ComandaStatus.CANCELLED })
      .where('tenant_id = :tenantId', { tenantId })
      .andWhere('card_id = :cardId', { cardId: card.id })
      .andWhere('status = :status', { status: ComandaStatus.OPEN })
      .andWhere('total <= :zero', { zero: 0.009 })
      .execute();

    const release = this.exitsRepo.create({
      tenantId,
      cardId: card.id,
      cardUid: card.uidNfc,
      clienteNome: card.clienteNome,
      status: opts?.forcar && check.decisao === 'bloquear' ? ExitStatus.FORCED : ExitStatus.RELEASED,
      totalConsumido: check.resumo.total_consumido,
      comandasPagas: check.resumo.comandas_pagas,
      pendencia: check.resumo.pendencia,
      operadorId: operadorId ?? null,
      observacao: opts?.observacao ?? null,
    });
    const saved = await this.exitsRepo.save(release);

    card.status = CardStatus.EXITED;
    card.sessionToken = null;
    // Sem o saldo: salvar o cartão inteiro regravaria um valor antigo
    await this.cardsRepo.update(card.id, {
      status: card.status,
      sessionToken: card.sessionToken,
    });

    const virtual = isVirtualVisitUid(card.uidNfc);
    return {
      liberado: true,
      status: saved.status,
      mensagem:
        saved.status === ExitStatus.FORCED
          ? 'Saída liberada COM RESSALVA (forçada).'
          : virtual
            ? 'Saída liberada. Visita encerrada.'
            : 'Saída liberada. Recolha o cartão do cliente.',
      liberacao: {
        id: saved.id,
        card_uid: saved.cardUid,
        cliente_nome: saved.clienteNome,
        liberado_em: saved.liberadoEm,
        total_consumido: Number(saved.totalConsumido),
        pendencia: Number(saved.pendencia),
      },
    };
  }

  async listToday(tenantId: string) {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return this.exitsRepo
      .createQueryBuilder('e')
      .where('e.tenantId = :tenantId', { tenantId })
      .andWhere('e.liberadoEm >= :start', { start })
      .orderBy('e.liberadoEm', 'DESC')
      .getMany();
  }

  async listBlocked(tenantId: string) {
    const pending = await this.comandasRepo.find({
      where: {
        tenantId,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      relations: { card: true, items: true, customer: true },
      order: { atualizadoEm: 'DESC' },
    });

    const byVisit = new Map<
      string,
      {
        card_uid: string;
        cliente_nome: string | null;
        pendencia: number;
        comandas: number;
      }
    >();

    for (const c of pending) {
      if (!c.cardId && !c.customerId) continue;

      const restante =
        c.status === ComandaStatus.OPEN
          ? Number(c.total)
          : Math.max(0, Number(c.total) - Number(c.totalPago));
      if (restante <= 0.009 && (c.items?.length ?? 0) === 0) continue;

      const uid =
        c.card?.uidNfc ||
        (c.customer?.cpf ? virtualVisitUid(c.customer.cpf) : null) ||
        c.cardId;
      if (!uid) continue;
      const current = byVisit.get(uid) || {
        card_uid: uid,
        cliente_nome: c.card?.clienteNome ?? c.customer?.nome ?? null,
        pendencia: 0,
        comandas: 0,
      };
      current.pendencia += restante;
      current.comandas += 1;
      byVisit.set(uid, current);
    }

    return Array.from(byVisit.values()).sort((a, b) => b.pendencia - a.pendencia);
  }

  async reactivateCard(tenantId: string, uidNfc: string) {
    const card = await this.resolveVisitCard(tenantId, uidNfc);
    const open = await this.comandasRepo.count({
      where: {
        tenantId,
        cardId: card.id,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
    });
    if (open > 0) {
      throw new BadRequestException('Cartão ainda possui comanda em aberto');
    }
    card.status = CardStatus.ACTIVE;
    // Só o status: salvar o cartão inteiro regravaria um saldo antigo
    await this.cardsRepo.update(card.id, { status: card.status });
    return { uid: card.uidNfc, status: card.status, mensagem: 'Cartão reativado' };
  }
}
