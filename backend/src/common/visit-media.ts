/** UID virtual da visita identificada só por CPF/QR, sem cartão físico. */
export function virtualVisitUid(cpf: string): string {
  return `CPF${cpf.replace(/\D/g, '')}`;
}

export function isVirtualVisitUid(uid?: string | null): boolean {
  return Boolean(uid && /^CPF\d{11}$/i.test(uid.trim()));
}

export function onlyDigits(value: string): string {
  return value.replace(/\D/g, '');
}

export function qrPayload(sessionToken: string): string {
  return `PDVQR:${sessionToken}`;
}

export function extractQrToken(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.toUpperCase().startsWith('PDVQR:')) {
    const token = value.slice(6).trim();
    return token || null;
  }
  // Token de visita: 48 hex (randomBytes(24)).
  if (/^[a-f0-9]{48}$/i.test(value)) return value;
  return null;
}
