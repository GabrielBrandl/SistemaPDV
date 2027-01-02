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
  Event,
} from '../database/entities';
import { CardsService } from '../cards/cards.service';
import { ComandasService } from '../comandas/comandas.service';
import { EventsService } from '../events/events.service';
import { SupabaseCustomersService } from './supabase-customers.service';
import {
  CheckinCustomerDto,
  LookupMidiaDto,
  RegisterCustomerDto,
} from './dto/customer.dto';
import {
  isVirtualVisitUid,
  qrPayload,
  virtualVisitUid,
} from '../common/visit-media';

@Injectable()
export class CustomersService {
  constructor(
    @InjectRepository(Customer)
    private readonly customersRepo: Repository<Customer>,
    @InjectRepository(Card) private readonly cardsRepo: Repository<Card>,
    @InjectRepository(Comanda)
    private readonly comandasRepo: Repository<Comanda>,
    @InjectRepository(Event)
    private readonly eventsRepo: Repository<Event>,
    private readonly cardsService: CardsService,
    private readonly comandasService: ComandasService,
    private readonly eventsService: EventsService,
    private readonly supabase: SupabaseCustomersService,
  ) {}

  private ageFromDob(dob: string): number {
    const birth = new Date(dob);
    const now = new Date();
    let age = now.getFullYear() - birth.getFullYear();
    const m = now.getMonth() - birth.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < birth.getDate())) age -= 1;
    return age;
  }

  private assertAdultIfRequired(
    event: Event | null,
    dataNascimento?: string | null,
  ) {
    if (!event?.somenteAdultos) return;
    if (!dataNascimento) {
      throw new BadRequestException(
        'Evento 18+ exige data de nascimento',
      );
    }
    if (this.ageFromDob(dataNascimento) < 18) {
      throw new BadRequestException('Entrada permitida apenas para maiores de 18 anos');
    }
  }

  private onlyDigits(value: string) {
    return value.replace(/\D/g, '');
  }

  private normalizeCpf(cpf: string) {
    const digits = this.onlyDigits(cpf);
    if (digits.length !== 11) {
      throw new BadRequestException('CPF inválido');
    }
    return digits;
  }

  private normalizePhone(telefone: string) {
    const digits = this.onlyDigits(telefone);
    if (digits.length < 8) {
      throw new BadRequestException('Telefone inválido');
    }
    return digits;
  }

  private newSessionToken() {
    return randomBytes(24).toString('hex');
  }

  private serializeCustomer(c: Customer) {
    return {
      id: c.id,
      nome: c.nome,
      cpf: c.cpf,
      telefone: c.telefone,
      data_nascimento: c.dataNascimento,
      lgpd_consent_at: c.lgpdConsentAt,
      supabase_id: c.supabaseId,
      ultimo_visita_em: c.ultimoVisitaEm,
      criado_em: c.criadoEm,
    };
  }

  async lookupByCpf(tenantId: string, cpfRaw: string) {
    const cpf = this.normalizeCpf(cpfRaw);

    let customer = await this.customersRepo.findOne({
      where: { tenantId, cpf },
    });

    // Busca no Supabase se não estiver local
    if (!customer && this.supabase.enabled) {
      const remote = await this.supabase.findByCpf(tenantId, cpf);
      if (remote) {
        customer = await this.customersRepo.save(
          this.customersRepo.create({
            tenantId,
            nome: remote.nome,
            cpf: remote.cpf,
            telefone: remote.telefone,
            supabaseId: remote.id ?? null,
          }),
        );
      }
    }

    if (!customer) {
      return { encontrado: false, cpf };
    }

    return {
      encontrado: true,
      cpf,
      cliente: this.serializeCustomer(customer),
    };
  }

  async lookupByMidia(tenantId: string, dto: LookupMidiaDto) {
    const uid = await this.resolveUid(tenantId, dto.uid_nfc, dto.qr_code);
    if (!uid) {
      throw new BadRequestException('Informe o cartão, a pulseira, o NFC ou o QR Code');
    }

    let card: Card | null = null;
    try {
      card = await this.cardsService.findByUid(tenantId, uid);
    } catch {
      card = null;
    }

    if (!card?.customerId) {
      return {
        encontrado: false,
        uid,
        cartao: card
          ? { uid: card.uidNfc, status: card.status, customer_id: card.customerId }
          : null,
      };
    }

    const customer = await this.customersRepo.findOne({
      where: { id: card.customerId, tenantId },
    });
    if (!customer) {
      return { encontrado: false, uid };
    }

    return {
      encontrado: true,
      cpf: customer.cpf,
      uid,
      cliente: this.serializeCustomer(customer),
      cartao: {
        uid: card.uidNfc,
        status: card.status,
        customer_id: customer.id,
      },
    };
  }

  private async resolveUid(
    tenantId: string,
    uidNfc?: string,
    qrCode?: string,
  ): Promise<string | null> {
    const qr = qrCode?.trim();
    if (qr) {
      const token = qr.toUpperCase().startsWith('PDVQR:') ? qr.slice(6).trim() : qr;
      if (qr.toUpperCase().startsWith('PDVQR:')) {
        try {
          const byToken = await this.cardsService.findBySessionToken(tenantId, token);
          return byToken.uidNfc;
        } catch {
          throw new BadRequestException('QR Code não encontrado ou visita encerrada');
        }
      }
      try {
        const byToken = await this.cardsService.findBySessionToken(tenantId, token);
        return byToken.uidNfc;
      } catch {
        return qr.replace(/:/g, '').toUpperCase();
      }
    }

    const uid = uidNfc?.trim();
    return uid ? uid.replace(/:/g, '').toUpperCase() : null;
  }

  async register(
    tenantId: string,
    dto: RegisterCustomerDto,
    operadorId?: string,
  ) {
    const cpf = this.normalizeCpf(dto.cpf);
    const telefone = this.normalizePhone(dto.telefone);
    const nome = dto.nome.trim();

    if (dto.lgpd_consent !== true) {
      throw new BadRequestException(
        'É necessário consentimento LGPD para cadastrar o cliente',
      );
    }

    if (dto.event_id) {
      const event = await this.eventsRepo.findOne({
        where: { id: dto.event_id, tenantId },
      });
      this.assertAdultIfRequired(event, dto.data_nascimento);
    }

    let customer = await this.customersRepo.findOne({
      where: { tenantId, cpf },
    });

    if (customer) {
      throw new BadRequestException(
        'CPF já cadastrado. Use o check-in com o CPF, o cartão, a pulseira ou o QR Code.',
      );
    }

    customer = await this.customersRepo.save(
      this.customersRepo.create({
        tenantId,
        nome,
        cpf,
        telefone,
        dataNascimento: dto.data_nascimento ?? null,
        lgpdConsentAt: new Date(),
        ultimoVisitaEm: new Date(),
      }),
    );

    const supabaseId = await this.supabase.upsertCustomer(customer);
    if (supabaseId) {
      customer.supabaseId = supabaseId;
      await this.customersRepo.save(customer);
    }

    const uid = await this.resolveUid(tenantId, dto.uid_nfc, dto.qr_code);
    return this.bindCardAndOpen(
      tenantId,
      customer,
      uid || virtualVisitUid(customer.cpf),
      dto.event_id,
      operadorId,
      'cadastro',
    );
  }

  async checkin(
    tenantId: string,
    dto: CheckinCustomerDto,
    operadorId?: string,
  ) {
    const uid = await this.resolveUid(tenantId, dto.uid_nfc, dto.qr_code);
    let customer: Customer | null = null;

    if (dto.cpf) {
      const lookup = await this.lookupByCpf(tenantId, dto.cpf);
      if (!lookup.encontrado || !lookup.cliente) {
        throw new NotFoundException(
          'Cliente não encontrado. Faça o cadastro completo.',
        );
      }
      customer = await this.customersRepo.findOne({
        where: { id: lookup.cliente.id },
      });
    } else if (uid) {
      try {
        const card = await this.cardsService.findByUid(tenantId, uid);
        if (card.customerId) {
          customer = await this.customersRepo.findOne({
            where: { id: card.customerId, tenantId },
          });
        }
      } catch {
        customer = null;
      }
      if (!customer) {
        throw new NotFoundException(
          'Cartão, pulseira ou QR sem cliente. Informe o CPF para cadastrar.',
        );
      }
    } else {
      throw new BadRequestException(
        'Informe o CPF, o cartão, a pulseira, o NFC ou o QR Code',
      );
    }

    if (!customer) throw new NotFoundException('Cliente não encontrado');

    customer.ultimoVisitaEm = new Date();
    await this.customersRepo.save(customer);
    await this.supabase.upsertCustomer(customer);

    return this.bindCardAndOpen(
      tenantId,
      customer,
      uid || virtualVisitUid(customer.cpf),
      dto.event_id,
      operadorId,
      'checkin',
    );
  }

  private async bindCardAndOpen(
    tenantId: string,
    customer: Customer,
    uidNfc: string,
    eventId: string | undefined,
    operadorId: string | undefined,
    origem: 'cadastro' | 'checkin',
  ) {
    const uid = uidNfc.replace(/:/g, '').toUpperCase();
    const token = this.newSessionToken();
    const virtual = isVirtualVisitUid(uid);

    let card: Card | null = null;
    try {
      card = await this.cardsService.findByUid(tenantId, uid);
    } catch {
      card = null;
    }

    const resolvedEventId =
      eventId ||
      card?.eventId ||
      (await this.eventsService.ensureDefaultEvent(tenantId)).id;

    if (!card) {
      card = await this.cardsRepo.save(
        this.cardsRepo.create({
          tenantId,
          uidNfc: uid,
          eventId: resolvedEventId,
          clienteNome: customer.nome,
          customerId: customer.id,
          sessionToken: token,
          saldo: 0,
          status: CardStatus.ACTIVE,
        }),
      );
    } else {
      // Cartão já existe: verifica se está livre ou do mesmo cliente
      if (
        card.customerId &&
        card.customerId !== customer.id &&
        card.status === CardStatus.ACTIVE
      ) {
        const open = await this.comandasRepo.count({
          where: {
            tenantId,
            cardId: card.id,
            status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
          },
        });
        if (open > 0) {
          throw new BadRequestException(
            'Este cartão ainda está vinculado a outro cliente com comanda aberta',
          );
        }
      }

      card.customerId = customer.id;
      card.clienteNome = customer.nome;
      card.sessionToken = token;
      card.status = CardStatus.ACTIVE;
      card.eventId = resolvedEventId;
      // Sem o saldo: salvar o cartão inteiro regravaria um valor antigo
      await this.cardsRepo.update(card.id, {
        customerId: card.customerId,
        clienteNome: card.clienteNome,
        sessionToken: card.sessionToken,
        status: card.status,
        eventId: card.eventId,
      });
    }

    if (!virtual) {
      await this.migrateVirtualVisitToPhysical(tenantId, customer, card);
    }

    await this.comandasRepo.update(
      {
        tenantId,
        customerId: customer.id,
        cardId: IsNull(),
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      { cardId: card.id, customerId: customer.id, cardToken: token },
    );

    // Abre ou retoma comanda via fluxo NFC (já existente)
    const tap = await this.comandasService.nfcTap(
      tenantId,
      { uid_nfc: card.uidNfc, event_id: resolvedEventId },
      operadorId,
    );

    // Garante customer_id e token na comanda
    await this.comandasRepo.update(
      { id: tap.comanda.id },
      { customerId: customer.id, cardToken: token },
    );

    const comanda = await this.comandasService.findOne(tenantId, tap.comanda.id);

    const qrCode = qrPayload(token);
    return {
      origem,
      mensagem: virtual
        ? origem === 'cadastro'
          ? 'Cliente cadastrado. QR da visita gerado e comanda aberta pelo CPF'
          : 'Cliente reconhecido. QR da visita gerado e comanda aberta pelo CPF'
        : origem === 'cadastro'
          ? 'Cliente cadastrado, cartão/pulseira NFC vinculado, QR gerado e comanda aberta'
          : 'Cliente reconhecido, cartão/pulseira NFC vinculado, QR gerado e comanda aberta',
      cliente: this.serializeCustomer(customer),
      cartao: {
        uid: card.uidNfc,
        status: card.status,
        session_token: token,
        qr_code: qrCode,
        customer_id: customer.id,
        midia: virtual ? 'qr' : 'nfc',
      },
      qr_code: qrCode,
      comanda,
      supabase_sync: this.supabase.enabled,
    };
  }

  /** Se o cliente entrou só com CPF/QR e depois recebe cartão físico, transfere a comanda. */
  private async migrateVirtualVisitToPhysical(
    tenantId: string,
    customer: Customer,
    physical: Card,
  ) {
    const virtualUid = virtualVisitUid(customer.cpf);
    if (physical.uidNfc === virtualUid) return;

    let virtual: Card | null = null;
    try {
      virtual = await this.cardsService.findByUid(tenantId, virtualUid);
    } catch {
      virtual = null;
    }
    if (!virtual || virtual.id === physical.id) return;
    if (virtual.customerId && virtual.customerId !== customer.id) return;

    await this.comandasRepo.update(
      {
        tenantId,
        cardId: virtual.id,
        status: In([ComandaStatus.OPEN, ComandaStatus.PENDING_PAYMENT]),
      },
      { cardId: physical.id, customerId: customer.id },
    );

    virtual.status = CardStatus.EXITED;
    virtual.sessionToken = null;
    await this.cardsRepo.update(virtual.id, {
      status: virtual.status,
      sessionToken: virtual.sessionToken,
    });
  }

  async list(tenantId: string) {
    const list = await this.customersRepo.find({
      where: { tenantId },
      order: { nome: 'ASC' },
      take: 200,
    });
    return list.map((c) => this.serializeCustomer(c));
  }
}
