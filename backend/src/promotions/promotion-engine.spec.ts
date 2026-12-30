import { PromotionType } from '../database/entities/promotion.entity';
import { lineTotalFor } from './promotion-engine';
import type { Promotion } from '../database/entities/promotion.entity';

function promo(partial: Partial<Promotion>): Promotion {
  return {
    id: '1',
    tenantId: 't',
    eventId: null,
    nome: 'Teste',
    tipo: PromotionType.LEVE_PAGUE,
    valor: 0,
    leveQtd: 2,
    pagueQtd: 1,
    escopo: 'categoria' as Promotion['escopo'],
    categoria: 'Cervejas',
    produtoIds: null,
    diasSemana: null,
    horaInicio: null,
    horaFim: null,
    dataInicio: null,
    dataFim: null,
    prioridade: 0,
    ativo: true,
    tenant: undefined as never,
    ...partial,
  };
}

describe('promotion engine', () => {
  it('cobra 2 cervejas pelo preço de 1 no leve 2 pague 1', () => {
    const p = promo({});
    expect(lineTotalFor(12, 1, p)).toBe(12);
    expect(lineTotalFor(12, 2, p)).toBe(12);
    expect(lineTotalFor(12, 3, p)).toBe(24);
    expect(lineTotalFor(12, 4, p)).toBe(24);
  });

  it('aplica percentual e preço fixo', () => {
    expect(
      lineTotalFor(20, 2, promo({ tipo: PromotionType.PERCENTUAL, valor: 50 })),
    ).toBe(20);
    expect(
      lineTotalFor(20, 2, promo({ tipo: PromotionType.PRECO_FIXO, valor: 8 })),
    ).toBe(16);
  });
});
