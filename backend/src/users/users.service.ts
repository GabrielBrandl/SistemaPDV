import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { IsNull, Repository } from 'typeorm';
import { RefreshToken, Tenant, User, UserRole } from '../database/entities';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { assertTenantAssignableRole } from './assignable-roles';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly usersRepo: Repository<User>,
    @InjectRepository(Tenant) private readonly tenantsRepo: Repository<Tenant>,
    @InjectRepository(RefreshToken)
    private readonly refreshRepo: Repository<RefreshToken>,
  ) {}

  private async revokeSessions(userId: string) {
    await this.refreshRepo.update(
      { userId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async listForTenant(tenantId: string) {
    return this.usersRepo.find({
      where: { tenantId },
      order: { criadoEm: 'DESC' },
      select: ['id', 'email', 'name', 'role', 'ativo', 'telefone', 'criadoEm'],
    });
  }

  async create(tenantId: string, dto: CreateUserDto) {
    assertTenantAssignableRole(dto.role);
    const tenant = await this.tenantsRepo.findOne({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant não encontrado');

    const activeCount = await this.usersRepo.count({
      where: { tenantId, ativo: true },
    });
    if (activeCount >= tenant.maxUsuarios) {
      throw new BadRequestException(
        `Limite de usuários do plano atingido (${tenant.maxUsuarios})`,
      );
    }

    const email = dto.email.trim().toLowerCase();
    const exists = await this.usersRepo
      .createQueryBuilder('u')
      .where('LOWER(u.email) = :email', { email })
      .getOne();
    if (exists) throw new ConflictException('E-mail já cadastrado');

    const password = await bcrypt.hash(dto.password, 10);
    const user = await this.usersRepo.save(
      this.usersRepo.create({
        email,
        password,
        name: dto.name,
        role: dto.role,
        tenantId,
        telefone: dto.telefone ?? null,
        ativo: true,
      }),
    );

    return {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      ativo: user.ativo,
      telefone: user.telefone,
      criadoEm: user.criadoEm,
    };
  }

  async update(tenantId: string, userId: string, dto: UpdateUserDto) {
    const user = await this.usersRepo.findOne({
      where: { id: userId, tenantId },
    });
    if (!user) throw new NotFoundException('Usuário não encontrado');
    if (
      user.role === UserRole.SUPER_ADMIN ||
      user.role === UserRole.PLATFORM_ADMIN
    ) {
      throw new ForbiddenException('Usuário protegido');
    }

    if (dto.name !== undefined) user.name = dto.name;
    if (dto.telefone !== undefined) user.telefone = dto.telefone;
    if (dto.role !== undefined) {
      assertTenantAssignableRole(dto.role);
      user.role = dto.role;
    }
    if (dto.ativo !== undefined) {
      if (dto.ativo === true && !user.ativo) {
        const tenant = await this.tenantsRepo.findOne({
          where: { id: tenantId },
        });
        const activeCount = await this.usersRepo.count({
          where: { tenantId, ativo: true },
        });
        if (tenant && activeCount >= tenant.maxUsuarios) {
          throw new BadRequestException('Limite de usuários atingido');
        }
      }
      user.ativo = dto.ativo;
    }
    if (dto.password) {
      user.password = await bcrypt.hash(dto.password, 10);
    }

    const saved = await this.usersRepo.save(user);
    if (dto.password || dto.role !== undefined || dto.ativo === false) {
      await this.revokeSessions(saved.id);
    }
    return {
      id: saved.id,
      email: saved.email,
      name: saved.name,
      role: saved.role,
      ativo: saved.ativo,
      telefone: saved.telefone,
      criadoEm: saved.criadoEm,
    };
  }
}
