import {
  Promotion,
  PromotionScope,
  PromotionType,
} from '../database/entities/promotion.entity';

export type CatalogProduct = {
  id: string;
  nome: string;
  preco: number | string;
  categoria: string | null;
  eventId?: string;
};

export type AppliedPromotion = {
  id: string;
  nome: string;
  tipo: PromotionType;
  descricao: string;
};

const TZ = 'America/Sao_Paulo';

function money(value: number) {
  return Number(value.toFixed(2));
}

function zonedParts(at: Date) {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const parts = Object.fromEntries(
    fmt.formatToParts(at).map((p) => [p.type, p.value]),
  );
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  };
  return {
    weekday: weekdayMap[parts.weekday] ?? at.getDay(),
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

function parseHm(value: string | null | undefined) {
  if (!value) return null;
  const [h, m] = value.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

export function describePromotion(promo: Promotion): string {
  switch (promo.tipo) {
    case PromotionType.PERCENTUAL:
      return `${Number(promo.valor)}% off`;
    case PromotionType.VALOR:
      return `R$ ${Number(promo.valor).toFixed(2)} off`;
    case PromotionType.PRECO_FIXO:
      return `Por R$ ${Number(promo.valor).toFixed(2)}`;
    case PromotionType.LEVE_PAGUE:
      return `Leve ${promo.leveQtd} pague ${promo.pagueQtd}`;
    default:
      return promo.nome;
  }
}

export function isPromotionActive(promo: Promotion, at = new Date()): boolean {
  if (!promo.ativo) return false;
  if (promo.dataInicio && at < new Date(promo.dataInicio)) return false;
  if (promo.dataFim && at > new Date(promo.dataFim)) return false;

  const parts = zonedParts(at);
  const days = promo.diasSemana?.filter((d) => d >= 0 && d <= 6) ?? [];
  if (days.length && !days.includes(parts.weekday)) return false;

  const start = parseHm(promo.horaInicio);
  const end = parseHm(promo.horaFim);
  if (start == null && end == null) return true;
  const from = start ?? 0;
  const to = end ?? 24 * 60 - 1;
  if (from <= to) return parts.minutes >= from && parts.minutes <= to;
  return parts.minutes >= from || parts.minutes <= to;
}

export function promotionMatchesProduct(
  promo: Promotion,
  product: CatalogProduct,
): boolean {
  if (promo.eventId && product.eventId && promo.eventId !== product.eventId) {
    return false;
  }
  if (promo.escopo === PromotionScope.TODOS) return true;
  if (promo.escopo === PromotionScope.CATEGORIA) {
    return (
      !!promo.categoria &&
      (product.categoria || '').toLowerCase() === promo.categoria.toLowerCase()
    );
  }
  return (promo.produtoIds || []).includes(product.id);
}

export function lineTotalFor(
  unitPrice: number,
  qty: number,
  promo: Promotion | null,
): number {
  const price = Number(unitPrice);
  if (!promo || qty <= 0) return money(price * qty);

  switch (promo.tipo) {
    case PromotionType.PERCENTUAL: {
      const unit = Math.max(0, price * (1 - Number(promo.valor) / 100));
      return money(unit * qty);
    }
    case PromotionType.VALOR: {
      const unit = Math.max(0, price - Number(promo.valor));
      return money(unit * qty);
    }
    case PromotionType.PRECO_FIXO:
      return money(Math.max(0, Number(promo.valor)) * qty);
    case PromotionType.LEVE_PAGUE: {
      const leve = Math.max(1, promo.leveQtd || 2);
      const pague = Math.max(0, Math.min(promo.pagueQtd || 1, leve));
      const paid = Math.floor(qty / leve) * pague + (qty % leve);
      return money(paid * price);
    }
    default:
      return money(price * qty);
  }
}

export function pickPromotion(
  promotions: Promotion[],
  product: CatalogProduct,
  at = new Date(),
): Promotion | null {
  const matches = promotions.filter(
    (promo) =>
      isPromotionActive(promo, at) && promotionMatchesProduct(promo, product),
  );
  if (!matches.length) return null;

  const price = Number(product.preco);
  matches.sort((a, b) => {
    if (b.prioridade !== a.prioridade) return b.prioridade - a.prioridade;
    return lineTotalFor(price, 1, a) - lineTotalFor(price, 1, b);
  });
  return matches[0];
}

export function applyPromotionToProduct(
  product: CatalogProduct,
  promotions: Promotion[],
  at = new Date(),
) {
  const original = money(Number(product.preco));
  const promo = pickPromotion(promotions, product, at);
  const chargedOne = promo ? lineTotalFor(original, 1, promo) : original;
  return {
    preco_original: original,
    preco: chargedOne,
    promocao: promo
      ? {
          id: promo.id,
          nome: promo.nome,
          tipo: promo.tipo,
          descricao: describePromotion(promo),
        }
      : null,
  };
}
