import { Tenant } from '../database/entities/tenant.entity';

export function sanitizeTenant(tenant: Tenant) {
  const { focusNfeToken, notasInternas, ...rest } = tenant;
  const token = focusNfeToken?.trim() || '';
  return {
    ...rest,
    notasInternas: notasInternas ?? null,
    focusNfeToken: undefined,
    focus_nfe_token_configured: Boolean(token),
    focus_nfe_token_masked: token
      ? token.length <= 8
        ? '****'
        : `${token.slice(0, 4)}…${token.slice(-4)}`
      : null,
  };
}
