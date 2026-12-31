const WEAK_SECRETS = new Set([
  '',
  'change_me',
  'pdv_dev_secret',
  'super_secret_key_change_in_production',
  'secret',
  'jwt_secret',
]);

export function resolveJwtSecret(raw?: string | null): string {
  const secret = (raw ?? '').trim();
  const production = (process.env.NODE_ENV || '').toLowerCase() === 'production';

  if (production && (WEAK_SECRETS.has(secret) || secret.length < 32)) {
    throw new Error(
      'JWT_SECRET ausente ou fraco em produção. Defina um segredo com pelo menos 32 caracteres no EasyPanel.',
    );
  }

  return secret || 'pdv_dev_secret';
}
