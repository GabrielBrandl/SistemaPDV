export function hasWebNfc() {
  return typeof window !== 'undefined' && 'NDEFReader' in window;
}

export function hasCamera() {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  );
}

/** Celular / PWA de bolso: não imprime ficha de bebida da venda avulsa. */
export function isPhoneSaleClient() {
  if (typeof window === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const phoneUa = /Android|iPhone|iPod|Mobile/i.test(ua) && !/iPad|Tablet/i.test(ua);
  const coarseNarrow =
    window.matchMedia('(pointer: coarse)').matches &&
    window.matchMedia('(max-width: 768px)').matches;
  return phoneUa || coarseNarrow;
}

export function onlyDigits(value: string) {
  return value.replace(/\D/g, '');
}

export function looksLikeCpf(value: string) {
  const digits = onlyDigits(value);
  return digits.length === 11 && digits === value.replace(/\D/g, '');
}
