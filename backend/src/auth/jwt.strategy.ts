import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Tenant, TenantStatus, User } from '../database/entities';
import { resolveJwtSecret } from './jwt-secret';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(Tenant) private readonly tenantsRepo: Repository<Tenant>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: resolveJwtSecret(config.get<string>('JWT_SECRET')),
    });
  }

  async validate(payload: {
    sub: string;
    email: string;
    role: string;
    tenantId?: string | null;
  }) {
    const user = await this.usersRepo.findOne({ where: { id: payload.sub } });
    if (!user || user.ativo === false) {
      throw new UnauthorizedException('Sessão inválida');
    }

    if (user.tenantId) {
      const tenant = await this.tenantsRepo.findOne({
        where: { id: user.tenantId },
      });
      if (
        tenant &&
        (tenant.status === TenantStatus.SUSPENDED ||
          tenant.status === TenantStatus.CANCELLED)
      ) {
        throw new UnauthorizedException('Conta do estabelecimento suspensa');
      }
    }

    return {
      id: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId ?? null,
    };
  }
}
