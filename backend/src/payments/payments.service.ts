import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  Comanda,
  ComandaStatus,
  PaymentIntent,
  PaymentIntentChannel,
  PaymentIntentStatus,
  PaymentMethod,
} from '../database/entities';
import { ComandasService } from '../comandas/comandas.service';
import { PixProvider } from './pix.provider';
import { SoftPosProvider } from './softpos.provider';
import {
  ConfirmPaymentDto,
  CreateCardPaymentDto,
  CreatePixPaymentDto,
} from './dto/payment.dto';

@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(PaymentIntent)
    private readonly intentsRepo: Repository<PaymentIntent>,
    @InjectRepository(Comanda)
    private readonly comandasRepo: Repository<Comanda>,
    private readonly comandasService: ComandasService,
    private readonly pix: PixProvider,
    private readonly softpos: SoftPosProvider,
  ) {}

  private serialize(intent: PaymentIntent) {
    return {
      id: intent.id,
      purpose: intent.purpose,
      comanda_id: intent.comandaId,
      card_id: intent.cardId,
      channel: intent.channel,
      forma: intent.forma,
      valor: Number(intent.valor),
      status: intent.status,
      provider: intent.provider,
      provider_ref: intent.providerRef,
      pix_copia_cola: intent.pixCopiaCola,
      qr_payload: intent.qrPayload,
      softpos_instruction: intent.softposInstruction,
      expires_at: intent.expiresAt,
      approved_at: intent.approvedAt,
      criado_em: intent.criadoEm,
      demo_mode: intent.provider === 'demo',
    };
  }

  private async resolveComandaValor(
    tenantId: string,
    comandaId: string,
    valor?: number,
  ) {
    const comanda = await this.comandasRepo.findOne({
      where: { id: comandaId, tenantId },
      relations: { items: true },
    });
    if (!comanda) throw new NotFoundException('Comanda não encontrada');
    if (
      comanda.status !== ComandaStatus.OPEN &&
      comanda.status !== ComandaStatus.PENDING_PAYMENT
    ) {
      throw new BadRequestException('Comanda não está aberta para pagamento');
    }
    if (comanda.status === ComandaStatus.OPEN && !comanda.items?.length) {
      throw new BadRequestException('Comanda sem itens');
    }

    const serialized = await this.comandasService.findOne(tenantId, comandaId);
    const restante = Number(serialized.restante);
    if (restante <= 0) {
      throw new BadRequestException('Comanda já está quitada');
    }

    const amount = valor != null ? Number(valor) : restante;
    if (amount <= 0 || amount > restante + 0.009) {
      throw new BadRequestException(
        `Valor inválido. Restante: R$ ${restante.toFixed(2)}`,
      );
    }

    return { comanda, amount, serialized };
  }

  async createPix(
    tenantId: string,
    dto: CreatePixPaymentDto,
    operadorId?: string,
  ) {
    const { amount } = await this.resolveComandaValor(
      tenantId,
      dto.comanda_id,
      dto.valor,
    );

    const charge = await this.pix.createCharge({
      valor: amount,
      comandaId: dto.comanda_id,
      descricao: `Comanda ${dto.comanda_id}`,
      provider: dto.provider,
    });

    const intent = await this.intentsRepo.save(
      this.intentsRepo.create({
        tenantId,
        comandaId: dto.comanda_id,
        channel: PaymentIntentChannel.PIX,
        forma: PaymentMethod.PIX,
        valor: amount,
        status: PaymentIntentStatus.AWAITING_CUSTOMER,
        provider: charge.provider,
        providerRef: charge.providerRef,
        pixCopiaCola: charge.copiaCola,
        qrPayload: charge.qrPayload,
        expiresAt: charge.expiresAt,
        operadorId: operadorId ?? null,
      }),
    );

    return {
      ...this.serialize(intent),
      mensagem: 'Mostre o QR Code PIX ou copie o código para o cliente pagar no celular',
    };
  }

  async createCardContactless(
    tenantId: string,
    dto: CreateCardPaymentDto,
    operadorId?: string,
  ) {
    if (dto.forma !== PaymentMethod.DEBITO && dto.forma !== PaymentMethod.CREDITO) {
      throw new BadRequestException('Use forma debito ou credito para cartão por aproximação');
    }

    const { amount } = await this.resolveComandaValor(
      tenantId,
      dto.comanda_id,
      dto.valor,
    );

    const session = await this.softpos.createSession({
      valor: amount,
      forma: dto.forma === PaymentMethod.CREDITO ? 'credito' : 'debito',
      comandaId: dto.comanda_id,
      provider: dto.provider,
    });

    const intent = await this.intentsRepo.save(
      this.intentsRepo.create({
        tenantId,
        comandaId: dto.comanda_id,
        channel: PaymentIntentChannel.CARD_CONTACTLESS,
        forma: dto.forma,
        valor: amount,
        status: PaymentIntentStatus.AWAITING_CUSTOMER,
        provider: session.provider,
        providerRef: session.providerRef,
        softposInstruction: session.instruction,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        operadorId: operadorId ?? null,
      }),
    );

    return {
      ...this.serialize(intent),
      softpos_request: session.softposRequest,
      mensagem: session.instruction,
    };
  }

  async getStatus(tenantId: string, id: string) {
    const intent = await this.intentsRepo.findOne({ where: { id, tenantId } });
    if (!intent) throw new NotFoundException('Pagamento não encontrado');

    if (
      intent.status === PaymentIntentStatus.AWAITING_CUSTOMER &&
      intent.expiresAt &&
      intent.expiresAt < new Date()
    ) {
      intent.status = PaymentIntentStatus.EXPIRED;
      await this.intentsRepo.save(intent);
    }

    if (
      intent.status === PaymentIntentStatus.AWAITING_CUSTOMER &&
      intent.provider === 'mercadopago' &&
      intent.providerRef
    ) {
      const remote = await this.softpos.checkMercadoPagoOrder(intent.providerRef);
      if (remote?.paid) {
        return this.confirm(
          tenantId,
          id,
          { provider_ref: remote.paymentId || intent.providerRef },
          intent.operadorId ?? undefined,
        );
      }
    }

    return this.serialize(intent);
  }

  private async respostaJaAprovado(tenantId: string, intent: PaymentIntent) {
    return {
      ...this.serialize(intent),
      mensagem: 'Pagamento já estava aprovado',
      comanda:
        intent.purpose === 'comanda' && intent.comandaId
          ? await this.comandasService.findOne(tenantId, intent.comandaId)
          : null,
    };
  }

  /** Confirma intenção (webhook do PSP, SoftPOS SDK ou simulação demo) */
  async confirm(
    tenantId: string,
    id: string,
    dto: ConfirmPaymentDto,
    operadorId?: string,
  ) {
    const intent = await this.intentsRepo.findOne({ where: { id, tenantId } });
    if (!intent) throw new NotFoundException('Pagamento não encontrado');

    if (intent.status === PaymentIntentStatus.APPROVED) {
      return this.respostaJaAprovado(tenantId, intent);
    }

    if (
      intent.status !== PaymentIntentStatus.PENDING &&
      intent.status !== PaymentIntentStatus.AWAITING_CUSTOMER
    ) {
      throw new BadRequestException(`Pagamento em status ${intent.status}`);
    }

    if (intent.expiresAt && intent.expiresAt < new Date()) {
      intent.status = PaymentIntentStatus.EXPIRED;
      await this.intentsRepo.save(intent);
      throw new BadRequestException('Pagamento expirado — gere um novo');
    }

    const proof = (
      dto.softpos_transaction_id ||
      dto.provider_ref ||
      ''
    ).trim();
    if (dto.provider_ref) intent.providerRef = dto.provider_ref;
    if (dto.softpos_transaction_id) {
      intent.providerRef = dto.softpos_transaction_id;
    }

    const onDevicePix =
      intent.channel === PaymentIntentChannel.PIX &&
      ['cielo', 'getnet', 'pagbank'].includes(intent.provider);

    if (intent.provider !== 'demo' && !proof && !onDevicePix) {
      throw new BadRequestException(
        'Confirmação exige comprovante da maquininha ou do PSP (softpos_transaction_id)',
      );
    }

    intent.status = PaymentIntentStatus.APPROVED;
    intent.approvedAt = new Date();
    // Só a primeira confirmação aprova (webhook e consulta podem chegar juntos)
    const claimed = await this.intentsRepo.update(
      {
        id: intent.id,
        status: In([
          PaymentIntentStatus.PENDING,
          PaymentIntentStatus.AWAITING_CUSTOMER,
        ]),
      },
      {
        status: intent.status,
        approvedAt: intent.approvedAt,
        providerRef: intent.providerRef,
      },
    );
    if (!claimed.affected) {
      const atual = await this.intentsRepo.findOneByOrFail({ id: intent.id });
      if (atual.status !== PaymentIntentStatus.APPROVED) {
        throw new BadRequestException(`Pagamento em status ${atual.status}`);
      }
      return this.respostaJaAprovado(tenantId, atual);
    }

    if (intent.purpose === 'recharge' || !intent.comandaId) {
      return {
        ...this.serialize(intent),
        mensagem: 'Pagamento aprovado — confirme a recarga na pulseira',
        comanda: null,
      };
    }

    const comanda = await this.comandasService.pay(
      tenantId,
      intent.comandaId,
      {
        pagamentos: [
          {
            forma: intent.forma,
            valor: Number(intent.valor),
            referencia_externa: intent.providerRef ?? intent.id,
            gateway: `${intent.provider}:${intent.channel}`,
          },
        ],
      },
      operadorId ?? intent.operadorId ?? undefined,
      { fromIntent: true },
    );

    return {
      ...this.serialize(intent),
      mensagem: 'Pagamento aprovado e comanda atualizada',
      comanda,
    };
  }

  async cancel(tenantId: string, id: string) {
    const intent = await this.intentsRepo.findOne({ where: { id, tenantId } });
    if (!intent) throw new NotFoundException('Pagamento não encontrado');
    if (intent.status === PaymentIntentStatus.APPROVED) {
      throw new BadRequestException('Não é possível cancelar pagamento aprovado');
    }
    if (intent.provider === 'mercadopago' && intent.providerRef) {
      await this.softpos.cancelMercadoPagoOrder(intent.providerRef);
    }
    intent.status = PaymentIntentStatus.CANCELLED;
    await this.intentsRepo.save(intent);
    return this.serialize(intent);
  }

  providers() {
    return {
      strategy: 'smartpos',
      description:
        'PDV na maquininha: cartão NFC, QR, CPF ou venda avulsa + PIX/débito/crédito no terminal (Cielo, Getnet, Mercado Pago ou PagBank).',
      pix: { provider: this.pix.mode },
      softpos: { provider: this.softpos.mode },
      channels: ['pix', 'card_contactless', 'terminal'],
      terminals: {
        cielo: {
          name: 'Cielo Smart',
          integration: 'deep_link',
          docs: 'https://docs.cielo.com.br/cielo-smart/docs/integracao-via-deep-link',
          flavor: 'cielo',
          /** SOFTPOS_PROVIDER=cielo — sessões NÃO dependem de CIELO_* no backend. */
          ready: this.softpos.cieloReady,
          credentials_on_backend: this.softpos.cieloCredentialsConfigured,
          note:
            'Pagamento on-device (LIO): compile o APK flavor cielo com o mesmo CIELO_CLIENT_ID/ACCESS_TOKEN. CIELO_* no backend preenche softpos_request.cielo e é opcional.',
        },
        mercadopago: {
          name: 'Mercado Pago Point',
          integration: 'point_smartapp',
          docs: 'https://www.mercadopago.com.br/developers/pt/docs/mp-point/overview',
          flavor: 'mercadopago',
          ready: this.softpos.mercadoPagoReady,
        },
        pagbank: {
          name: 'PagBank SmartPOS',
          integration: 'plugpag',
          ready: this.softpos.mode === 'pagbank',
        },
        getnet: {
          name: 'Getnet Get Smart',
          integration: 'deep_link',
          docs: 'https://getstore.getnet.com.br/docs/integracao-pagamento/pagamento-deeplink/',
          flavor: 'getnet',
          ready: this.softpos.mode === 'getnet',
          note:
            'Pagamento on-device: APK flavor getnet dispara getnet://pagamento/v3/payment. PIX só pelo app de pagamento Getnet.',
        },
      },
    };
  }
}
