import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomBytes } from 'crypto';
import { Repository } from 'typeorm';
import { ApiIntegration } from '../database/entities';
import { CreateIntegrationDto } from './dto/create-integration.dto';
import { assertPublicHttpUrl } from '../common/ssrf';

@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);

  constructor(
    @InjectRepository(ApiIntegration)
    private readonly integrationsRepo: Repository<ApiIntegration>,
  ) {}

  private maskSecret(value: string | null | undefined) {
    if (!value) return null;
    if (value.length <= 8) return '****';
    return `${value.slice(0, 4)}…${value.slice(-4)}`;
  }

  private serialize(integration: ApiIntegration, revealSecrets = false) {
    return {
      id: integration.id,
      tenantId: integration.tenantId,
      nome: integration.nome,
      tipo: integration.tipo,
      apiKey: revealSecrets ? integration.apiKey : this.maskSecret(integration.apiKey),
      webhookUrl: integration.webhookUrl,
      webhookSecret: revealSecrets
        ? integration.webhookSecret
        : integration.webhookSecret
          ? '********'
          : null,
      config: integration.config,
      ativo: integration.ativo,
      criadoEm: integration.criadoEm,
    };
  }

  async list(tenantId: string) {
    const rows = await this.integrationsRepo.find({
      where: { tenantId },
      order: { criadoEm: 'DESC' },
    });
    return rows.map((row) => this.serialize(row));
  }

  async create(tenantId: string, dto: CreateIntegrationDto) {
    if (dto.webhook_url) {
      try {
        assertPublicHttpUrl(dto.webhook_url);
      } catch (error) {
        throw new BadRequestException(
          error instanceof Error ? error.message : 'Webhook inválido',
        );
      }
    }
    const apiKey = `pdv_${randomBytes(24).toString('hex')}`;
    const integration = this.integrationsRepo.create({
      tenantId,
      nome: dto.nome,
      tipo: dto.tipo,
      apiKey,
      webhookUrl: dto.webhook_url ?? null,
      webhookSecret: dto.webhook_secret ?? randomBytes(16).toString('hex'),
      config: dto.config ?? null,
      ativo: true,
    });
    const saved = await this.integrationsRepo.save(integration);
    return this.serialize(saved, true);
  }

  async findByApiKey(apiKey: string) {
    return this.integrationsRepo.findOne({ where: { apiKey, ativo: true } });
  }

  async emitEvent(tenantId: string, event: string, payload: Record<string, unknown>) {
    const integrations = await this.integrationsRepo.find({
      where: { tenantId, ativo: true },
    });

    for (const integration of integrations) {
      if (!integration.webhookUrl) continue;
      try {
        assertPublicHttpUrl(integration.webhookUrl);
      } catch {
        this.logger.warn(`Webhook bloqueado (${integration.nome}): URL interna`);
        continue;
      }
      const body = {
        event,
        tenant_id: tenantId,
        timestamp: new Date().toISOString(),
        data: payload,
      };
      const signature = createHash('sha256')
        .update(`${integration.webhookSecret || ''}.${JSON.stringify(body)}`)
        .digest('hex');

      try {
        await fetch(integration.webhookUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-PDV-Event': event,
            'X-PDV-Signature': signature,
            'X-PDV-Integration': integration.id,
          },
          body: JSON.stringify(body),
        });
      } catch (error) {
        this.logger.warn(
          `Webhook falhou (${integration.nome}): ${
            error instanceof Error ? error.message : 'erro'
          }`,
        );
      }
    }
  }

  async deactivate(tenantId: string, id: string) {
    const integration = await this.integrationsRepo.findOne({
      where: { id, tenantId },
    });
    if (!integration) return null;
    integration.ativo = false;
    const saved = await this.integrationsRepo.save(integration);
    return this.serialize(saved);
  }
}
