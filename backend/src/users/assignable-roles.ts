import { ForbiddenException } from '@nestjs/common';
import { UserRole } from '../database/entities/user.entity';

const BLOCKED_TENANT_ROLES = new Set<string>([
  UserRole.SUPER_ADMIN,
  UserRole.PLATFORM_ADMIN,
]);

export function assertTenantAssignableRole(role: string | undefined) {
  if (!role) return;
  if (BLOCKED_TENANT_ROLES.has(role)) {
    throw new ForbiddenException('Não é possível atribuir papel de plataforma');
  }
}
